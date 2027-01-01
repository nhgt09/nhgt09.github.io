-- Bước 4: lượt thi, lưu nháp, nộp, chấm (chạy sau 003)
create table public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams,
  version_id uuid not null references public.exam_versions,
  user_id uuid references public.profiles,   -- null = Guest
  guest_token uuid,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','cancelled')),
  started_at timestamptz not null default now(), deadline_at timestamptz, submitted_at timestamptz,
  question_order uuid[] not null, option_order jsonb not null,
  score numeric(5,2), correct int, total int, auto boolean not null default false,
  check ((user_id is null) <> (guest_token is null)));
create unique index one_open_attempt on public.exam_attempts (user_id, exam_id) where status = 'in_progress';
create index on public.exam_attempts (user_id, submitted_at desc);
create index on public.exam_attempts (status, deadline_at);
create table public.attempt_answers (
  attempt_id uuid not null references public.exam_attempts on delete cascade,
  question_id uuid not null references public.exam_questions,
  value jsonb, revision int not null default 0,
  note boolean not null default false, later boolean not null default false,
  fraction numeric, primary key (attempt_id, question_id));

create function public.attempt_ok(a public.exam_attempts, p_token uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((a.user_id = auth.uid() and public.is_active_member())
    or (a.user_id is null and a.guest_token = p_token), false)
$$;

-- Dữ liệu phát cho phòng thi: không bao giờ chứa đáp án
create function public.attempt_payload(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'token', a.guest_token, 'status', a.status,
    'server_now', now(), 'deadline_at', a.deadline_at,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'text', q.content->'text',
        'image', q.content->'image', 'choices', a.option_order->(q.id::text)) order by o.n)
      from unnest(a.question_order) with ordinality o(qid, n) join public.exam_questions q on q.id = o.qid),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('question_id', x.question_id, 'value', x.value,
        'revision', x.revision, 'note', x.note, 'later', x.later)), '[]')
      from public.attempt_answers x where x.attempt_id = a.id))
  from public.exam_attempts a where a.id = p_id
$$;

create function public.start_attempt(p_exam uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.exam_versions; aid uuid; uid uuid := auth.uid(); qo uuid[]; oo jsonb;
begin
  if uid is not null and not public.is_active_member() then raise exception 'forbidden'; end if;
  select id into aid from public.exam_attempts where user_id = uid and exam_id = p_exam and status = 'in_progress';
  if aid is not null then return public.attempt_payload(aid); end if; -- tiếp tục lượt cũ, kể cả khi đề đã đóng
  select ver.* into v from public.exams e join public.exam_versions ver on ver.id = e.current_version_id
   where e.id = p_exam and e.status = 'active';
  if v.id is null or v.open_at > now() or v.close_at <= now() then raise exception 'exam_not_open'; end if;
  if uid is null and (select count(*) from public.exam_attempts
       where user_id is null and started_at > now() - interval '1 hour') >= 500 then raise exception 'too_many_requests'; end if;
  select array_agg(id order by case when v.shuffle_q then random() else position end) into qo
    from public.exam_questions where version_id = v.id;
  select coalesce(jsonb_object_agg(q.id, (select jsonb_agg(t.o order by case when v.shuffle_o then random() else t.n end)
      from jsonb_array_elements(coalesce(q.content->'options', q.content->'items')) with ordinality t(o, n))), '{}')
    into oo from public.exam_questions q where q.version_id = v.id;
  begin
    insert into public.exam_attempts (exam_id, version_id, user_id, guest_token, deadline_at, question_order, option_order, total)
    values (p_exam, v.id, uid, case when uid is null then gen_random_uuid() end,
      now() + make_interval(mins => v.duration_min), qo, oo, cardinality(qo)) returning id into aid;
  exception when unique_violation then -- hai tab bấm Bắt đầu cùng lúc
    select id into aid from public.exam_attempts where user_id = uid and exam_id = p_exam and status = 'in_progress';
  end;
  return public.attempt_payload(aid); -- deadline null = không giới hạn giờ
end $$;

create function public.get_attempt(p_attempt uuid, p_token uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.exam_attempts;
begin
  select * into a from public.exam_attempts where id = p_attempt;
  if a.id is null or not public.attempt_ok(a, p_token) then raise exception 'forbidden'; end if;
  return public.attempt_payload(a.id);
end $$;

-- Ghi câu trả lời, chỉ nhận revision mới hơn; trả về số câu bị từ chối vì cũ
create function public.write_answers(p_attempt uuid, p_version uuid, p_items jsonb) returns int
language plpgsql set search_path = '' as $$
declare x jsonb; n int; stale int := 0;
begin
  if jsonb_array_length(p_items) > 200 or pg_column_size(p_items) > 100000 then raise exception 'payload_too_large'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into public.attempt_answers as t (attempt_id, question_id, value, revision, note, later)
    select p_attempt, q.id, x->'value', (x->>'revision')::int,
      coalesce((x->>'note')::boolean, false), coalesce((x->>'later')::boolean, false)
    from public.exam_questions q where q.id = (x->>'question_id')::uuid and q.version_id = p_version
    on conflict (attempt_id, question_id) do update
      set value = excluded.value, revision = excluded.revision, note = excluded.note, later = excluded.later
      where excluded.revision > t.revision;
    get diagnostics n = row_count;
    if n = 0 then stale := stale + 1; end if;
  end loop;
  return stale;
end $$;

create function public.save_answers(p_attempt uuid, p_items jsonb, p_token uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.exam_attempts; stale int;
begin
  select * into a from public.exam_attempts where id = p_attempt for update;
  if a.id is null or not public.attempt_ok(a, p_token) then raise exception 'forbidden'; end if;
  if a.status <> 'in_progress' then raise exception 'already_closed'; end if;
  if now() > a.deadline_at + interval '30 seconds' then raise exception 'time_over'; end if;
  stale := public.write_answers(a.id, a.version_id, p_items);
  return jsonb_build_object('server_now', now(), 'stale', stale);
end $$;

create function public.grade_attempt(p_attempt uuid, p_auto boolean) returns void
language plpgsql set search_path = '' as $$
declare a public.exam_attempts; r record; f numeric; k int; num numeric; s numeric := 0; w numeric := 0; c int := 0;
begin
  select * into a from public.exam_attempts where id = p_attempt;
  for r in select q.id, q.type, q.content, q.weight, q.scoring, key.answer, x.value
    from public.exam_questions q join public.exam_answers key on key.question_id = q.id
    left join public.attempt_answers x on x.question_id = q.id and x.attempt_id = a.id
    where q.version_id = a.version_id
  loop
    f := 0;
    if r.type = 'single' then
      f := coalesce((r.value->>'option' = r.answer->>'option')::int, 0);
    elsif r.type = 'true_false' then
      if r.scoring->>'mode' = 'tiered' then
        select count(*) into k from jsonb_each(r.answer->'items') i
         where r.value->'items'->i.key = i.value->'answer';
        if k > 0 then f := (r.scoring->'table'->>(k - 1))::numeric; end if;
      else
        select coalesce(sum(coalesce((i->>'points')::numeric, 1))
                 filter (where r.value->'items'->(i->>'id') = r.answer->'items'->(i->>'id')->'answer'), 0)
               / sum(coalesce((i->>'points')::numeric, 1))
          into f from jsonb_array_elements(r.content->'items') i;
      end if;
    else
      num := public.parse_number(r.value->>'text');
      if num is not null and exists (select 1 from jsonb_array_elements_text(r.answer->'values') v
          where abs(num - public.parse_number(v)) <= (r.answer->>'tolerance')::numeric) then f := 1; end if;
    end if;
    insert into public.attempt_answers (attempt_id, question_id, fraction) values (a.id, r.id, f)
      on conflict (attempt_id, question_id) do update set fraction = excluded.fraction;
    s := s + r.weight * f; w := w + r.weight; c := c + (f = 1)::int;
  end loop;
  update public.exam_attempts set status = 'submitted', score = round(10 * s / w, 2), correct = c, auto = p_auto,
    submitted_at = least(now(), coalesce(deadline_at, now())) where id = a.id;
end $$;

-- Xem đáp án theo cài đặt HIỆN TẠI của người ra đề; đáp án lấy đúng phiên bản đã làm
create function public.attempt_result(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'token', a.guest_token, 'score', a.score, 'correct', a.correct,
    'wrong', a.total - a.correct, 'total', a.total, 'auto', a.auto, 'answers_public', cur.answers_public,
    'key', case when cur.answers_public then (select jsonb_agg(jsonb_build_object('question_id', q.id,
        'answer', k.answer, 'explanation', k.explanation, 'fraction', x.fraction, 'yours', x.value))
      from public.exam_questions q join public.exam_answers k on k.question_id = q.id
      left join public.attempt_answers x on x.question_id = q.id and x.attempt_id = a.id
      where q.version_id = a.version_id) end)
  from public.exam_attempts a join public.exams e on e.id = a.exam_id
  join public.exam_versions cur on cur.id = e.current_version_id where a.id = p_id
$$;

-- Nộp nhiều lần vẫn chỉ chấm một lần
create function public.submit_attempt(p_attempt uuid, p_items jsonb default '[]', p_token uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.exam_attempts; late boolean;
begin
  select * into a from public.exam_attempts where id = p_attempt for update;
  if a.id is null or not public.attempt_ok(a, p_token) then raise exception 'forbidden'; end if;
  if a.status = 'cancelled' then raise exception 'already_closed'; end if;
  if a.status = 'in_progress' then
    late := coalesce(now() > a.deadline_at + interval '30 seconds', false);
    if not late then perform public.write_answers(a.id, a.version_id, p_items); end if;
    perform public.grade_attempt(a.id, late);
  end if;
  return public.attempt_result(a.id);
end $$;

create function public.finalize_attempts() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.exam_attempts
    where status = 'in_progress' and deadline_at < now() - interval '30 seconds' for update skip locked
  loop perform public.grade_attempt(r.id, true); end loop;
  update public.exam_attempts set status = 'cancelled'
    where status = 'in_progress' and deadline_at is null and started_at < now() - interval '30 days';
  delete from public.exam_attempts where user_id is null and started_at < now() - interval '7 days';
end $$;

alter table public.exam_attempts enable row level security;
alter table public.attempt_answers enable row level security;
create policy at_read on public.exam_attempts for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy an_read on public.attempt_answers for select to authenticated
  using (exists (select 1 from public.exam_attempts a where a.id = attempt_id));
revoke all on public.exam_attempts, public.attempt_answers from anon, authenticated;
grant select on public.exam_attempts to authenticated;
-- không cấp cột fraction: tránh lộ đúng/sai khi người ra đề ẩn đáp án
grant select (attempt_id, question_id, value, revision, note, later) on public.attempt_answers to authenticated;
grant all on public.exam_attempts, public.attempt_answers to service_role;

revoke execute on function public.attempt_ok(public.exam_attempts,uuid), public.attempt_payload(uuid),
  public.write_answers(uuid,uuid,jsonb), public.grade_attempt(uuid,boolean), public.attempt_result(uuid),
  public.start_attempt(uuid), public.get_attempt(uuid,uuid), public.save_answers(uuid,jsonb,uuid),
  public.submit_attempt(uuid,jsonb,uuid), public.finalize_attempts() from public, anon, authenticated;
grant execute on function public.start_attempt(uuid), public.get_attempt(uuid,uuid),
  public.save_answers(uuid,jsonb,uuid), public.submit_attempt(uuid,jsonb,uuid) to anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('finalize-attempts', '* * * * *', 'select public.finalize_attempts()');

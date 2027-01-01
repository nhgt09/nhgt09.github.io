-- Bước 5: điều chỉnh điểm, xếp hạng, cộng đồng, thông báo (chạy sau 004)
create table public.question_corrections (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.exam_questions,
  answer jsonb,               -- null = cho điểm cả lớp; khác null = đáp án được chấp nhận thêm
  reason text not null check (char_length(btrim(reason)) >= 5),
  actor_id uuid not null references public.profiles, created_at timestamptz not null default now());
create table public.score_adjustments (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references public.exam_attempts on delete cascade,
  question_id uuid not null references public.exam_questions,
  new_fraction numeric not null, delta numeric not null,
  before_score numeric(5,2) not null, after_score numeric(5,2) not null,
  reason text not null, actor_id uuid not null, created_at timestamptz not null default now());
create index on public.score_adjustments (attempt_id);

create function public.question_fraction(p_type text, p_content jsonb, p_scoring jsonb, p_key jsonb, p_value jsonb)
returns numeric language plpgsql immutable set search_path = '' as $$
declare f numeric := 0; k int; num numeric;
begin
  if p_type = 'single' then return coalesce((p_value->>'option' = p_key->>'option')::int, 0); end if;
  if p_type = 'true_false' then
    if p_scoring->>'mode' = 'tiered' then
      select count(*) into k from jsonb_each(p_key->'items') i where p_value->'items'->i.key = i.value->'answer';
      if k > 0 then f := (p_scoring->'table'->>(k-1))::numeric; end if;
      return f;
    end if;
    select coalesce(sum(coalesce((i->>'points')::numeric,1))
        filter (where p_value->'items'->(i->>'id') = p_key->'items'->(i->>'id')->'answer'), 0)
      / sum(coalesce((i->>'points')::numeric,1)) into f from jsonb_array_elements(p_content->'items') i;
    return f;
  end if;
  num := public.parse_number(p_value->>'text');
  return coalesce((num is not null and exists (select 1 from jsonb_array_elements_text(p_key->'values') v
    where abs(num - public.parse_number(v)) <= coalesce((p_key->>'tolerance')::numeric,0)))::int, 0);
end $$;

create function public.effective_score(p_attempt uuid) returns numeric language sql stable set search_path = '' as $$
  select least(10, round(a.score + coalesce((select sum(delta) from public.score_adjustments s where s.attempt_id = a.id),0), 2))
  from public.exam_attempts a where a.id = p_attempt
$$;

create function public.correction_changes(p_question uuid, p_key jsonb, p_attempt uuid default null)
returns table (attempt_id uuid, new_fraction numeric, delta numeric) language sql stable set search_path = '' as $$
  select a.id, n.f, 10 * q.weight * (n.f - o.f)
      / (select sum(weight) from public.exam_questions z where z.version_id = q.version_id)
  from public.exam_questions q
  join public.exam_attempts a on a.version_id = q.version_id and a.status = 'submitted' and (p_attempt is null or a.id = p_attempt)
  left join public.attempt_answers x on x.attempt_id = a.id and x.question_id = q.id
  cross join lateral (select coalesce((select s.new_fraction from public.score_adjustments s
      where s.attempt_id = a.id and s.question_id = q.id order by s.id desc limit 1), x.fraction, 0) as f) o
  cross join lateral (select greatest(o.f, case when p_key is null then 1
      else public.question_fraction(q.type, q.content, q.scoring, p_key, x.value) end) as f) n
  where q.id = p_question and n.f > o.f
$$;

create function public.apply_correction(p_id bigint, p_attempt uuid default null) returns void
language plpgsql set search_path = '' as $$
declare c public.question_corrections;
begin
  select * into c from public.question_corrections where id = p_id;
  insert into public.score_adjustments (attempt_id, question_id, new_fraction, delta, before_score, after_score, reason, actor_id)
  select x.attempt_id, c.question_id, x.new_fraction, x.delta, public.effective_score(a.id),
    least(10, round(a.score + coalesce((select sum(delta) from public.score_adjustments s where s.attempt_id = a.id),0) + x.delta, 2)),
    c.reason, c.actor_id
  from public.correction_changes(c.question_id, c.answer, p_attempt) x join public.exam_attempts a on a.id = x.attempt_id;
end $$;

-- p_apply = false: chỉ xem trước. Điểm gốc không bao giờ bị ghi đè
create function public.adjust_question(p_question uuid, p_key jsonb, p_reason text, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare vid uuid; preview jsonb; cid bigint;
begin
  select q.version_id into vid from public.exam_questions q join public.exam_versions v on v.id = q.version_id
    join public.exams e on e.id = v.exam_id where q.id = p_question and (e.owner_id = auth.uid() or public.is_admin());
  if vid is null or not public.is_active_member() then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext(vid::text));
  select jsonb_build_object('affected', count(*), 'changes', coalesce(jsonb_agg(to_jsonb(x)), '[]')) into preview
    from public.correction_changes(p_question, p_key) x;
  if p_apply then
    insert into public.question_corrections (question_id, answer, reason, actor_id)
      values (p_question, p_key, p_reason, auth.uid()) returning id into cid;
    perform public.apply_correction(cid);
    insert into public.activity_logs(actor_id, action, target_id) values (auth.uid(), 'score.adjust', p_question);
  end if;
  return preview;
end $$;

create or replace function public.grade_attempt(p_attempt uuid, p_auto boolean) returns void
language plpgsql set search_path = '' as $$
declare a public.exam_attempts; r record; f numeric; s numeric := 0; w numeric := 0; c int := 0;
begin
  select * into a from public.exam_attempts where id = p_attempt;
  perform pg_advisory_xact_lock_shared(hashtext(a.version_id::text));
  for r in select q.*, k.answer, x.value from public.exam_questions q
    join public.exam_answers k on k.question_id = q.id
    left join public.attempt_answers x on x.question_id = q.id and x.attempt_id = a.id
    where q.version_id = a.version_id
  loop
    f := public.question_fraction(r.type, r.content, r.scoring, r.answer, r.value);
    insert into public.attempt_answers (attempt_id, question_id, fraction) values (a.id, r.id, f)
      on conflict (attempt_id, question_id) do update set fraction = excluded.fraction;
    s := s + r.weight * f; w := w + r.weight; c := c + (f = 1)::int;
  end loop;
  update public.exam_attempts set status = 'submitted', score = round(10*s/w, 2), correct = c, auto = p_auto,
    submitted_at = least(now(), coalesce(deadline_at, now())) where id = a.id;
  -- lượt nộp sau khi sửa đáp án cũng được hưởng điều chỉnh
  perform public.apply_correction(z.id, a.id) from public.question_corrections z
    join public.exam_questions q on q.id = z.question_id where q.version_id = a.version_id order by z.id;
end $$;

create or replace function public.attempt_result(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'token', a.guest_token, 'score', public.effective_score(a.id),
    'original_score', a.score, 'correct', a.correct, 'wrong', a.total - a.correct, 'total', a.total,
    'auto', a.auto, 'answers_public', cur.answers_public,
    'adjustments', (select coalesce(jsonb_agg(jsonb_build_object('question_id', s.question_id, 'before', s.before_score,
        'after', s.after_score, 'reason', s.reason, 'at', s.created_at) order by s.id), '[]')
      from public.score_adjustments s where s.attempt_id = a.id),
    'key', case when cur.answers_public then (select jsonb_agg(jsonb_build_object('question_id', q.id,
        'answer', k.answer, 'explanation', k.explanation, 'fraction', x.fraction, 'yours', x.value,
        'corrections', (select jsonb_agg(z.answer) from public.question_corrections z where z.question_id = q.id)))
      from public.exam_questions q join public.exam_answers k on k.question_id = q.id
      left join public.attempt_answers x on x.question_id = q.id and x.attempt_id = a.id
      where q.version_id = a.version_id) end)
  from public.exam_attempts a join public.exams e on e.id = a.exam_id
  join public.exam_versions cur on cur.id = e.current_version_id where a.id = p_id
$$;

-- Cộng mọi lượt hợp lệ của Member. Có dòng 'hide_leaderboard_from_guest' trong system_settings thì ẩn với Guest
create function public.leaderboard(p_month date default null, p_subject int default null, p_group int default null)
returns table (rank bigint, user_id uuid, display_name text, total numeric, average numeric, best numeric, attempts bigint)
language sql stable security definer set search_path = '' as $$
  with s as (
    select a.user_id, public.effective_score(a.id) as sc from public.exam_attempts a
    join public.exams e on e.id = a.exam_id
    where a.status = 'submitted' and a.user_id is not null
      and (p_subject is null or e.subject_id = p_subject) and (p_group is null or e.group_id = p_group)
      and (p_month is null or date_trunc('month', a.submitted_at at time zone 'Asia/Ho_Chi_Minh')
           = date_trunc('month', p_month::timestamp)))
  select rank() over (order by sum(s.sc) desc, avg(s.sc) desc), s.user_id, p.display_name,
    sum(s.sc), round(avg(s.sc),2), max(s.sc), count(*)
  from s join public.profiles p on p.id = s.user_id
  join public.account_status st on st.user_id = s.user_id and st.status <> 'disabled'
  where auth.uid() is not null
     or not exists (select 1 from public.system_settings where key = 'hide_leaderboard_from_guest')
  group by s.user_id, p.display_name order by 1 limit 100
$$;

create function public.my_best_scores() returns table (exam_id uuid, title text, best numeric, attempts bigint)
language sql stable security definer set search_path = '' as $$
  select e.id, e.title, max(public.effective_score(a.id)), count(*) from public.exam_attempts a
  join public.exams e on e.id = a.exam_id where a.user_id = auth.uid() and a.status = 'submitted' group by e.id
$$;

create table public.comments (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles,
  exam_id uuid references public.exams, document_id uuid references public.documents,
  parent_id bigint references public.comments,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  deleted_at timestamptz, check (num_nonnulls(exam_id, document_id) = 1));
create table public.ratings (
  user_id uuid not null default auth.uid() references public.profiles,
  exam_id uuid references public.exams, document_id uuid references public.documents,
  stars int not null check (stars between 1 and 5), check (num_nonnulls(exam_id, document_id) = 1),
  unique nulls not distinct (user_id, exam_id, document_id));
create table public.likes (
  user_id uuid not null default auth.uid() references public.profiles,
  exam_id uuid references public.exams, document_id uuid references public.documents,
  check (num_nonnulls(exam_id, document_id) = 1), unique nulls not distinct (user_id, exam_id, document_id));
create table public.reports (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles,
  exam_id uuid references public.exams, document_id uuid references public.documents,
  question_id uuid references public.exam_questions,
  kind text not null check (kind in ('wrong_answer','wrong_question','content','inappropriate','violation')),
  body text not null check (char_length(body) <= 2000),
  status text not null default 'open' check (status in ('open','resolved','rejected')),
  created_at timestamptz not null default now(), check (num_nonnulls(exam_id, document_id) = 1));
create table public.notifications (
  id bigint generated always as identity primary key, recipient_id uuid references public.profiles,
  kind text not null, title text not null, exam_id uuid, document_id uuid,
  created_at timestamptz not null default now());
create table public.notification_reads (
  notification_id bigint references public.notifications on delete cascade,
  user_id uuid default auth.uid() references public.profiles, primary key (notification_id, user_id));
create trigger comments_touch before update on public.comments for each row execute function public.touch_updated_at();

create function public.notify() returns trigger language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if tg_table_name = 'exams' then
    if new.status = 'active' and old.status = 'draft' then
      insert into public.notifications(kind,title,exam_id) values ('exam.new', 'Đề mới: ' || new.title, new.id);
    elsif new.status = 'active' and new.current_version_id is distinct from old.current_version_id then
      insert into public.notifications(kind,title,exam_id) values ('exam.update', 'Đề được cập nhật: ' || new.title, new.id);
    end if;
  elsif tg_table_name = 'documents' then
    if new.status = 'ready' and old.status = 'pending' then
      insert into public.notifications(kind,title,document_id) values ('document.new', 'Tài liệu mới: ' || new.title, new.id);
    end if;
  elsif tg_table_name in ('comments','ratings') then
    owner := coalesce((select owner_id from public.exams where id = new.exam_id),
                      (select owner_id from public.documents where id = new.document_id));
    if owner <> new.user_id then
      insert into public.notifications(recipient_id,kind,title,exam_id,document_id) values (owner, tg_table_name,
        case tg_table_name when 'comments' then 'Có bình luận mới' else 'Có đánh giá mới' end, new.exam_id, new.document_id);
    end if;
  elsif tg_table_name = 'reports' then
    insert into public.notifications(recipient_id,kind,title,exam_id,document_id)
    select user_id, 'report', 'Có báo cáo cần xử lý', new.exam_id, new.document_id from public.user_roles where role = 'admin';
  else
    insert into public.notifications(recipient_id,kind,title,exam_id)
    select user_id, 'score', 'Điểm của bạn được điều chỉnh', exam_id from public.exam_attempts
    where id = new.attempt_id and user_id is not null;
  end if;
  return null;
end $$;
create trigger n_exam after update on public.exams for each row execute function public.notify();
create trigger n_doc after update of status on public.documents for each row execute function public.notify();
create trigger n_comment after insert on public.comments for each row execute function public.notify();
create trigger n_rating after insert on public.ratings for each row execute function public.notify();
create trigger n_report after insert on public.reports for each row execute function public.notify();
create trigger n_score after insert on public.score_adjustments for each row execute function public.notify();

create function public.announce(p_title text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  insert into public.notifications(kind, title) values ('announcement', p_title);
end $$;

do $$ declare t text; begin
  foreach t in array array['question_corrections','score_adjustments','comments','ratings','likes','reports','notifications','notification_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- không cấp cột new_fraction
create policy adj_read on public.score_adjustments for select to authenticated
  using (exists (select 1 from public.exam_attempts a where a.id = attempt_id));
grant select (id, attempt_id, question_id, before_score, after_score, reason, actor_id, created_at)
  on public.score_adjustments to authenticated;

create policy c_read on public.comments for select using (user_id = auth.uid() or public.is_admin() or
  (deleted_at is null and (exists (select 1 from public.exams e where e.id = exam_id)
    or exists (select 1 from public.documents d where d.id = document_id))));
create policy c_add on public.comments for insert to authenticated with check (user_id = auth.uid() and public.is_active_member()
  and (exists (select 1 from public.exams e where e.id = exam_id) or exists (select 1 from public.documents d where d.id = document_id)));
create policy c_edit on public.comments for update to authenticated
  using ((user_id = auth.uid() and public.is_active_member()) or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
grant select on public.comments to anon, authenticated;
grant insert (exam_id, document_id, parent_id, body), update (body, deleted_at) on public.comments to authenticated;

create policy rt_read on public.ratings for select using (true);
create policy rt_own on public.ratings for all to authenticated
  using (user_id = auth.uid() and public.is_active_member()) with check (user_id = auth.uid() and public.is_active_member());
create policy lk_read on public.likes for select using (true);
create policy lk_own on public.likes for all to authenticated
  using (user_id = auth.uid() and public.is_active_member()) with check (user_id = auth.uid() and public.is_active_member());
grant select on public.ratings, public.likes to anon, authenticated;
grant insert, update, delete on public.ratings to authenticated;
grant insert, delete on public.likes to authenticated;

create policy rp_read on public.reports for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy rp_add on public.reports for insert to authenticated with check (user_id = auth.uid() and public.is_active_member());
create policy rp_admin on public.reports for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.reports to authenticated;
grant insert (exam_id, document_id, question_id, kind, body), update (status) on public.reports to authenticated;

create policy no_read on public.notifications for select to authenticated
  using (public.is_active_member() and (recipient_id is null or recipient_id = auth.uid()));
create policy nr_own on public.notification_reads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_active_member());
grant select on public.notifications, public.notification_reads to authenticated;
grant insert (notification_id) on public.notification_reads to authenticated;

revoke execute on function public.question_fraction(text,jsonb,jsonb,jsonb,jsonb), public.effective_score(uuid),
  public.correction_changes(uuid,jsonb,uuid), public.apply_correction(bigint,uuid), public.notify(),
  public.adjust_question(uuid,jsonb,text,boolean), public.leaderboard(date,int,int),
  public.my_best_scores(), public.announce(text) from public, anon, authenticated;
grant execute on function public.leaderboard(date,int,int) to anon, authenticated;
grant execute on function public.adjust_question(uuid,jsonb,text,boolean), public.my_best_scores(), public.announce(text) to authenticated;

-- Bước 3: đề thi, phiên bản, câu hỏi, đáp án, nhập/xuất JSON (chạy sau 002)
create table public.exams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles,
  title text not null check (char_length(title) between 3 and 150),
  description text not null default '',
  subject_id int not null references public.subjects,
  topic_id int, group_id int references public.exam_groups,
  status text not null default 'draft' check (status in ('draft','active','closed','hidden','deleted')),
  current_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (topic_id, subject_id) references public.topics (id, subject_id));
create table public.exam_versions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams, no int not null,
  change_note text not null default '',
  duration_min int check (duration_min > 0),
  open_at timestamptz, close_at timestamptz, check (close_at > open_at),
  shuffle_q boolean not null default false, shuffle_o boolean not null default false,
  answers_public boolean not null default false,
  created_at timestamptz not null default now(), unique (exam_id, no));
alter table public.exams add foreign key (current_version_id) references public.exam_versions;
create table public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.exam_versions,
  position int not null, type text not null check (type in ('single','true_false','short')),
  content jsonb not null, weight numeric not null check (weight > 0),
  scoring jsonb not null default '{}', unique (version_id, position));
create table public.exam_answers (
  question_id uuid primary key references public.exam_questions,
  answer jsonb not null, explanation text not null default '');
create index on public.exams (subject_id, created_at desc);
create index on public.exams (owner_id);
create trigger exams_touch before update on public.exams for each row execute function public.touch_updated_at();

-- "0,5" = "0.5"; chấp nhận phân số a/b; dạng mơ hồ bị từ chối
create function public.parse_number(p text) returns numeric language plpgsql immutable set search_path = '' as $$
declare s text := replace(regexp_replace(p, '\s', '', 'g'), ',', '.');
begin
  if s ~ '^-?\d+(\.\d+)?$' then return s::numeric; end if;
  if s ~ '^-?\d+/\d+$' and split_part(s,'/',2)::numeric <> 0 then
    return split_part(s,'/',1)::numeric / split_part(s,'/',2)::numeric; end if;
  return null;
end $$;

create function public.check_question(q jsonb) returns void language plpgsql immutable set search_path = '' as $$
declare k text; arr jsonb; n int; t jsonb; prev numeric := 0; e jsonb;
begin
  if coalesce(btrim(q->>'text'), '') = '' then raise exception 'thiếu nội dung'; end if;
  if coalesce((q->>'weight')::numeric, 1) <= 0 then raise exception 'trọng số phải > 0'; end if;
  if q->>'type' in ('single','true_false') then
    k := case q->>'type' when 'single' then 'options' else 'items' end;
    arr := q->k;
    if coalesce(jsonb_typeof(arr), '') <> 'array' then raise exception 'thiếu %', k; end if;
    n := jsonb_array_length(arr);
    if n not between 2 and 8 then raise exception '% cần 2 đến 8 mục', k; end if;
    if (select count(distinct x->>'id') from jsonb_array_elements(arr) x) <> n then raise exception 'id thiếu hoặc trùng'; end if;
    if exists (select 1 from jsonb_array_elements(arr) x where coalesce(x->>'text','') = '' and coalesce(x->>'image','') = '')
      then raise exception 'có mục trống'; end if;
    if k = 'options' then
      if not exists (select 1 from jsonb_array_elements(arr) x where x->>'id' = q->>'answer')
        then raise exception 'đáp án không khớp phương án'; end if;
    else
      if exists (select 1 from jsonb_array_elements(arr) x where coalesce(jsonb_typeof(x->'answer'),'') <> 'boolean')
        then raise exception 'mỗi ý cần answer true/false'; end if;
      if q#>>'{scoring,mode}' = 'tiered' then
        t := q#>'{scoring,table}';
        if coalesce(jsonb_typeof(t),'') <> 'array' or jsonb_array_length(t) <> n then raise exception 'bảng điểm phải có % mức', n; end if;
        for e in select * from jsonb_array_elements(t) loop
          if e::text::numeric < prev or e::text::numeric > 1 then raise exception 'bảng điểm phải tăng dần trong 0..1'; end if;
          prev := e::text::numeric;
        end loop;
        if prev <> 1 then raise exception 'mức cuối phải là 1'; end if;
      elsif coalesce(q#>>'{scoring,mode}', 'per_item') <> 'per_item' then raise exception 'cách chấm không hợp lệ';
      elsif exists (select 1 from jsonb_array_elements(arr) x where coalesce((x->>'points')::numeric, 1) <= 0)
        then raise exception 'điểm mỗi ý phải > 0';
      end if;
    end if;
  elsif q->>'type' = 'short' then
    if coalesce(jsonb_typeof(q->'answers'),'') <> 'array' or jsonb_array_length(q->'answers') = 0
      then raise exception 'thiếu answers'; end if;
    if exists (select 1 from jsonb_array_elements_text(q->'answers') a where public.parse_number(a) is null)
      then raise exception 'đáp án không phải số'; end if;
    if coalesce((q->>'tolerance')::numeric, 0) < 0 then raise exception 'sai số âm'; end if;
  else raise exception 'loại câu không hỗ trợ';
  end if;
end $$;

-- Mỗi lần lưu tạo một phiên bản mới; cũng là hàm nhập JSON
create function public.save_exam(p_doc jsonb, p_exam uuid default null, p_publish boolean default false, p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare ex public.exams; vid uuid; qid uuid; q jsonb; i bigint; errs text[] := '{}';
begin
  if not public.is_active_member() then raise exception 'forbidden'; end if;
  if p_doc->>'schema_version' is distinct from '1' then raise exception 'schema_version phải là 1'; end if;
  if coalesce(jsonb_typeof(p_doc->'questions'),'') <> 'array'
     or jsonb_array_length(p_doc->'questions') not between 1 and 200 then raise exception 'cần 1 đến 200 câu'; end if;
  for q, i in select * from jsonb_array_elements(p_doc->'questions') with ordinality loop
    begin perform public.check_question(q);
    exception when others then errs := errs || format('Câu %s: %s', i, sqlerrm); end;
  end loop;
  if cardinality(errs) > 0 then raise exception '%', array_to_string(errs, E'\n'); end if;

  if p_exam is null then
    insert into public.exams (owner_id, title, subject_id)
    values (auth.uid(), btrim(p_doc->>'title'), (p_doc->>'subject_id')::int) returning * into ex;
  else
    select * into ex from public.exams where id = p_exam and status <> 'deleted' for update;
    if ex.id is null or (ex.owner_id <> auth.uid() and not public.is_admin()) then raise exception 'forbidden'; end if;
  end if;
  insert into public.exam_versions (exam_id, no, change_note, duration_min, open_at, close_at, shuffle_q, shuffle_o, answers_public)
  values (ex.id, (select coalesce(max(no),0)+1 from public.exam_versions where exam_id = ex.id), coalesce(p_note,''),
    (p_doc->>'duration_min')::int, (p_doc->>'open_at')::timestamptz, (p_doc->>'close_at')::timestamptz,
    coalesce((p_doc->>'shuffle_questions')::boolean, false), coalesce((p_doc->>'shuffle_options')::boolean, false),
    coalesce((p_doc->>'answers_public')::boolean, false)) returning id into vid;

  for q, i in select * from jsonb_array_elements(p_doc->'questions') with ordinality loop
    insert into public.exam_questions (version_id, position, type, content, weight, scoring)
    values (vid, i, q->>'type',
      jsonb_strip_nulls(jsonb_build_object('text', q->'text', 'image', q->'image',
        'options', (select jsonb_agg(x) from jsonb_array_elements(q->'options') x),
        'items', (select jsonb_agg(x - 'answer' - 'explanation') from jsonb_array_elements(q->'items') x))),
      coalesce((q->>'weight')::numeric, 1), coalesce(q->'scoring', '{}')) returning id into qid;
    insert into public.exam_answers values (qid,
      case q->>'type'
        when 'single' then jsonb_build_object('option', q->'answer')
        when 'true_false' then jsonb_build_object('items',
          (select jsonb_object_agg(x->>'id', jsonb_build_object('answer', x->'answer', 'explanation', x->'explanation'))
           from jsonb_array_elements(q->'items') x))
        else jsonb_build_object('values', q->'answers', 'tolerance', coalesce(q->'tolerance', '0')) end,
      coalesce(q->>'explanation', ''));
  end loop;

  update public.exams set title = btrim(p_doc->>'title'), description = coalesce(p_doc->>'description',''),
    subject_id = (p_doc->>'subject_id')::int, topic_id = (p_doc->>'topic_id')::int,
    group_id = (p_doc->>'group_id')::int, current_version_id = vid,
    status = case when p_publish and status = 'draft' then 'active' else status end
  where id = ex.id;
  insert into public.activity_logs(actor_id, action, target_id) values (auth.uid(), 'exam.save', ex.id);
  return ex.id;
end $$;

create function public.import_exams(p_docs jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare d jsonb; ids uuid[] := '{}';
begin
  if jsonb_array_length(p_docs) > 20 then raise exception 'tối đa 20 đề mỗi lần'; end if;
  for d in select * from jsonb_array_elements(p_docs) loop ids := ids || public.save_exam(d); end loop;
  return ids; -- một đề lỗi thì không đề nào được nhập
end $$;

create function public.set_exam_status(p_exam uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active_member() then raise exception 'forbidden'; end if;
  update public.exams set status = p_status
   where id = p_exam and status <> 'deleted' and (owner_id = auth.uid() or public.is_admin());
  if not found then raise exception 'forbidden'; end if;
  insert into public.activity_logs(actor_id, action, target_id, detail)
  values (auth.uid(), 'exam.status', p_exam, jsonb_build_object('status', p_status));
end $$;

-- Đọc trực tiếp câu hỏi/đáp án: chủ đề, Admin, hoặc đề công khai đáp án.
-- Đề ẩn đáp án chỉ phát câu hỏi qua lượt thi (bước 4).
create function public.can_read_version(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.exam_versions v join public.exams e on e.id = v.exam_id
    where v.id = p_version and (public.is_admin()
      or (e.owner_id = auth.uid() and e.status <> 'deleted')
      or (e.status in ('active','closed') and e.current_version_id = v.id and v.answers_public
          and (v.open_at is null or v.open_at <= now()))))
$$;

alter table public.exams enable row level security;
alter table public.exam_versions enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_answers enable row level security;
create policy e_read on public.exams for select
  using (status in ('active','closed') or (owner_id = auth.uid() and status <> 'deleted') or public.is_admin());
create policy v_read on public.exam_versions for select using (exists (select 1 from public.exams e
  where e.id = exam_id and (e.current_version_id = exam_versions.id or e.owner_id = auth.uid() or public.is_admin())));
create policy q_read on public.exam_questions for select using (public.can_read_version(version_id));
create policy a_read on public.exam_answers for select using (exists
  (select 1 from public.exam_questions q where q.id = question_id and public.can_read_version(q.version_id)));
revoke all on public.exams, public.exam_versions, public.exam_questions, public.exam_answers from anon, authenticated;
grant select on public.exams, public.exam_versions, public.exam_questions, public.exam_answers to anon, authenticated;
grant all on public.exams, public.exam_versions, public.exam_questions, public.exam_answers to service_role;

revoke execute on function public.parse_number(text), public.check_question(jsonb),
  public.save_exam(jsonb,uuid,boolean,text), public.import_exams(jsonb),
  public.set_exam_status(uuid,text), public.can_read_version(uuid) from public, anon, authenticated;
grant execute on function public.save_exam(jsonb,uuid,boolean,text), public.import_exams(jsonb),
  public.set_exam_status(uuid,text) to authenticated;
grant execute on function public.can_read_version(uuid) to anon, authenticated, service_role;

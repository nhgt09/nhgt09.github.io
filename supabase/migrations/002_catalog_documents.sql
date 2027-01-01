-- Bước 2: danh mục, cấu hình, tài liệu, Storage (chạy sau 001)
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create table public.grades (id int generated always as identity primary key, name text not null unique);
create table public.subjects (
  id int generated always as identity primary key,
  grade_id int not null references public.grades on delete restrict,
  name text not null, unique (grade_id, name));
create table public.topics (
  id int generated always as identity primary key,
  subject_id int not null references public.subjects on delete restrict,
  name text not null, unique (subject_id, name), unique (id, subject_id));
create table public.exam_groups (id int generated always as identity primary key, name text not null unique);
create table public.system_settings (key text primary key, value bigint not null check (value > 0));
insert into public.system_settings values ('max_file_bytes', 10485760), ('user_quota_bytes', 20971520);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null default '' check (char_length(description) <= 2000),
  subject_id int not null references public.subjects,
  topic_id int,
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  path text not null unique,
  ext text not null, mime text not null,
  size bigint not null check (size > 0),
  status text not null default 'pending' check (status in ('pending','ready','rejected')),
  view_count int not null default 0,
  download_count int not null default 0,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (topic_id, subject_id) references public.topics (id, subject_id));
create index on public.documents (subject_id, created_at desc);
create index on public.documents (owner_id);
create index on public.documents using gin (search_text extensions.gin_trgm_ops);

create function public.documents_search() returns trigger language plpgsql set search_path = '' as $$
begin
  new.search_text = lower(extensions.unaccent('extensions.unaccent'::regdictionary,
    new.title || ' ' || array_to_string(new.tags, ' ')));
  return new;
end $$;
create trigger documents_search before insert or update of title, tags on public.documents
  for each row execute function public.documents_search();
create trigger documents_touch before update of title, description, subject_id, topic_id, tags on public.documents
  for each row execute function public.touch_updated_at();

-- Mỗi người/thiết bị tính 1 lần mỗi ngày (giờ Việt Nam)
create table public.document_events (
  document_id uuid not null references public.documents on delete cascade,
  viewer text not null, kind text not null check (kind in ('view','download')),
  day date not null, primary key (document_id, viewer, kind, day));

create function public.track_document(p_doc uuid, p_kind text, p_device uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v text := coalesce(auth.uid()::text, 'g:' || p_device::text);
begin
  if v is null or not exists (select 1 from public.documents
      where id = p_doc and status = 'ready' and deleted_at is null) then return; end if;
  insert into public.document_events values (p_doc, v, p_kind, (now() at time zone 'Asia/Ho_Chi_Minh')::date)
    on conflict do nothing;
  if found then
    update public.documents set view_count = view_count + (p_kind = 'view')::int,
      download_count = download_count + (p_kind = 'download')::int where id = p_doc;
  end if;
end $$;

create function public.create_document(p_title text, p_description text, p_subject int,
  p_topic int, p_tags text[], p_ext text, p_size bigint)
returns table (doc_id uuid, doc_path text, doc_mime text)
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_ext text := lower(p_ext); v_mime text; v_used bigint;
begin
  if not public.is_active_member() then raise exception 'forbidden'; end if;
  v_mime := case v_ext
    when 'pdf' then 'application/pdf' when 'png' then 'image/png'
    when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg' when 'doc' then 'application/msword'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' end;
  if v_mime is null then raise exception 'invalid_type'; end if;
  if p_size > (select value from public.system_settings where key = 'max_file_bytes')
    then raise exception 'file_too_large'; end if;
  perform 1 from public.profiles where id = auth.uid() for update; -- chống lách hạn mức khi tải song song
  select coalesce(sum(size), 0) into v_used from public.documents
    where owner_id = auth.uid() and deleted_at is null and status <> 'rejected';
  if v_used + p_size > (select value from public.system_settings where key = 'user_quota_bytes')
    then raise exception 'quota_exceeded'; end if;
  insert into public.documents (id, owner_id, title, description, subject_id, topic_id, tags, path, ext, mime, size)
  values (v_id, auth.uid(), btrim(p_title), coalesce(p_description, ''), p_subject, p_topic,
    coalesce(p_tags, '{}'), auth.uid() || '/' || v_id || '.' || v_ext, v_ext, v_mime, p_size);
  return query select v_id, auth.uid() || '/' || v_id || '.' || v_ext, v_mime;
end $$;

-- RLS
do $$ declare t text; begin
  foreach t in array array['grades','subjects','topics','exam_groups','system_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy read_all on public.%I for select using (true)', t);
    execute format('create policy admin_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

alter table public.documents enable row level security;
alter table public.document_events enable row level security;
create policy d_read on public.documents for select
  using ((status = 'ready' and deleted_at is null) or owner_id = auth.uid() or public.is_admin());
create policy d_update on public.documents for update to authenticated
  using (deleted_at is null and ((owner_id = auth.uid() and public.is_active_member()) or public.is_admin()))
  with check ((owner_id = auth.uid() and public.is_active_member()) or public.is_admin());
revoke all on public.documents, public.document_events from anon, authenticated;
grant select on public.documents to anon, authenticated;
grant update (title, description, subject_id, topic_id, tags) on public.documents to authenticated;
grant all on public.documents, public.document_events to service_role;

revoke execute on function public.create_document(text,text,int,int,text[],text,bigint),
  public.track_document(uuid,text,uuid), public.documents_search() from public, anon, authenticated;
grant execute on function public.create_document(text,text,int,int,text[],text,bigint) to authenticated;
grant execute on function public.track_document(uuid,text,uuid) to anon, authenticated;

-- Storage: bucket riêng tư, không cho ghi đè, quyền đọc đi theo RLS của documents
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 20971520);
create policy doc_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'documents' and public.is_active_member() and exists (
    select 1 from public.documents d where d.path = objects.name
      and d.owner_id = auth.uid() and d.status = 'pending' and d.deleted_at is null));
create policy doc_read on storage.objects for select to anon, authenticated using (
  bucket_id = 'documents' and exists (select 1 from public.documents d where d.path = objects.name));

-- Dữ liệu khởi tạo (Admin sửa được)
insert into public.grades (name) values ('10'), ('11'), ('12');
insert into public.subjects (grade_id, name)
select g.id, s from public.grades g, unnest(array['Toán','Ngữ văn','Tiếng Anh','Vật lí',
  'Hóa học','Sinh học','Lịch sử','Địa lí','Tin học']) s;

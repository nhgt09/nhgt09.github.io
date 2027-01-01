-- Tài liệu chia sẻ bằng liên kết Google Drive, chạy sau 005.
alter table public.documents add column source_url text;

create function public.create_drive_document(p_title text, p_description text, p_subject int, p_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid();
begin
  if not public.is_active_member() then raise exception 'forbidden'; end if;
  if p_url is null or p_url !~ '^https://(drive[.]google[.]com/(file/d/[A-Za-z0-9_-]+|drive/(u/[0-9]+/)?folders/[A-Za-z0-9_-]+|open[?]id=[A-Za-z0-9_-]+)|docs[.]google[.]com/(document|spreadsheets|presentation)/d/[A-Za-z0-9_-]+)([/?#&].*)?$'
    then raise exception 'invalid_drive_url'; end if;
  insert into public.documents(id,owner_id,title,description,subject_id,path,ext,mime,size,status,source_url)
  values (v_id,auth.uid(),btrim(p_title),coalesce(p_description,''),p_subject,
    'drive:' || v_id,'drive','text/uri-list',1,'ready',p_url);
  return v_id;
end $$;

create function public.remove_drive_document(p_doc uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active_member() then raise exception 'forbidden'; end if;
  update public.documents set deleted_at = now()
    where id = p_doc and source_url is not null and deleted_at is null
      and (owner_id = auth.uid() or public.is_admin());
  if not found then raise exception 'not_found'; end if;
end $$;
revoke execute on function public.create_drive_document(text,text,int,text),
  public.remove_drive_document(uuid) from public, anon;
grant execute on function public.create_drive_document(text,text,int,text),
  public.remove_drive_document(uuid) to authenticated;

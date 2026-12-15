-- Bước 1: tài khoản, phân quyền, RLS
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 40),
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.user_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member','admin'))
);
create table public.account_status (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active','locked','disabled'))
);
create table public.membership_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  max_uses int not null check (max_uses > 0),
  used int not null default 0,
  expires_at timestamptz not null,
  revoked boolean not null default false
);
create table public.register_attempts (ip_hash text not null, created_at timestamptz not null default now());
create index on public.register_attempts (ip_hash, created_at);
create table public.activity_logs (
  id bigint generated always as identity primary key,
  actor_id uuid, action text not null, target_id uuid,
  detail jsonb not null default '{}', created_at timestamptz not null default now()
);

-- Tài khoản bị khóa hoặc đang bị buộc đổi mật khẩu không được coi là Member
create function public.is_active_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_status s join public.profiles p on p.id = s.user_id
    where s.user_id = auth.uid() and s.status = 'active' and not p.must_change_password)
$$;
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_active_member() and exists
    (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
$$;

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Đổi mật khẩu thành công thì gỡ cờ buộc đổi (client không tự gỡ được)
create function public.on_password_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update public.profiles set must_change_password = false where id = new.id; return new; end $$;
create trigger password_changed after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.on_password_changed();

-- Chỉ Edge Function gọi: kiểm tra mã mời và tạo hồ sơ trong một giao dịch
create function public.create_member(p_user uuid, p_username text, p_display text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select id into c from public.membership_codes
   where code_hash = encode(sha256(convert_to(upper(btrim(p_code)),'UTF8')),'hex')
     and not revoked and expires_at > now() and used < max_uses
   for update;
  if c is null then raise exception 'invalid_code'; end if;
  update public.membership_codes set used = used + 1 where id = c;
  insert into public.profiles(id, username, display_name) values (p_user, p_username, btrim(p_display));
  insert into public.user_roles(user_id) values (p_user);
  insert into public.account_status(user_id) values (p_user);
end $$;

create function public.check_register_rate(p_ip text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.register_attempts where created_at < now() - interval '1 day';
  insert into public.register_attempts(ip_hash) values (p_ip);
  -- cả lớp có thể chung một IP Wi-Fi nên để mức rộng
  return (select count(*) <= 60 from public.register_attempts
          where ip_hash = p_ip and created_at > now() - interval '15 minutes');
end $$;

create function public.admin_create_code(p_max int, p_days int) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  insert into public.membership_codes(code_hash, max_uses, expires_at)
  values (encode(sha256(convert_to(v,'UTF8')),'hex'), p_max, now() + make_interval(days => p_days));
  insert into public.activity_logs(actor_id, action) values (auth.uid(), 'code.create');
  return v;
end $$;

create function public.admin_set_account(p_user uuid, p_status text, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_self'; end if;
  update public.account_status set status = p_status where user_id = p_user;
  if not found then raise exception 'not_found'; end if;
  update public.user_roles set role = p_role where user_id = p_user;
  insert into public.activity_logs(actor_id, action, target_id, detail)
  values (auth.uid(), 'account.update', p_user, jsonb_build_object('status',p_status,'role',p_role));
end $$;

-- Tên hiển thị công khai. View chạy bằng quyền chủ view một cách có chủ ý, chỉ lộ 2 cột
create view public.public_profiles as select id, display_name from public.profiles;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.account_status enable row level security;
alter table public.membership_codes enable row level security;
alter table public.register_attempts enable row level security;
alter table public.activity_logs enable row level security;

create policy p_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy p_update on public.profiles for update to authenticated
  using (id = auth.uid() and public.is_active_member()) with check (id = auth.uid());
create policy r_read on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy s_read on public.account_status for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy c_read on public.membership_codes for select to authenticated using (public.is_admin());
create policy l_read on public.activity_logs for select to authenticated using (public.is_admin());

-- Quyền tối thiểu, khai báo rõ
revoke all on public.profiles, public.user_roles, public.account_status, public.membership_codes,
  public.register_attempts, public.activity_logs, public.public_profiles from anon, authenticated;
grant select on public.profiles, public.user_roles, public.account_status,
  public.membership_codes, public.activity_logs to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select on public.public_profiles to anon, authenticated;
grant all on public.profiles, public.user_roles, public.account_status, public.membership_codes,
  public.register_attempts, public.activity_logs to service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_active_member(), public.is_admin() to anon, authenticated, service_role;
grant execute on function public.admin_create_code(int,int), public.admin_set_account(uuid,text,text) to authenticated;
grant execute on function public.create_member(uuid,text,text,text), public.check_register_rate(text) to service_role;

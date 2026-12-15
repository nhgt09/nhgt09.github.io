-- Chạy trong SQL Editor. Mọi thay đổi được rollback; lỗi "FAIL..." nghĩa là RLS sai.
begin;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a','t_admin@users.invalid'),
 ('00000000-0000-0000-0000-00000000000b','t_member@users.invalid');
insert into public.membership_codes(code_hash,max_uses,expires_at)
 values (encode(sha256('TESTCODE'),'hex'),2,now()+interval '1 hour');
select public.create_member('00000000-0000-0000-0000-00000000000a','t_admin','Admin Test','testcode');
select public.create_member('00000000-0000-0000-0000-00000000000b','t_member','Member Test','TESTCODE');
update public.user_roles set role='admin' where user_id='00000000-0000-0000-0000-00000000000a';

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}',true);
do $$ begin
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL member sees others'; end if;
  if public.is_admin() then raise exception 'FAIL member is admin'; end if;
  begin update public.user_roles set role='admin'; raise exception 'FAIL self promote';
  exception when insufficient_privilege then null; end;
  begin perform public.create_member(gen_random_uuid(),'x_x','Xx','TESTCODE'); raise exception 'FAIL direct create';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',true);
select public.admin_set_account('00000000-0000-0000-0000-00000000000b','locked','member');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}',true);
do $$ begin
  if public.is_active_member() then raise exception 'FAIL locked still active'; end if;
end $$;

set local role anon;
do $$ begin
  begin perform * from public.profiles; raise exception 'FAIL guest reads profiles';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.public_profiles) < 2 then raise exception 'FAIL guest view'; end if;
end $$;
select 'PASS' as result;
rollback;

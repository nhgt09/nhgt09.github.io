-- Chạy trong SQL Editor sau 001 và 002. Mọi thay đổi được rollback.
begin;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000c1','t_c1@users.invalid'),
 ('00000000-0000-0000-0000-0000000000c2','t_c2@users.invalid');
insert into public.membership_codes(code_hash,max_uses,expires_at)
 values (encode(sha256('TESTDOC'),'hex'),2,now()+interval '1 hour');
select public.create_member('00000000-0000-0000-0000-0000000000c1','t_c1','Test One','TESTDOC');
select public.create_member('00000000-0000-0000-0000-0000000000c2','t_c2','Test Two','TESTDOC');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}',true);
select public.create_document('Đề cương Toán','',(select min(id) from public.subjects),null,'{}','pdf',1000);
do $$ begin
  begin perform public.create_document('Quá lớn','',(select min(id) from public.subjects),null,'{}','pdf',99999999);
    raise exception 'FAIL size limit';
  exception when raise_exception then if sqlerrm <> 'file_too_large' then raise; end if; end;
  begin update public.documents set status='ready'; raise exception 'FAIL self approve';
  exception when insufficient_privilege then null; end;
  begin insert into public.grades(name) values ('13'); raise exception 'FAIL member edits catalog';
  exception when insufficient_privilege then null; end;
  if not exists (select 1 from public.documents where search_text like '%de cuong toan%')
    then raise exception 'FAIL search'; end if;
end $$;

set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  if exists (select 1 from public.documents where owner_id='00000000-0000-0000-0000-0000000000c1')
    then raise exception 'FAIL guest sees pending'; end if;
end $$;

reset role;
update public.documents set status='ready' where owner_id='00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}',true);
do $$ declare n int; begin
  update public.documents set title='Bị sửa trộm' where owner_id='00000000-0000-0000-0000-0000000000c1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL edit others'; end if;
end $$;
select 'PASS' as result;
rollback;

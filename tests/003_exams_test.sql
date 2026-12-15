-- Chạy sau 001..003. Mọi thay đổi được rollback.
begin;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000e1','t_e1@users.invalid');
insert into public.membership_codes(code_hash,max_uses,expires_at)
 values (encode(sha256('TESTEXAM'),'hex'),1,now()+interval '1 hour');
select public.create_member('00000000-0000-0000-0000-0000000000e1','t_e1','Exam Test','TESTEXAM');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}',true);
select public.save_exam(jsonb_build_object('schema_version',1,'title','Đề kiểm thử','subject_id',(select min(id) from public.subjects),
  'questions','[{"type":"short","text":"1/2 = ?","answers":["0,5"]}]'::jsonb), null, true);
do $$ begin
  if (select count(*) from public.exam_answers) < 1 then raise exception 'FAIL owner cannot read'; end if;
  begin perform public.save_exam('{"schema_version":1,"questions":[{"type":"short","text":"x","answers":["abc"]}]}');
    raise exception 'FAIL invalid accepted';
  exception when raise_exception then if sqlerrm not like 'Câu 1%' then raise; end if; end;
  begin update public.exam_answers set answer='{}'; raise exception 'FAIL direct write';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  if not exists (select 1 from public.exams where title='Đề kiểm thử') then raise exception 'FAIL guest list'; end if;
  if exists (select 1 from public.exam_answers a join public.exam_questions q on q.id=a.question_id
             where q.content->>'text'='1/2 = ?') then raise exception 'FAIL hidden answer leaked'; end if;
  begin perform public.save_exam('{}'); raise exception 'FAIL guest write';
  exception when insufficient_privilege then null; end;
end $$;
select 'PASS' as result;
rollback;

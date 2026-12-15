-- Chạy sau 001..005. Mọi thay đổi được rollback.
begin;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000000055','t_55@users.invalid');
insert into public.membership_codes(code_hash,max_uses,expires_at)
 values (encode(sha256('TESTFIVE'),'hex'),1,now()+interval '1 hour');
select public.create_member('00000000-0000-0000-0000-000000000055','t_55','Five Test','TESTFIVE');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000055","role":"authenticated"}',true);
do $$ declare e uuid; p jsonb; q uuid; r jsonb; pre jsonb; begin
  e := public.save_exam(jsonb_build_object('schema_version',1,'title','Đề sửa điểm',
    'subject_id',(select min(id) from public.subjects),
    'questions','[{"type":"short","text":"2+2","answers":["5"]}]'::jsonb), null, true);
  p := public.start_attempt(e); q := (p->'questions'->0->>'id')::uuid;
  r := public.submit_attempt((p->>'id')::uuid, jsonb_build_array(jsonb_build_object('question_id', q, 'revision', 1,
    'value', '{"text":"4"}'::jsonb)));
  if (r->>'score')::numeric <> 0 then raise exception 'FAIL first score'; end if;
  pre := public.adjust_question(q, '{"values":["4"]}', 'Đáp án đúng là 4');
  if (pre->>'affected')::int <> 1 then raise exception 'FAIL preview'; end if;
  perform public.adjust_question(q, '{"values":["4"]}', 'Đáp án đúng là 4', true);
  if (select total from public.leaderboard() where user_id = auth.uid()) <> 10 then raise exception 'FAIL leaderboard'; end if;
  insert into public.comments(exam_id, body) values (e, 'ok');
  update public.comments set deleted_at = now() where exam_id = e;
  begin update public.score_adjustments set after_score = 10; raise exception 'FAIL edit history';
  exception when insufficient_privilege then null; end;
end $$;
select 'PASS' as result;
rollback;

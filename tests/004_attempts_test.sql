-- Chạy sau 001..004. Mọi thay đổi được rollback.
begin;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000f1','t_f1@users.invalid');
insert into public.membership_codes(code_hash,max_uses,expires_at)
 values (encode(sha256('TESTTRY'),'hex'),1,now()+interval '1 hour');
select public.create_member('00000000-0000-0000-0000-0000000000f1','t_f1','Try Test','TESTTRY');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}',true);
select public.save_exam(jsonb_build_object('schema_version',1,'title','Đề chấm thử','subject_id',(select min(id) from public.subjects),
  'duration_min',5,'answers_public',false,
  'questions','[{"type":"short","text":"1/2","answers":["0,5"]}]'::jsonb), null, true);

set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ declare p jsonb; r jsonb; r2 jsonb; items jsonb; begin
  p := public.start_attempt((select id from public.exams where title='Đề chấm thử'));
  if p::text like '%0,5%' then raise exception 'FAIL payload leaks answer'; end if;
  begin perform public.get_attempt((p->>'id')::uuid, gen_random_uuid()); raise exception 'FAIL wrong token';
  exception when raise_exception then if sqlerrm <> 'forbidden' then raise; end if; end;
  items := jsonb_build_array(jsonb_build_object('question_id', p->'questions'->0->>'id', 'revision', 1,
    'value', jsonb_build_object('text','0.5')));
  r := public.submit_attempt((p->>'id')::uuid, items, (p->>'token')::uuid);
  r2 := public.submit_attempt((p->>'id')::uuid, '[]', (p->>'token')::uuid);
  if (r->>'score')::numeric <> 10 then raise exception 'FAIL score %', r->>'score'; end if;
  if r <> r2 then raise exception 'FAIL double submit'; end if;
  if r->>'key' is not null then raise exception 'FAIL hidden key shown'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}',true);
do $$ declare e uuid := (select id from public.exams where title='Đề chấm thử'); begin
  if public.start_attempt(e)->>'id' <> public.start_attempt(e)->>'id' then raise exception 'FAIL two open attempts'; end if;
end $$;
select 'PASS' as result;
rollback;

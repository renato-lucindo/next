-- Contract for the 16/12/2026 hardening migrations and es_* owner isolation.
-- Synthetic rows only; every mutation rolls back.
begin;
create function pg_temp.hd_id(n integer) returns uuid language sql immutable as $$select ('fa000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function pg_temp.hd_assert(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;end$$;
create function pg_temp.hd_error(statement text,state text) returns void language plpgsql as $$begin begin execute statement;exception when others then if sqlstate=state then return;end if;raise;end;raise exception 'Expected SQLSTATE % for %',state,statement;end$$;
grant execute on function pg_temp.hd_id(integer),pg_temp.hd_assert(boolean,text),pg_temp.hd_error(text,text) to anon,authenticated;

-- official_role_referee: only canonical roles are accepted.
select pg_temp.hd_assert(
  pg_get_constraintdef((select oid from pg_constraint where conname='game_official_assignments_role_check'))
  !~ 'crewchief','crewchief is no longer a valid official role');
select pg_temp.hd_assert(
  pg_get_constraintdef((select oid from pg_constraint where conname='game_official_assignments_role_check'))
  ~ 'referee','referee is a valid official role');

-- private_explicit_deny: the nine private tables carry an explicit deny policy.
select pg_temp.hd_assert((
  select count(*) from pg_policies
  where schemaname='private' and policyname='deny_direct_access'
    and qual='false' and with_check='false'
    and tablename in ('competition_administration_audit','competition_administration_commands',
      'competition_organizers','dispute_activity','dispute_administration','game_official_assignments',
      'game_officials','game_officiating_commands','game_venues'))=9,'nine explicit deny policies');

-- administration_private_wrappers: public entry points are invoker wrappers,
-- private bodies keep SECURITY DEFINER and no anonymous execution.
select pg_temp.hd_assert(not p.prosecdef,format('%s is invoker',p.oid::regprocedure))
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('save_dispute_administration','save_competition_administration');
select pg_temp.hd_assert((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.prosecdef and p.proname in ('save_dispute_administration','save_competition_administration'))=2,
  'private administration writers remain definer');
select pg_temp.hd_assert(not has_function_privilege('anon','public.save_dispute_administration(jsonb)','execute'),'anon cannot save dispute administration');
select pg_temp.hd_assert(not has_function_privilege('anon','public.save_competition_administration(jsonb)','execute'),'anon cannot save competition administration');
select pg_temp.hd_assert(has_function_privilege('authenticated','public.save_competition_administration(jsonb)','execute'),'authenticated reaches the wrapper');

-- es_*: each authenticated owner sees and changes only their own rows.
insert into auth.users(id) values(pg_temp.hd_id(1)),(pg_temp.hd_id(2));
set local role authenticated;
set local request.jwt.claim.sub='fa000000-0000-4000-8000-000000000001';
insert into public.es_teams(id,owner_id,revision,data)
  values(pg_temp.hd_id(10),pg_temp.hd_id(1),1,jsonb_build_object('ownerId',pg_temp.hd_id(1)::text,'name','Equipe A'));
select pg_temp.hd_assert((select count(*) from public.es_teams)=1,'owner reads own team');
set local request.jwt.claim.sub='fa000000-0000-4000-8000-000000000002';
select pg_temp.hd_assert((select count(*) from public.es_teams)=0,'other user cannot read the team');
update public.es_teams set revision=2 where id=pg_temp.hd_id(10);
delete from public.es_teams where id=pg_temp.hd_id(10);
select pg_temp.hd_error($q$insert into public.es_teams(id,owner_id,revision,data) values(pg_temp.hd_id(11),pg_temp.hd_id(1),1,jsonb_build_object('ownerId',pg_temp.hd_id(1)::text))$q$,'42501');
reset role;
select pg_temp.hd_assert((select revision from public.es_teams where id=pg_temp.hd_id(10))=1,'other user cannot update or delete the team');
set local role anon;
select pg_temp.hd_error('select count(*) from public.es_teams','42501');
select pg_temp.hd_error('select count(*) from public.es_matches','42501');
reset role;
rollback;

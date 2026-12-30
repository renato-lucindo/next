-- PDF review setup: creates the missing game, team registrations and athletes from a
-- reviewed PDF in one transaction. Every write goes through the existing writers, so
-- their validation, locks, receipts and history keep applying. No new tables.
create function private.pdf_name_tokens(p_name text) returns text[] language sql immutable set search_path='' as $$
 select coalesce(array_agg(t order by n),array[]::text[]) from unnest(string_to_array(private.person_name_key(p_name),' ')) with ordinality x(t,n) where t<>'' and t not in('da','das','de','do','dos','e')
$$;
create function public.get_pdf_setup(p_source_id uuid,p_dispute_id uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare parsed jsonb;result jsonb;
begin
 if not exists(select 1 from public.admin_access a where a.user_id=auth.uid() and a.enabled) then raise sqlstate 'PT403' using message='forbidden';end if;
 select s.parsed into parsed from public.pdf_sources s where s.id=p_source_id and s.ready;
 if parsed is null or not exists(select 1 from public.disputes where id=p_dispute_id) then return null;end if;
 with names as materialized (
  select distinct private.pdf_name_tokens(p.value->>'name') tokens from jsonb_array_elements(parsed->'teams') t(value) cross join lateral jsonb_array_elements(t.value->'players') p(value)
 ),active as materialized (
  select e.id,e.person_id,e.registration_id,e.jersey from public.roster_entries e where e.dispute_id=p_dispute_id and e.ended_at is null
 ),known as materialized (
  select p.id,p.name,private.pdf_name_tokens(p.name) tokens from public.persons p
 ),found as (
  -- Broad on purpose: same initial and one more name starting alike. The review screen ranks them.
  select k.id,k.name,a.id entry_id,a.registration_id,a.jersey,
   (select max((select count(*) from unnest(n.tokens[2:]) x where exists(select 1 from unnest(k.tokens[2:]) y where left(x,3)=left(y,3))))
    from names n where left(n.tokens[1],1)=left(k.tokens[1],1)) hits
  from known k left join active a on a.person_id=k.id
 ),chosen as (
  select * from found where registration_id is not null or hits>0 order by (registration_id is null),hits desc nulls last,id limit 1000
 )
 select jsonb_build_object(
  'registrations',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'teamId',t.id,'teamName',t.name,'abbreviation',t.abbreviation) order by r.name,r.id),'[]') from public.registrations r join public.teams t on t.id=r.team_id where r.dispute_id=p_dispute_id),
  'teams',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'abbreviation',x.abbreviation) order by x.name,x.id),'[]') from (select t.id,t.name,t.abbreviation from public.teams t where not exists(select 1 from public.registrations r where r.dispute_id=p_dispute_id and r.team_id=t.id) order by t.name,t.id limit 1000) x),
  'games',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'homeRegistrationId',x.home_registration_id,'awayRegistrationId',x.away_registration_id,'date',x.scheduled_date,'time',to_char(x.scheduled_time,'HH24:MI'),'number',x.game_number) order by x.scheduled_date nulls last,x.id),'[]') from (select * from public.games g where g.dispute_id=p_dispute_id order by g.scheduled_date nulls last,g.id limit 1000) x),
  'people',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sex',a.sex,'federationRegistration',a.federation_registration,
    'entry',case when c.entry_id is null then null else jsonb_build_object('id',c.entry_id,'registrationId',c.registration_id,'jersey',c.jersey) end,
    'contexts',(select coalesce(jsonb_agg(l.label order by l.label),'[]') from (select distinct r.name||' · '||d.category||coalesce(' '||d.division,'') label from public.roster_entries e join public.registrations r on r.id=e.registration_id join public.disputes d on d.id=e.dispute_id where e.person_id=c.id and e.ended_at is null order by 1 limit 4) l)
   ) order by c.name,c.id),'[]') from chosen c left join private.athletes a on a.person_id=c.id)
 ) into result;
 return result;
end$$;
create function private.setup_pdf_review(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare did uuid;c jsonb;field text;maximum integer;
begin
 perform private.require_competition_admin();
 if not private.context_keys(p_command,array['teams','registrations','persons','entries','game','review']) or octet_length(p_command::text)>98304
  or jsonb_typeof(p_command->'review') is distinct from 'object' or jsonb_typeof(p_command->'game') not in('object','null')
 then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
 did:=(p_command->'review'->'document'->>'disputeId')::uuid;
 if did is null or p_command->'review'->'document'->>'gameId' is null then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
 for field,maximum in select * from (values('teams',2),('registrations',2),('persons',24),('entries',24)) v(a,b) loop
  if jsonb_typeof(p_command->field) is distinct from 'array' or jsonb_array_length(p_command->field)>maximum then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  -- Setup only creates; it never edits an existing record.
  for c in select value from jsonb_array_elements(p_command->field) loop
   if c->'expectedVersion' is distinct from '0'::jsonb then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  end loop;
 end loop;
 -- Review writers take this lock before any competition lock.
 perform pg_advisory_xact_lock(hashtextextended('pdf-review:'||(p_command->'review'->>'sourceId'),0));
 for c in select value from jsonb_array_elements(p_command->'teams') loop perform private.save_team(c);end loop;
 for c in select value from jsonb_array_elements(p_command->'persons') loop
  if (c->>'disputeId')::uuid is distinct from did or jsonb_typeof(c->'person'->'athlete') is distinct from 'object' or c->'person'->'coach' is distinct from 'false'::jsonb then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  perform private.save_person(c);
 end loop;
 for c in select value from jsonb_array_elements(p_command->'registrations') loop
  if (c->'registration'->>'disputeId')::uuid is distinct from did then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  perform private.save_registration(c);
 end loop;
 for c in select value from jsonb_array_elements(p_command->'entries') loop
  if not exists(select 1 from public.registrations r where r.id=(c->'entry'->>'registrationId')::uuid and r.dispute_id=did) then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  if exists(select 1 from public.roster_entries e where e.person_id=(c->'entry'->>'personId')::uuid and e.dispute_id=did and e.ended_at is null and e.id<>(c->'entry'->>'id')::uuid) then raise sqlstate 'PT409' using message='athlete_already_registered';end if;
  perform private.save_roster_entry(c);
 end loop;
 c:=p_command->'game';
 if c<>'null'::jsonb then
  if c->'expectedVersion' is distinct from '0'::jsonb or (c->'game'->>'disputeId')::uuid is distinct from did or (c->'game'->>'id')::uuid is distinct from (p_command->'review'->'document'->>'gameId')::uuid then raise sqlstate 'PT400' using message='invalid_pdf_setup';end if;
  perform private.save_game(c);
 end if;
 return private.save_pdf_review(p_command->'review');
exception when invalid_text_representation then raise sqlstate 'PT400' using message='invalid_pdf_setup';
end$$;
create function public.setup_pdf_review(p_command jsonb) returns jsonb language sql set search_path='' as $$select private.setup_pdf_review(p_command)$$;
revoke all on function private.pdf_name_tokens(text),private.setup_pdf_review(jsonb),public.get_pdf_setup(uuid,uuid),public.setup_pdf_review(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.pdf_name_tokens(text),private.setup_pdf_review(jsonb),public.get_pdf_setup(uuid,uuid),public.setup_pdf_review(jsonb) to authenticated;

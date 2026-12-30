-- O papel de técnico pode ser retirado do cadastro. A linha em coaches fica, marcada
-- com removed_at, porque os vínculos encerrados e as súmulas antigas dependem dela.
-- O papel de atleta só sai quando nunca foi usado (elenco, ficha ou premiação).
alter table public.coaches add column removed_at timestamptz;

CREATE OR REPLACE FUNCTION private.save_person(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;cmd uuid;pid uuid;did uuid;expected integer;previous integer;previous_year integer;person jsonb;athlete jsonb;
 receipt private.person_commands%rowtype; title text;key text;field text;existing_sex text;gender_sex text;coach boolean;result jsonb;root uuid;violated text;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(p_command,array['commandId','expectedVersion','disputeId','confirmHomonym','person']) or octet_length(p_command::text)>16384
 then raise sqlstate 'PT400' using message='invalid_person'; end if;
 person:=p_command->'person';athlete:=person->'athlete';
 if not private.context_keys(person,array['id','name','nickname','publicBirthYear','heightCm','weightKg','position','dominantHand','originCity','originState','biography','athlete','coach'])
 or jsonb_typeof(person->'name') is distinct from 'string' or jsonb_typeof(person->'coach') is distinct from 'boolean'
 or jsonb_typeof(p_command->'confirmHomonym') is distinct from 'boolean'
 or jsonb_typeof(p_command->'expectedVersion') is distinct from 'number' or (p_command->>'expectedVersion') !~ '^[0-9]+$'
 then raise sqlstate 'PT400' using message='invalid_person'; end if;
 foreach field in array array['nickname','position','dominantHand','originCity','originState','biography'] loop
  if jsonb_typeof(person->field) not in ('string','null') then raise sqlstate 'PT400' using message='invalid_person'; end if;
 end loop;
 foreach field in array array['publicBirthYear','heightCm','weightKg'] loop
  if jsonb_typeof(person->field) not in ('number','null') then raise sqlstate 'PT400' using message='invalid_person'; end if;
 end loop;
 if person->>'publicBirthYear' is not null and (person->>'publicBirthYear') !~ '^[0-9]+$' then raise sqlstate 'PT400' using message='invalid_person'; end if;
 if athlete<>'null'::jsonb then
  if not private.context_keys(athlete,array['sex','birthDate','federationRegistration']) or jsonb_typeof(athlete->'sex') is distinct from 'string'
  or jsonb_typeof(athlete->'birthDate') not in ('string','null') or jsonb_typeof(athlete->'federationRegistration') not in ('string','null')
  then raise sqlstate 'PT400' using message='invalid_person'; end if;
  if athlete->>'birthDate' is not null and (athlete->>'birthDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise sqlstate 'PT400' using message='invalid_person'; end if;
 end if;
 coach:=(person->>'coach')::boolean;
 if athlete='null'::jsonb and not coach then raise sqlstate 'PT400' using message='person_role_required'; end if;
 cmd:=(p_command->>'commandId')::uuid;pid:=(person->>'id')::uuid;did:=(p_command->>'disputeId')::uuid;expected:=(p_command->>'expectedVersion')::integer;
 if cmd is null or pid is null or expected not between 0 and 2147483646 then raise sqlstate 'PT400' using message='invalid_person'; end if;
 if actor_role='game_operator' and (expected<>0 or athlete='null'::jsonb or coach) then raise sqlstate 'PT403' using message='operator_forbidden'; end if;
 perform pg_advisory_xact_lock(hashtextextended('person-command:'||cmd::text,0));
 select * into receipt from private.person_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden'; end if;
  if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict'; end if;
  return receipt.result;
 end if;
 if exists(select from private.dispute_administration where dispute_id=did and is_test) then raise sqlstate 'PT409' using message='test_global_read_only';end if;
 -- All name changes acquire names before identity rows. Never merge on this key.
 title:=regexp_replace(btrim(person->>'name'),'[[:space:]]+',' ','g');key:=private.person_name_key(title);
 perform pg_advisory_xact_lock(hashtextextended('person-name:'||key,0));
 perform pg_advisory_xact_lock(hashtextextended('person:'||pid::text,0));
 select version,public_birth_year into previous,previous_year from public.persons where id=pid for update;
 if actor_role='game_operator' and found then raise sqlstate 'PT403' using message='operator_forbidden'; end if;
 if (found and previous<>expected) or (not found and expected<>0) then raise sqlstate 'PT409' using message='version_conflict'; end if;
 if previous is null and not (p_command->>'confirmHomonym')::boolean and exists(select 1 from public.persons where name_key=key and id<>pid)
 then raise sqlstate 'PT409' using message='identity_confirmation_required'; end if;
 select sex into existing_sex from private.athletes where person_id=pid;
 if not coach then
  -- Ended memberships and saved games keep pointing at the row; only the role is retired.
  update public.coaches set removed_at=clock_timestamp() where person_id=pid and removed_at is null;
  if found and exists(select 1 from public.staff_entries where person_id=pid and ended_at is null)
  then raise sqlstate 'PT400' using message='coach_role_in_use'; end if;
 end if;
 if existing_sex is not null and athlete='null'::jsonb then
  begin
   delete from private.athletes where person_id=pid;
  exception when foreign_key_violation then
   raise sqlstate 'PT400' using message='athlete_role_in_use';
  end;
 end if;
 if did is not null then
  select case when d.gender='feminino' then 'female' else 'male' end into gender_sex from public.disputes d where d.id=did;
  if gender_sex is null then raise sqlstate 'PT400' using message='invalid_context'; end if;
  if athlete<>'null'::jsonb and ((existing_sex is null and athlete->>'sex'<>gender_sex) or (existing_sex is not null and athlete->>'sex'<>existing_sex))
  then raise sqlstate 'PT400' using message='sex_context_conflict'; end if;
 end if;
 if previous is null then insert into public.persons(id,name) values(pid,title);insert into private.entity_creators(kind,entity_id,actor_id,created_at) values('person',pid,actor,clock_timestamp()) on conflict do nothing;previous:=1;
 else previous:=previous+1;end if;
 update public.persons set name=title,nickname=nullif(regexp_replace(btrim(person->>'nickname'),'[[:space:]]+',' ','g'),''),
 public_birth_year=case when athlete->>'birthDate' is null then (person->>'publicBirthYear')::integer end,height_cm=(person->>'heightCm')::numeric,weight_kg=(person->>'weightKg')::numeric,
 position=nullif(regexp_replace(btrim(person->>'position'),'[[:space:]]+',' ','g'),''),dominant_hand=person->>'dominantHand',
 origin_city=nullif(regexp_replace(btrim(person->>'originCity'),'[[:space:]]+',' ','g'),''),origin_state=nullif(regexp_replace(btrim(person->>'originState'),'[[:space:]]+',' ','g'),''),
 biography=nullif(btrim(person->>'biography'),''),version=previous,saved_at=clock_timestamp() where id=pid;
 if athlete<>'null'::jsonb then
  insert into private.athletes(person_id,sex,birth_date,federation_registration) values(pid,athlete->>'sex',(athlete->>'birthDate')::date,nullif(regexp_replace(btrim(athlete->>'federationRegistration'),'[[:space:]]+',' ','g'),''))
  on conflict(person_id) do update set sex=excluded.sex,birth_date=excluded.birth_date,federation_registration=excluded.federation_registration,
  birth_year=case when excluded.birth_date is not null or (previous_year is not null and person->>'publicBirthYear' is null) then null else private.athletes.birth_year end;
 end if;
 if coach then insert into public.coaches(person_id) values(pid) on conflict(person_id) do update set removed_at=null where public.coaches.removed_at is not null;end if;
 -- Acquire competition locks only after the athlete/coach writes, matching membership lock order.
 for root in select distinct roots.championship_id from (
  select s.championship_id from public.registrations r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id
  where exists(select 1 from public.roster_entries x where x.registration_id=r.id and x.person_id=pid)
     or exists(select 1 from public.staff_entries x where x.registration_id=r.id and x.person_id=pid)
  union select s.championship_id from public.disputes d join public.seasons s on s.id=d.season_id where d.id=did
 ) roots order by roots.championship_id loop
  perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
  update public.championships set saved_at=clock_timestamp() where id=root;
 end loop;
 result:=jsonb_build_object('id',pid,'version',previous);
 insert into private.person_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when unique_violation then
 get stacked diagnostics violated=constraint_name;
 raise sqlstate 'PT400' using message=case violated when 'unique_federation_registration' then 'federation_registration_taken' else 'invalid_person' end;
when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or foreign_key_violation or datetime_field_overflow or invalid_datetime_format then
 raise sqlstate 'PT400' using message='invalid_person';
end
$function$;

CREATE OR REPLACE FUNCTION public.get_person(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname,'publicBirthYear',p.public_birth_year,
 'heightCm',p.height_cm,'weightKg',p.weight_kg,'position',p.position,'dominantHand',p.dominant_hand,
 'originCity',p.origin_city,'originState',p.origin_state,'biography',p.biography,'version',p.version,'savedAt',p.saved_at,
 'coach',exists(select 1 from public.coaches c where c.person_id=p.id and c.removed_at is null),
 'athlete',(select jsonb_build_object('sex',a.sex,'birthDate',a.birth_date,'federationRegistration',a.federation_registration) from private.athletes a where a.person_id=p.id))
 from public.persons p where p.id=p_id
$function$;

CREATE OR REPLACE FUNCTION public.list_persons(p_query text DEFAULT ''::text, p_kind text DEFAULT 'all'::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with matches as (
    select p.id, p.name_key
    from public.persons p
    where length(p_query) <= 120
      and p_offset between 0 and 100000
      and (
        strpos(p.name_key, private.person_name_key(p_query)) > 0
        or (
          p.nickname is not null
          and strpos(private.person_name_key(p.nickname), private.person_name_key(p_query)) > 0
        )
      )
      and (
        p_kind = 'all'
        or (p_kind = 'athlete' and exists (select 1 from private.athletes a where a.person_id = p.id))
        or (p_kind = 'coach' and exists (select 1 from public.coaches c where c.person_id = p.id and c.removed_at is null))
      )
  ),
  page as (
    select * from matches
    order by name_key, id
    limit 20 offset greatest(0, least(p_offset, 100000))
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg((
        select jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'nickname', p.nickname,
          'publicBirthYear', p.public_birth_year,
          'athlete', exists (select 1 from private.athletes a where a.person_id = p.id),
          'coach', exists (select 1 from public.coaches c where c.person_id = p.id and c.removed_at is null),
          'contexts', private.person_contexts(p.id)
        )
        from public.persons p
        where p.id = page.id
      ) order by name_key, id)
      from page
    ), '[]'::jsonb),
    'hasMore', (select p_offset < 100000 and count(*) > p_offset + 20 from matches)
  )
$function$;

CREATE OR REPLACE FUNCTION private.save_staff_entry(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();cmd uuid;eid uuid;rid uuid;pid uuid;did uuid;root uuid;expected integer;old public.staff_entries%rowtype;
 receipt private.staff_commands%rowtype;e jsonb;active boolean;result jsonb;next_version integer;
begin
 perform 1 from public.admin_access a where a.user_id=actor and a.enabled for share;
 if not found then raise sqlstate 'PT403' using message='forbidden';end if;
 if not private.context_keys(p_command,array['commandId','expectedVersion','entry']) or octet_length(p_command::text)>4096 then raise sqlstate 'PT400' using message='invalid_staff';end if;
 e:=p_command->'entry';
 if not private.context_keys(e,array['id','registrationId','personId','role','active']) or jsonb_typeof(e->'role') is distinct from 'string'
 or jsonb_typeof(e->'active') is distinct from 'boolean' or jsonb_typeof(p_command->'expectedVersion') is distinct from 'number'
 or (p_command->>'expectedVersion') !~ '^[0-9]+$' then raise sqlstate 'PT400' using message='invalid_staff';end if;
 cmd:=(p_command->>'commandId')::uuid;eid:=(e->>'id')::uuid;rid:=(e->>'registrationId')::uuid;pid:=(e->>'personId')::uuid;
 expected:=(p_command->>'expectedVersion')::integer;active:=(e->>'active')::boolean;
 if cmd is null or eid is null or rid is null or pid is null or expected not between 0 and 2147483646 then raise sqlstate 'PT400' using message='invalid_staff';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff-command:'||cmd::text,0));
 select * into receipt from private.staff_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 select r.dispute_id,s.championship_id into did,root
 from public.registrations r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id where r.id=rid;
 -- The row lock serializes a new membership with the removal of the coach role.
 perform 1 from public.coaches where person_id=pid and removed_at is null for share;
 if root is null or not found then raise sqlstate 'PT400' using message='invalid_staff_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 perform pg_advisory_xact_lock(hashtextextended('staff:'||eid::text,0));
 select * into old from public.staff_entries where id=eid for update;
 if (found and old.version<>expected) or (not found and expected<>0) then raise sqlstate 'PT409' using message='version_conflict';end if;
 if old.id is not null and (old.registration_id<>rid or old.person_id<>pid or old.dispute_id<>did or old.role<>e->>'role' or old.ended_at is not null)
 then raise sqlstate 'PT400' using message='immutable_membership';end if;
 if old.id is null then
  if not active then raise sqlstate 'PT400' using message='new_membership_must_be_active';end if;
  insert into public.staff_entries(id,registration_id,dispute_id,person_id,role) values(eid,rid,did,pid,e->>'role');next_version:=1;
 else
  next_version:=old.version+1;
  update public.staff_entries set role=e->>'role',ended_at=case when active then null else clock_timestamp() end,
  version=next_version,saved_at=clock_timestamp() where id=eid;
 end if;
 update public.championships set saved_at=clock_timestamp() where id=root;
 result:=jsonb_build_object('id',eid,'version',next_version);
 insert into private.staff_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then
 raise sqlstate 'PT400' using message='invalid_staff';
end
$function$;

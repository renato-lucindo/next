-- Scoped write RPCs for game_operator (part 2).

-- === private.save_game_occurrence ===
CREATE OR REPLACE FUNCTION private.save_game_occurrence(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;did uuid;gid uuid;oid uuid;root uuid;g public.games%rowtype;prior private.game_occurrence_commands%rowtype;old_id uuid;old_version integer;rv integer;pv integer;ctx jsonb;fp text;e jsonb;d jsonb;wo jsonb;winner uuid;msg text;now_at timestamptz;result jsonb;next_version integer;begin
 actor_role:=private.require_panel_actor_role(actor);
 if octet_length(p_command::text)>65536 or not private.context_keys(p_command,array['commandId','disputeId','gameId','occurrenceId','expectedVersion','expectedGameVersion','expectedPublicationVersion','expectedRegulationVersion','expectedContextFingerprint','effect','reason','acknowledgeImpact']) or not private.regulation_uuid(p_command->'commandId') or not private.regulation_uuid(p_command->'disputeId') or not private.regulation_uuid(p_command->'gameId') or not private.regulation_uuid(p_command->'occurrenceId') or not private.regulation_integer(p_command->'expectedVersion',0,2147483646) or not private.regulation_integer(p_command->'expectedGameVersion',1,2147483647) or not private.regulation_integer(p_command->'expectedPublicationVersion',0,2147483647) or not private.regulation_integer(p_command->'expectedRegulationVersion',0,2147483647) or jsonb_typeof(p_command->'expectedContextFingerprint') is distinct from 'string' or p_command->>'expectedContextFingerprint'!~'^[a-f0-9]{64}$' or jsonb_typeof(p_command->'acknowledgeImpact') is distinct from 'boolean' or not private.valid_game_occurrence_effect(p_command->'effect') then raise sqlstate 'PT400' using message='invalid_occurrence';end if;
 msg:=private.occurrence_reason(p_command->'reason');if msg is null then raise sqlstate 'PT400' using message='invalid_occurrence';end if;
 cmd:=(p_command->>'commandId')::uuid;did:=(p_command->>'disputeId')::uuid;gid:=(p_command->>'gameId')::uuid;oid:=(p_command->>'occurrenceId')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('occurrence-command:'||cmd::text,0));
 select * into prior from private.game_occurrence_commands where command_id=cmd;
 if found then
  if prior.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if prior.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return prior.result;
 end if;
 select s.championship_id into root from public.games game join public.disputes dispute on dispute.id=game.dispute_id join public.seasons s on s.id=dispute.season_id where game.id=gid;
 if root is null then raise sqlstate 'PT404' using message='game_not_found';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 select * into g from public.games where id=gid;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 if g.dispute_id<>did then raise sqlstate 'PT400' using message='invalid_occurrence_context';end if;
 select version into pv from public.published_games where game_id=gid;
 select version into rv from private.regulation_heads where dispute_id=did;
 select o.id,h.version into old_id,old_version from private.game_occurrence_records o join private.game_occurrence_heads h on h.id=o.id where o.game_id=gid;
 if coalesce(old_version,0)<>(p_command->>'expectedVersion')::integer or (old_id is not null and old_id<>oid) then raise sqlstate 'PT409' using message='version_conflict';end if;
 if g.version<>(p_command->>'expectedGameVersion')::integer or coalesce(pv,0)<>(p_command->>'expectedPublicationVersion')::integer or coalesce(rv,0)<>(p_command->>'expectedRegulationVersion')::integer then raise sqlstate 'PT409' using message='context_conflict';end if;
 ctx:=private.regulation_context(did);fp:=encode(sha256(convert_to(ctx::text,'UTF8')),'hex');
 if fp<>p_command->>'expectedContextFingerprint' then raise sqlstate 'PT409' using message='context_conflict';end if;
 if coalesce(pv,0)>0 and p_command->'acknowledgeImpact'<>'true'::jsonb then raise sqlstate 'PT400' using message='occurrence_impact_required';end if;
 e:=nullif(p_command->'effect','null'::jsonb);
 if actor_role='game_operator' then
  if e is not null and e->>'kind' is distinct from 'wo' then raise sqlstate 'PT403' using message='operator_forbidden';end if;
  op_access:=private.game_operator_access(gid,actor);
  if not coalesce((op_access->>'canEdit')::boolean,false) then raise sqlstate 'PT403' using message=coalesce('operator_'||(op_access->>'lockedReason'),'operator_forbidden');end if;
 end if;
 if e is null and old_id is null then raise sqlstate 'PT400' using message='occurrence_not_active';end if;
 if e->>'kind'='wo' then
  select definition#>'{occurrenceRules,wo}' into wo from private.regulation_versions where dispute_id=did and version=rv;
  -- Competitions configured in the flexible setup keep their W.O. rule there.
  if wo is null or wo='null'::jsonb then select document#>'{occurrenceRules,wo}' into wo from private.competition_setups where dispute_id=did;end if;
  if wo is null or wo='null'::jsonb then raise sqlstate 'PT400' using message='wo_rule_required';end if;
  winner:=(e->>'winnerRegistrationId')::uuid;
 elsif e->>'kind'='administrative' and e#>>'{decision,kind}'='award' then
  d:=e->'decision';winner:=(d->>'winnerRegistrationId')::uuid;
  if d->'score'<>'null'::jsonb and ((winner=g.home_registration_id) is distinct from ((d#>>'{score,homePoints}')::integer>(d#>>'{score,awayPoints}')::integer)) then raise sqlstate 'PT400' using message='invalid_administrative_score';end if;
 end if;
 if winner is not null and winner not in(g.home_registration_id,g.away_registration_id) then raise sqlstate 'PT400' using message='invalid_occurrence_winner';end if;
 if old_id is null then insert into private.game_occurrence_records(id,game_id,dispute_id) values(oid,gid,did);end if;
 next_version:=coalesce(old_version,0)+1;now_at:=clock_timestamp();
 insert into private.game_occurrence_versions(id,version,game_id,dispute_id,game_version,publication_version,regulation_version,home_registration_id,away_registration_id,effect,reason,context_fingerprint,saved_by,saved_at) values(oid,next_version,gid,did,g.version,pv,rv,g.home_registration_id,g.away_registration_id,e,msg,fp,actor,now_at);
 insert into private.game_occurrence_heads(id,version) values(oid,next_version) on conflict(id) do update set version=excluded.version;
 update public.championships set saved_at=now_at where id=root;
 result:=jsonb_build_object('commandId',cmd,'disputeId',did,'gameId',gid,'occurrenceId',oid,'version',next_version,'savedAt',now_at,'contextFingerprint',fp);
 insert into private.game_occurrence_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_occurrence';
end$function$
;

-- === private.save_game_sheet ===
CREATE OR REPLACE FUNCTION private.save_game_sheet(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;gid uuid;expected integer;gv integer;root uuid;g public.games%rowtype;old public.game_sheets%rowtype;receipt private.game_sheet_commands%rowtype;d jsonb;p jsonb;rid uuid;pid uuid;reg uuid;ended timestamptz;sex text;gender text;old_entries jsonb;s text;st jsonb;entry uuid;staff_role text;person jsonb;ss jsonb:='{}';one jsonb;ordinal integer:=0;result jsonb;snapshot jsonb;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(p_command,array['requestId','gameId','gameVersion','baseVersion','document','confirm','reason']) or octet_length(p_command::text)>524288 or p_command->'confirm'<>'false'::jsonb or jsonb_typeof(p_command->'reason') is distinct from 'string' or length(p_command->>'reason')>500 or jsonb_typeof(p_command->'baseVersion') is distinct from 'number' or (p_command->>'baseVersion')!~'^[0-9]+$' or jsonb_typeof(p_command->'gameVersion') is distinct from 'number' or (p_command->>'gameVersion')!~'^[0-9]+$' then raise sqlstate 'PT400' using message='invalid_sheet';end if;
 cmd:=(p_command->>'requestId')::uuid;gid:=(p_command->>'gameId')::uuid;expected:=(p_command->>'baseVersion')::integer;gv:=(p_command->>'gameVersion')::integer;d:=p_command->'document';
 if cmd is null or gid is null or expected not between 0 and 2147483646 or gv not between 1 and 2147483646 then raise sqlstate 'PT400' using message='invalid_sheet';end if;
 perform private.validate_sheet_document(d);
 perform pg_advisory_xact_lock(hashtextextended('sheet-command:'||cmd::text,0));
 select * into receipt from private.game_sheet_commands where request_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return receipt.result;
 end if;
 select se.championship_id into root from public.games ga join public.disputes di on di.id=ga.dispute_id join public.seasons se on se.id=di.season_id where ga.id=gid;
 if root is null then raise sqlstate 'PT400' using message='invalid_sheet_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 perform pg_advisory_xact_lock(hashtextextended('game:'||gid::text,0));
 select * into g from public.games where id=gid for update;
 select * into old from public.game_sheets where game_id=gid for update;
 if actor_role='game_operator' then op_access:=private.game_operator_access(gid,actor);if not coalesce((op_access->>'canEdit')::boolean,false) then raise sqlstate 'PT403' using message=coalesce('operator_'||(op_access->>'lockedReason'),'operator_forbidden');end if;end if;
 if g.version<>gv or (old.game_id is null and expected<>0) or (old.game_id is not null and old.version<>expected) then raise sqlstate 'PT409' using message='version_conflict';end if;
 perform private.confirmed_sheet_guard(gid,d,p_command->>'reason');
 select case when di.gender='feminino' then 'female' else 'male' end into gender from public.disputes di where di.id=g.dispute_id;
 select coalesce(jsonb_object_agg(e.roster_entry_id::text,to_jsonb(e)),'{}'::jsonb) into old_entries from public.game_sheet_entries e where e.game_id=gid;
 -- Resolve all membership and commission identities from the authorized game context.
 for p in select value from jsonb_array_elements(d->'participants') loop
  rid:=(p->>'rosterEntryId')::uuid;reg:=case when p->>'side'='home' then g.home_registration_id else g.away_registration_id end;
  select r.person_id,r.ended_at,a.sex into pid,ended,sex from public.roster_entries r join private.athletes a on a.person_id=r.person_id where r.id=rid and r.registration_id=reg and r.dispute_id=g.dispute_id;
  if pid is null or sex<>gender or (ended is not null and not(old_entries ? rid::text)) then raise sqlstate 'PT400' using message='invalid_sheet_context';end if;
 end loop;
 foreach s in array array['home','away'] loop
  st:=d->'staff'->s;reg:=case when s='home' then g.home_registration_id else g.away_registration_id end;
  one:=jsonb_build_object('captain',null,'coach',null,'assistant',null);
  for staff_role,entry in select * from (values('coach',(st->>'coachStaffEntryId')::uuid),('assistant',(st->>'assistantStaffEntryId')::uuid)) x(role,entry) loop
   if entry is null then continue;end if;
   select jsonb_build_object('id',p2.id,'name',p2.name,'nickname',p2.nickname) into person from public.staff_entries se join public.persons p2 on p2.id=se.person_id join public.coaches co on co.person_id=se.person_id where se.id=entry and se.registration_id=reg and se.dispute_id=g.dispute_id and (d->>'formatVersion'='2' or se.role=case when staff_role='coach' then 'head' else 'assistant' end) and (se.ended_at is null or old.document->'staff'->s->>(case when staff_role='coach' then 'coachStaffEntryId' else 'assistantStaffEntryId' end)=entry::text);
   if person is null then raise sqlstate 'PT400' using message='invalid_sheet_staff';end if;
   if old.document->'staff'->s->>(case when staff_role='coach' then 'coachStaffEntryId' else 'assistantStaffEntryId' end)=entry::text then person:=old.staff_snapshot->s->staff_role;end if;
   one:=jsonb_set(one,array[staff_role],person);
  end loop;
  if st->>'captainRosterEntryId' is not null then
   rid:=(st->>'captainRosterEntryId')::uuid;
   select coalesce(old_entries->rid::text->'person_snapshot',jsonb_build_object('id',p2.id,'name',p2.name,'nickname',p2.nickname)) into person from public.roster_entries r join public.persons p2 on p2.id=r.person_id where r.id=rid;
   one:=jsonb_set(one,'{captain}',person);
  end if;
  if d->>'formatVersion'='2' and one->'coach'->>'id' is not null and one->'coach'->>'id'=one->'assistant'->>'id' then raise sqlstate 'PT400' using message='duplicate_sheet_staff_person';end if;
  ss:=jsonb_set(ss,array[s],one);
 end loop;
 if old.game_id is null then insert into public.game_sheets(game_id,document,staff_snapshot) values(gid,d,ss);
 else update public.game_sheets set document=d,staff_snapshot=ss,version=old.version+1,saved_at=clock_timestamp() where game_id=gid;end if;
 delete from public.game_sheet_entries where game_id=gid;
 for p in select value from jsonb_array_elements(d->'participants') loop
  ordinal:=ordinal+1;rid:=(p->>'rosterEntryId')::uuid;reg:=case when p->>'side'='home' then g.home_registration_id else g.away_registration_id end;
  select r.person_id,coalesce(old_entries->rid::text->'person_snapshot',jsonb_build_object('id',p2.id,'name',p2.name,'nickname',p2.nickname)) into pid,snapshot from public.roster_entries r join public.persons p2 on p2.id=r.person_id where r.id=rid;
  insert into public.game_sheet_entries(game_id,roster_entry_id,registration_id,person_id,side,jersey,ordinal,person_snapshot) values(gid,rid,reg,pid,p->>'side',p->>'jersey',ordinal,snapshot);
 end loop;
 update public.championships set saved_at=clock_timestamp() where id=root;
 result:=jsonb_build_object('requestId',cmd,'version',coalesce(old.version,0)+1,'confirmed',coalesce(old.confirmed,false));
 insert into private.game_sheet_commands(request_id,actor_id,payload,result) values(cmd,actor,p_command,result);return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_sheet';
end
$function$
;

-- === private.save_game_visibility ===
CREATE OR REPLACE FUNCTION private.save_game_visibility(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;gid uuid;g public.games%rowtype;
 h private.game_visibility_heads%rowtype;old private.game_visibility_commands%rowtype;
 pv integer;new_version integer;now_at timestamptz;result jsonb;target text;reason text;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(c,array['commandId','gameId','expectedVersion','expectedGameVersion','expectedPublicationVersion','visibility','reason'])
 or not private.regulation_uuid(c->'commandId') or not private.regulation_uuid(c->'gameId')
 or not private.regulation_integer(c->'expectedVersion',0,2147483646)
 or not private.regulation_integer(c->'expectedGameVersion',1,2147483647)
 or not private.regulation_integer(c->'expectedPublicationVersion',0,2147483647)
 or c->>'visibility' not in ('draft','published')
 or jsonb_typeof(c->'reason') is distinct from 'string'
 or length(btrim(c->>'reason')) not between 3 and 2000
 then raise sqlstate 'PT400' using message='invalid_visibility_command';end if;
 cmd:=(c->>'commandId')::uuid;gid:=(c->>'gameId')::uuid;
 target:=c->>'visibility';reason:=btrim(c->>'reason');
 perform pg_advisory_xact_lock(hashtextextended('game-visibility-command:'||cmd::text,0));
 select * into old from private.game_visibility_commands where command_id=cmd;
 if found then
  if old.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if old.payload<>c then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return old.result;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('game-visibility:'||gid::text,0));
 -- Take the championship lock before locking the fixture row, as result writers do.
 perform private.lock_dispute_root((select dispute_id from public.games where id=gid));
 select * into g from public.games where id=gid for update;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 if actor_role='game_operator' then
  if target<>'published' then raise sqlstate 'PT403' using message='operator_forbidden';end if;
  op_access:=private.game_operator_access(gid,actor);
  if not coalesce((op_access->>'canEdit')::boolean,false) or not exists(select 1 from private.game_occurrence_records r join private.game_occurrence_heads oh on oh.id=r.id join private.game_occurrence_versions v on v.id=oh.id and v.version=oh.version where r.game_id=gid and v.effect->>'kind'='wo') then
   raise sqlstate 'PT403' using message=coalesce('operator_'||(op_access->>'lockedReason'),'operator_forbidden');
  end if;
 end if;
 select * into h from private.game_visibility_heads where game_id=gid for update;
 select coalesce(p.version,0) into pv from public.published_games p where p.game_id=gid;
 if coalesce(h.version,0)<>(c->>'expectedVersion')::integer or
    g.version<>(c->>'expectedGameVersion')::integer or
    coalesce(pv,0)<>(c->>'expectedPublicationVersion')::integer
 then raise sqlstate 'PT409' using message='version_conflict';end if;
 if coalesce(h.visibility,'published')=target then
  raise sqlstate 'PT409' using message='visibility_unchanged';end if;
 new_version:=coalesce(h.version,0)+1;now_at:=clock_timestamp();
 insert into private.game_visibility_heads(game_id,version,visibility,reason,actor_id,saved_at)
 values(gid,new_version,target,reason,actor,now_at)
 on conflict(game_id) do update set version=excluded.version,visibility=excluded.visibility,
  reason=excluded.reason,actor_id=excluded.actor_id,saved_at=excluded.saved_at;
 insert into private.game_visibility_versions(game_id,version,visibility,reason,actor_id,saved_at)
 values(gid,new_version,target,reason,actor,now_at);
 result:=jsonb_build_object('commandId',cmd,'gameId',gid,'version',new_version,
  'visibility',target,'savedAt',now_at);
 insert into private.game_visibility_commands(command_id,actor_id,payload,result) values(cmd,actor,c,result);
 return result;
end$function$
;

-- === private.save_person ===
CREATE OR REPLACE FUNCTION private.save_person(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;cmd uuid;pid uuid;did uuid;expected integer;previous integer;person jsonb;athlete jsonb;
 receipt private.person_commands%rowtype; title text;key text;field text;existing_sex text;gender_sex text;coach boolean;result jsonb;root uuid;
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
 select version into previous from public.persons where id=pid for update;
 if actor_role='game_operator' and found then raise sqlstate 'PT403' using message='operator_forbidden'; end if;
 if (found and previous<>expected) or (not found and expected<>0) then raise sqlstate 'PT409' using message='version_conflict'; end if;
 if previous is null and not (p_command->>'confirmHomonym')::boolean and exists(select 1 from public.persons where name_key=key and id<>pid)
 then raise sqlstate 'PT409' using message='identity_confirmation_required'; end if;
 select sex into existing_sex from private.athletes where person_id=pid;
 if (existing_sex is not null and athlete='null'::jsonb) or (not coach and exists(select 1 from public.coaches where person_id=pid))
 then raise sqlstate 'PT400' using message='role_removal_not_supported'; end if;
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
  birth_year=case when excluded.birth_date is not null then null else private.athletes.birth_year end;
 end if;
 if coach then insert into public.coaches(person_id) values(pid) on conflict do nothing;end if;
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
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation or datetime_field_overflow or invalid_datetime_format then
 raise sqlstate 'PT400' using message='invalid_person';
end
$function$
;

-- === private.save_roster_entry ===
CREATE OR REPLACE FUNCTION private.save_roster_entry(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;cmd uuid;eid uuid;rid uuid;pid uuid;did uuid;root uuid;expected integer;old public.roster_entries%rowtype;
 receipt private.roster_commands%rowtype;e jsonb;active boolean;result jsonb;athlete_sex text;gender_sex text;next_version integer;warning jsonb;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(p_command,array['commandId','expectedVersion','entry']) or octet_length(p_command::text)>4096 then raise sqlstate 'PT400' using message='invalid_roster';end if;
 e:=p_command->'entry';
 if not private.context_keys(e,array['id','registrationId','personId','jersey','active']) or jsonb_typeof(e->'jersey') not in ('string','null')
 or jsonb_typeof(e->'active') is distinct from 'boolean' or jsonb_typeof(p_command->'expectedVersion') is distinct from 'number'
 or (p_command->>'expectedVersion') !~ '^[0-9]+$' then raise sqlstate 'PT400' using message='invalid_roster';end if;
 cmd:=(p_command->>'commandId')::uuid;eid:=(e->>'id')::uuid;rid:=(e->>'registrationId')::uuid;pid:=(e->>'personId')::uuid;
 expected:=(p_command->>'expectedVersion')::integer;active:=(e->>'active')::boolean;
 if cmd is null or eid is null or rid is null or pid is null or expected not between 0 and 2147483646 then raise sqlstate 'PT400' using message='invalid_roster';end if;
 if actor_role='game_operator' and (expected<>0 or not active) then raise sqlstate 'PT403' using message='operator_forbidden';end if;
 perform pg_advisory_xact_lock(hashtextextended('roster-command:'||cmd::text,0));
 select * into receipt from private.roster_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 select r.dispute_id,s.championship_id,case when d.gender='feminino' then 'female' else 'male' end into did,root,gender_sex
 from public.registrations r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id where r.id=rid;
 select sex into athlete_sex from private.athletes where person_id=pid for share;
 if root is null or athlete_sex is null or athlete_sex<>gender_sex then raise sqlstate 'PT400' using message='invalid_roster_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 perform pg_advisory_xact_lock(hashtextextended('roster:'||eid::text,0));
 select * into old from public.roster_entries where id=eid for update;
 if actor_role='game_operator' and found then raise sqlstate 'PT403' using message='operator_forbidden';end if;
 if (found and old.version<>expected) or (not found and expected<>0) then raise sqlstate 'PT409' using message='version_conflict';end if;
 if old.id is not null and (old.registration_id<>rid or old.person_id<>pid or old.dispute_id<>did or old.ended_at is not null)
 then raise sqlstate 'PT400' using message='immutable_membership';end if;
 if old.id is null then
  if not active then raise sqlstate 'PT400' using message='new_membership_must_be_active';end if;
  warning:=private.roster_age_warning(rid,pid);
  insert into public.roster_entries(id,registration_id,dispute_id,person_id,jersey) values(eid,rid,did,pid,e->>'jersey');next_version:=1;
 else
  next_version:=old.version+1;
  update public.roster_entries set jersey=e->>'jersey',ended_at=case when active then null else clock_timestamp() end,
  version=next_version,saved_at=clock_timestamp() where id=eid;
 end if;
 update public.championships set saved_at=clock_timestamp() where id=root;
 result:=jsonb_build_object('id',eid,'version',next_version);
 if warning is not null then result:=result||jsonb_build_object('ageWarning',warning);end if;
 insert into private.roster_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then
 raise sqlstate 'PT400' using message='invalid_roster';
end
$function$
;

-- Fixes from the admin-to-site verification: transfers, W.O., print, team names, phase.

-- The flexible setup may state whether transfers are allowed.
CREATE OR REPLACE FUNCTION private.valid_competition_setup(d jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare x jsonb;r jsonb;k text;v jsonb;begin
 if d ? 'transfers' and (d->'transfers' not in('null'::jsonb,'"allowed"'::jsonb,'"forbidden"'::jsonb)) then return false;end if;
 if not private.context_keys(d-'transfers',array['schemaVersion','mode','groupCount','turns','directPerGroup','extras','comparison','knockoutSize','seriesFormat','roundFormats','groupNames','memberships','assignments','manualOrder','manualEntrants','rules','occurrenceRules','tieDecisions','tieNotes','customDefinition']) or octet_length(d::text)>1048576 or d->>'schemaVersion' is distinct from 'competition-setup-v1' or coalesce(d->>'mode','') not in('standard','custom') then return false;end if;
 if not private.regulation_integer(d->'groupCount',0,32) or not private.regulation_integer(d->'turns',1,2) or not private.regulation_integer(d->'directPerGroup',0,1000) or not private.regulation_integer(d->'knockoutSize',0,64) or (d->>'knockoutSize')::int not in(0,2,4,8,16,32,64) then return false;end if;
 if coalesce(d->>'seriesFormat','') not in('single','two_leg','best_of_3','best_of_5','best_of_7') or jsonb_typeof(d->'roundFormats') is distinct from 'object' or jsonb_typeof(d->'memberships') is distinct from 'object' or jsonb_typeof(d->'manualEntrants') is distinct from 'object' then return false;end if;
 for k,v in select * from jsonb_each(d->'roundFormats') loop if k not in('2','4','8','16','32','64') or jsonb_typeof(v) is distinct from 'string' or v#>>'{}' not in('single','two_leg','best_of_3','best_of_5','best_of_7') then return false;end if;end loop;
 if (select count(*) from jsonb_each(d->'memberships'))>1000 or (select count(*) from jsonb_each(d->'manualEntrants'))>256 then return false;end if;
 for k,v in select * from jsonb_each(d->'memberships') loop if not private.regulation_uuid(to_jsonb(k)) or (v<>'null'::jsonb and not private.regulation_integer(v,0,31)) then return false;end if;end loop;
 for k,v in select * from jsonb_each(d->'manualEntrants') loop if not private.regulation_uuid(to_jsonb(k)) or not private.context_keys(v,array['home','away']) then return false;end if;for x in select value from jsonb_each(v) loop if x<>'null'::jsonb and not private.regulation_uuid(x) then return false;end if;end loop;end loop;
 if jsonb_typeof(d->'extras') is distinct from 'array' or jsonb_array_length(d->'extras')>32 or jsonb_typeof(d->'groupNames') is distinct from 'array' or jsonb_array_length(d->'groupNames')>32 or jsonb_typeof(d->'assignments') is distinct from 'array' or jsonb_array_length(d->'assignments')>10000 or jsonb_typeof(d->'manualOrder') is distinct from 'array' or jsonb_array_length(d->'manualOrder')>1000 then return false;end if;
 if exists(select 1 from jsonb_array_elements(d->'manualOrder') r where r.value<>'null'::jsonb and not private.regulation_uuid(r.value)) or (select count(distinct value) from jsonb_array_elements(d->'manualOrder') where value<>'null'::jsonb)<>(select count(*) from jsonb_array_elements(d->'manualOrder') where value<>'null'::jsonb) then return false;end if;
 for x in select value from jsonb_array_elements(d->'extras') loop if not private.context_keys(x,array['position','count']) or not private.regulation_integer(x->'position',1,1000) or not private.regulation_integer(x->'count',1,1000) then return false;end if;end loop;
 for x in select value from jsonb_array_elements(d->'groupNames') loop if jsonb_typeof(x) is distinct from 'string' or length(btrim(x#>>'{}')) not between 1 and 100 then return false;end if;end loop;
 if jsonb_typeof(d->'comparison') is distinct from 'array' or jsonb_array_length(d->'comparison') not between 1 and 8 or (select count(distinct value) from jsonb_array_elements(d->'comparison'))<>jsonb_array_length(d->'comparison') then return false;end if;
 for x in select value from jsonb_array_elements(d->'comparison') loop if jsonb_typeof(x) is distinct from 'string' or x#>>'{}' not in('league_points_per_game','difference_per_game','points_for_per_game','wins_per_game','league_points','difference','points_for','wins') then return false;end if;end loop;
 for x in select value from jsonb_array_elements(d->'assignments') loop
  if not private.regulation_uuid(x->'gameId') then return false;end if;
  if x->>'kind'='unassigned' then if not private.context_keys(x,array['gameId','kind']) then return false;end if;
  elsif x->>'kind'='group' then if not private.context_keys(x,array['gameId','kind','groupId']) or not private.regulation_uuid(x->'groupId') then return false;end if;
  elsif x->>'kind'='series' then if not private.context_keys(x,array['gameId','kind','seriesId','slot']) or not private.regulation_uuid(x->'seriesId') or not private.regulation_integer(x->'slot',1,7) then return false;end if;
  else return false;end if;
 end loop;
 if (select count(distinct value->>'gameId') from jsonb_array_elements(d->'assignments'))<>jsonb_array_length(d->'assignments') then return false;end if;
 -- Reuse the bounded rendering validator for sporting rule fields; no completeness gate.
 r:=jsonb_build_object('registrationIds','[]'::jsonb,'occurrenceRules',d->'occurrenceRules','groupPhases',jsonb_build_array(jsonb_build_object('phaseId','00000000-0000-4000-8000-000000000001','name','Rules','rules',d->'rules','groups','[]'::jsonb)),'knockoutPhases','[]'::jsonb,'series','[]'::jsonb);
 if not private.valid_regulation_definition(r) then return false;end if;
 if not private.regulation_integer(d#>'{rules,points,win}',-1000000,1000000) or not private.regulation_integer(d#>'{rules,points,loss}',-1000000,1000000) then return false;end if;
 if d->'customDefinition'<>'null'::jsonb and not private.valid_regulation_definition(d->'customDefinition') then return false;end if;
 if jsonb_typeof(d->'tieDecisions') is distinct from 'array' or jsonb_array_length(d->'tieDecisions')>1000 or jsonb_typeof(d->'tieNotes') is distinct from 'array' or jsonb_array_length(d->'tieNotes')>1000 then return false;end if;
 for x in select value from jsonb_array_elements(d->'tieDecisions') loop
  if not private.context_keys(x,array['id','phaseId','groupId','order','basis']) or not private.regulation_uuid(x->'id') or not private.regulation_uuid(x->'phaseId') or not private.regulation_uuid(x->'groupId') or not private.regulation_ids(x->'order',1000) or jsonb_array_length(x->'order')<2 or jsonb_typeof(x->'basis') is distinct from 'string' or length(x->>'basis') not between 1 and 1048576 then return false;end if;
  if not exists(select 1 from jsonb_array_elements(d->'tieNotes') n where n.value->>'id'=x->>'id' and jsonb_typeof(n.value->'comment')='string' and length(btrim(n.value->>'comment')) between 1 and 2000) then return false;end if;
 end loop;
 for x in select value from jsonb_array_elements(d->'tieNotes') loop if not private.context_keys(x-array['actorId','decidedAt'],array['id','comment']) or not private.regulation_uuid(x->'id') or jsonb_typeof(x->'comment') is distinct from 'string' or length(btrim(x->>'comment')) not between 1 and 2000 or not exists(select 1 from jsonb_array_elements(d->'tieDecisions') n where n.value->>'id'=x->>'id') then return false;end if;end loop;
 return true;
exception when others then return false;end$function$;

-- The public projection never exposes the transfer permission.
CREATE OR REPLACE FUNCTION private.get_live_competition_source(did uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb;legacy jsonb;legacy_saved timestamptz;legacy_reg integer;ctx jsonb;rids uuid[];gids uuid[];saved timestamptz;rev integer;regs jsonb;games jsonb;context_public jsonb;begin
 select document,saved_at,version into d,saved,rev from private.competition_setups where dispute_id=did;
 select v.snapshot->'definition',(v.snapshot->>'publishedAt')::timestamptz,(v.snapshot->>'regulationVersion')::int into legacy,legacy_saved,legacy_reg from private.public_standings_heads h join private.public_standings_versions v on v.dispute_id=h.dispute_id and v.version=h.version where h.dispute_id=did;
 if d is null and legacy is null and not exists(select 1 from public.published_games where dispute_id=did) then return null;end if;
 if d is not null then d:=d-array['tieNotes','transfers'];if d->'customDefinition'<>'null'::jsonb then d:=jsonb_set(d,'{customDefinition}',(d->'customDefinition')-array['tieNotes','customReason','transfers']);end if;end if;
 legacy:=legacy-array['tieNotes','customReason','transfers'];
 if d->>'mode'='custom' then legacy:=d->'customDefinition';end if;
 if d is not null then select coalesce(array_agg(id),'{}') into rids from public.registrations where dispute_id=did;
 else select coalesce(array_agg(distinct rid),'{}') into rids from(
  select value::uuid rid from jsonb_array_elements_text(coalesce(legacy->'registrationIds','[]'))
  union select g.home_registration_id from public.games g join public.published_games p on p.game_id=g.id where g.dispute_id=did and private.game_is_public(g.id)
  union select g.away_registration_id from public.games g join public.published_games p on p.game_id=g.id where g.dispute_id=did and private.game_is_public(g.id)
 ) q;end if;
 select coalesce(array_agg(g.id),'{}') into gids from public.games g where g.dispute_id=did and private.game_is_public(g.id) and g.home_registration_id=any(rids) and g.away_registration_id=any(rids) and (d is not null or exists(select 1 from public.published_games p where p.game_id=g.id) or exists(select 1 from private.public_standings_heads h join private.public_standings_versions v on v.dispute_id=h.dispute_id and v.version=h.version cross join lateral jsonb_array_elements(v.snapshot->'games') game where h.dispute_id=did and game.value->>'id'=g.id::text));
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'team',jsonb_build_object('id',t.id,'name',t.name,'abbreviation',t.abbreviation)) order by r.id),'[]') into regs from public.registrations r join public.teams t on t.id=r.team_id where r.id=any(rids) and r.dispute_id=did;
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'disputeId',did,'version',g.version,'homeRegistrationId',g.home_registration_id,'awayRegistrationId',g.away_registration_id,'date',g.scheduled_date,'time',to_char(g.scheduled_time,'HH24:MI'),'venue',g.venue,'number',g.game_number,'stageKind',g.stage_kind,'round',g.round_number,'knockoutStage',g.knockout_stage,'timeZone','America/Sao_Paulo') order by g.id),'[]') into games from public.games g where g.id=any(gids);
 select jsonb_build_object('championshipId',c.id,'name',c.name,'seasonId',s.id,'year',s.year,'gender',di.gender,'category',di.category,'division',di.division) into context_public from public.disputes di join public.seasons s on s.id=di.season_id join public.championships c on c.id=s.championship_id where di.id=did;
 if context_public is null then return null;end if;
 ctx:=private.regulation_context(did);
 return jsonb_build_object('disputeId',did,'configuration',d,'legacyDefinition',legacy,'publicationVersion',least(2147483647,greatest(1,coalesce(rev,0)+(select coalesce(sum(version::bigint),0) from public.published_games where game_id=any(gids)))),'regulationVersion',greatest(1,coalesce(rev,legacy_reg,0)),'publishedAt',greatest(saved,legacy_saved,(select max(published_at) from public.published_games where dispute_id=did)),'context',context_public,'registrations',regs,'games',games,
 'publishedGames',coalesce((select jsonb_agg(x.value order by x.value->>'gameId') from jsonb_array_elements(ctx->'publishedGames') x where (x.value->>'gameId')::uuid=any(gids)),'[]'),
 'occurrences',coalesce((select jsonb_agg(x.value-'reason') from jsonb_array_elements(ctx->'occurrences') x where (x.value->>'gameId')::uuid=any(gids)),'[]'),
 'withdrawals',coalesce((select jsonb_agg(jsonb_set(x.value-'reason','{previousGameIds}',coalesce((select jsonb_agg(a.value) from jsonb_array_elements(x.value->'previousGameIds') a where (a.value#>>'{}')::uuid=any(gids)),'[]'))) from jsonb_array_elements(ctx->'withdrawals') x where (x.value->>'registrationId')::uuid=any(rids)),'[]'));
end$function$;

-- Transfer permission comes from the current competition setup.
CREATE OR REPLACE FUNCTION private.transfer_context(did uuid, pid uuid, destination uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare ctx jsonb;members jsonb;registrations jsonb;rule_version integer;permission jsonb;
begin
 if did is null or pid is null or destination is null then raise sqlstate 'PT400' using message='invalid_transfer_context';end if;
 if (select count(*)>2000 from public.roster_entries r where r.dispute_id=did and (r.person_id=pid or (r.registration_id=destination and r.ended_at is null))) then
  raise sqlstate 'PT413' using message='transfer_context_too_large';
 end if;
 if (select count(*)>1000 from public.registrations r where r.dispute_id=did and (r.id=destination or exists(select 1 from public.roster_entries m where m.person_id=pid and m.dispute_id=did and m.registration_id=r.id))) then
  raise sqlstate 'PT413' using message='transfer_context_too_large';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'disputeId',r.dispute_id,'personId',r.person_id,'registrationId',r.registration_id,'jersey',r.jersey,'version',r.version,'startedAt',r.started_at,'endedAt',r.ended_at) order by r.id),'[]'::jsonb)
 into members from public.roster_entries r where r.dispute_id=did and (r.person_id=pid or (r.registration_id=destination and r.ended_at is null));
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'disputeId',r.dispute_id,'teamId',r.team_id,'name',r.name,'version',r.version) order by r.id),'[]'::jsonb)
 into registrations from public.registrations r where r.dispute_id=did and (r.id=destination or exists(select 1 from public.roster_entries m where m.person_id=pid and m.dispute_id=did and m.registration_id=r.id));
 select h.version,v.definition->'transfers' into rule_version,permission from private.regulation_heads h join private.regulation_versions v on v.dispute_id=h.dispute_id and v.version=h.version where h.dispute_id=did;
 -- The current setup wins; an older regulation only answers what the setup leaves open.
 permission:=coalesce((select nullif(case when s.document->>'mode'='custom' then s.document#>'{customDefinition,transfers}' else s.document->'transfers' end,'null'::jsonb)
  from private.competition_setups s where s.dispute_id=did),permission);
 ctx:=jsonb_build_object('disputeId',did,'personId',pid,'regulation',jsonb_build_object('version',coalesce(rule_version,0),'transfers',coalesce(permission,'null'::jsonb)),'registrations',registrations,'memberships',members);
 return ctx||jsonb_build_object('contextFingerprint',encode(sha256(convert_to(ctx::text,'UTF8')),'hex'),'effectiveAt',clock_timestamp());
end$function$;

-- Setups without an older regulation have no regulation version to reference.
alter table private.roster_transfers alter column regulation_version drop not null;

-- Reopen an ended membership in the same team without the transfer permission.
CREATE OR REPLACE FUNCTION private.transfer_roster_entry(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();cmd uuid;source_id uuid;destination uuid;new_id uuid;did uuid;pid uuid;root uuid;target_did uuid;
 old public.roster_entries%rowtype;active public.roster_entries%rowtype;receipt private.roster_transfers%rowtype;
 athlete_sex text;gender_sex text;ctx jsonb;at_time timestamptz;msg text;shirt text;next_source integer;result jsonb;kind text;warning jsonb;
begin
 perform 1 from public.admin_access a where a.user_id=actor and a.enabled for share;
 if not found then raise sqlstate 'PT403' using message='forbidden';end if;
 if not private.valid_roster_transfer_command(p_command) or p_command->'acknowledgeImpact' is distinct from 'true'::jsonb
 then raise sqlstate 'PT400' using message='invalid_transfer';end if;
 msg:=private.transfer_reason(p_command->'reason');if msg is null then raise sqlstate 'PT400' using message='transfer_reason_required';end if;
 cmd:=(p_command->>'commandId')::uuid;source_id:=(p_command->>'sourceEntryId')::uuid;destination:=(p_command->>'destinationRegistrationId')::uuid;
 new_id:=(p_command->>'newEntryId')::uuid;did:=(p_command->>'disputeId')::uuid;shirt:=p_command->>'jersey';
 if source_id=new_id then raise sqlstate 'PT400' using message='invalid_transfer';end if;
 perform pg_advisory_xact_lock(hashtextextended('roster-transfer-command:'||cmd::text,0));
 select * into receipt from private.roster_transfers where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 select r.person_id,s.championship_id into pid,root from public.roster_entries r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id where r.id=source_id and r.dispute_id=did;
 if root is null then raise sqlstate 'PT400' using message='invalid_transfer_context';end if;
 select sex into athlete_sex from private.athletes where person_id=pid for share;
 if athlete_sex is null then raise sqlstate 'PT400' using message='invalid_transfer_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 select * into old from public.roster_entries where id=source_id for update;
 select dispute_id into target_did from public.registrations where id=destination;
 select case when gender='feminino' then 'female' else 'male' end into gender_sex from public.disputes where id=did;
 if target_did is distinct from did or athlete_sex is distinct from gender_sex then raise sqlstate 'PT400' using message='invalid_transfer_context';end if;
 ctx:=private.transfer_context(did,pid,destination);
 if old.version<>(p_command->>'expectedSourceVersion')::integer or (ctx#>>'{regulation,version}')::integer<>(p_command->>'expectedRegulationVersion')::integer
 or not exists(select 1 from public.registrations r where r.id=destination and r.version=(p_command->>'expectedDestinationVersion')::integer)
 or ctx->>'contextFingerprint'<>p_command->>'expectedContextFingerprint' then raise sqlstate 'PT409' using message='transfer_context_conflict';end if;
 -- Going back to the team whose membership was ended is a correction, not a transfer.
 if ctx#>>'{regulation,transfers}' is distinct from 'allowed' and not(old.ended_at is not null and old.registration_id=destination) then raise sqlstate 'PT400' using message='transfer_not_allowed';end if;
 if jsonb_array_length(ctx->'memberships')>=2000 then raise sqlstate 'PT413' using message='transfer_context_too_large';end if;
 select * into active from public.roster_entries r where r.person_id=pid and r.dispute_id=did and r.ended_at is null for update;
 if (active.id is not null and active.id<>source_id) or (old.ended_at is not null and exists(select 1 from public.roster_entries r where r.person_id=pid and r.dispute_id=did and r.ended_at>old.ended_at)) then raise sqlstate 'PT409' using message='transfer_source_changed';end if;
 if active.registration_id=destination then raise sqlstate 'PT400' using message='same_registration';end if;
 if exists(select 1 from public.roster_entries where id=new_id) then raise sqlstate 'PT400' using message='transfer_id_used';end if;
 if shirt is not null and exists(select 1 from public.roster_entries where registration_id=destination and ended_at is null and jersey=shirt) then raise sqlstate 'PT400' using message='transfer_jersey_conflict';end if;
 at_time:=(ctx->>'effectiveAt')::timestamptz;
 if exists(select 1 from public.roster_entries r where r.person_id=pid and r.dispute_id=did and (r.started_at>at_time or r.ended_at>at_time)) then raise sqlstate 'PT400' using message='invalid_transfer_time';end if;
 kind:=case when exists(select 1 from public.roster_entries r where r.person_id=pid and r.dispute_id=did and r.registration_id=destination) then 'return' else 'transfer' end;
 next_source:=old.version+case when old.ended_at is null then 1 else 0 end;
 result:=jsonb_build_object('commandId',cmd,'disputeId',did,'personId',pid,'sourceEntryId',source_id,'sourceVersion',next_source,'newEntryId',new_id,'newEntryVersion',1,'destinationRegistrationId',destination,'effectiveAt',at_time,'kind',kind);
 warning:=private.roster_age_warning(destination,pid);
 if warning is not null then result:=result||jsonb_build_object('ageWarning',warning);end if;
 insert into private.roster_transfers(command_id,actor_id,source_entry_id,new_entry_id,person_id,dispute_id,destination_registration_id,regulation_version,effective_at,jersey,source_snapshot,payload,result)
 values(cmd,actor,source_id,new_id,pid,did,destination,nullif((ctx#>>'{regulation,version}')::integer,0),at_time,shirt,to_jsonb(old),p_command,result);
 if old.ended_at is null then update public.roster_entries set ended_at=at_time,saved_at=at_time,version=next_source where id=source_id;end if;
 insert into public.roster_entries(id,person_id,dispute_id,registration_id,jersey,started_at,saved_at) values(new_id,pid,did,destination,shirt,at_time,at_time);
 update public.championships set saved_at=at_time where id=root;
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_transfer';
end$function$;

-- The W.O. rule comes from the current setup, as in the standings. An older regulation
-- only answers for championships without a setup.
CREATE OR REPLACE FUNCTION private.dispute_pending_games(did uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'number',g.game_number,
    'home',home.name,'away',away.name) order by g.game_number nulls last,g.id),'[]')
  from public.games g
  join public.registrations home on home.id=g.home_registration_id
  join public.registrations away on away.id=g.away_registration_id
  left join public.published_games p on p.game_id=g.id
  left join private.game_occurrence_records r on r.game_id=g.id
  left join private.game_occurrence_heads h on h.id=r.id
  left join private.game_occurrence_versions v on v.id=h.id and v.version=h.version
  left join private.regulation_heads regulation on regulation.dispute_id=g.dispute_id
  left join private.regulation_versions rules
    on rules.dispute_id=regulation.dispute_id and rules.version=regulation.version
  left join private.competition_setups setup on setup.dispute_id=g.dispute_id
where g.dispute_id=did and case
    when v.effect is null then p.game_id is null
    when v.game_version<>g.version or v.publication_version is distinct from p.version then true
    when v.effect->>'kind'='wo'
      then nullif(case when setup.dispute_id is null then rules.definition
        when setup.document->>'mode'='custom' then setup.document->'customDefinition'
        else setup.document end#>'{occurrenceRules,wo}','null'::jsonb) is null
    else v.effect->>'kind' in ('interrupted','postponed')
  end
$function$;

-- Editing a game keeps its W.O. and updates the published statistics phase.
CREATE OR REPLACE FUNCTION private.save_game(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;gid uuid;did uuid;hid uuid;aid uuid;root uuid;expected integer;r jsonb;receipt private.game_commands%rowtype;old public.games%rowtype;next_version integer;decision private.game_occurrence_versions%rowtype;day date;hour time;started timestamp;ended timestamp;place text;num text;kind text;round_no integer;stage text;result jsonb;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(p_command,array['commandId','expectedVersion','game']) or octet_length(p_command::text)>8192 or jsonb_typeof(p_command->'expectedVersion') is distinct from 'number' or (p_command->>'expectedVersion')!~'^[0-9]+$' then raise sqlstate 'PT400' using message='invalid_game';end if;
 r:=p_command->'game';
 if not private.context_keys(r-array['startAt','endAt','stageKind','round','knockoutStage'],array['id','disputeId','homeRegistrationId','awayRegistrationId','date','time','venue','number']) or
 (r ? 'startAt' and jsonb_typeof(r->'startAt') not in('string','null')) or (r ? 'endAt' and jsonb_typeof(r->'endAt') not in('string','null')) or
 jsonb_typeof(r->'date') not in('string','null') or jsonb_typeof(r->'time') not in('string','null') or jsonb_typeof(r->'venue') not in('string','null') or jsonb_typeof(r->'number') not in('string','null') then raise sqlstate 'PT400' using message='invalid_game';end if;
 if (r ? 'stageKind' and (jsonb_typeof(r->'stageKind') is distinct from 'string' or r->>'stageKind' not in ('round_robin','knockout'))) or
 (r ? 'round' and r->'round'<>'null'::jsonb and (jsonb_typeof(r->'round') is distinct from 'number' or (r->>'round')!~'^[0-9]+$')) or
 (r ? 'knockoutStage' and jsonb_typeof(r->'knockoutStage') not in ('string','null')) then raise sqlstate 'PT400' using message='invalid_game';end if;
 cmd:=(p_command->>'commandId')::uuid;gid:=(r->>'id')::uuid;did:=(r->>'disputeId')::uuid;hid:=(r->>'homeRegistrationId')::uuid;aid:=(r->>'awayRegistrationId')::uuid;expected:=(p_command->>'expectedVersion')::integer;
 if cmd is null or gid is null or did is null or hid is null or aid is null or hid=aid or expected not between 0 and 2147483646 then raise sqlstate 'PT400' using message='invalid_game';end if;
 if r->>'date' is not null then
 if (r->>'date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise sqlstate 'PT400' using message='invalid_game';end if;day:=(r->>'date')::date;
 end if;
 if r->>'time' is not null then
 if day is null or (r->>'time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise sqlstate 'PT400' using message='invalid_game';end if;hour:=(r->>'time')::time;
 end if;
 if r ? 'startAt' and r->>'startAt' is not null then
  if (r->>'startAt')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$'
    then raise sqlstate 'PT400' using message='invalid_game';end if;
  started:=(r->>'startAt')::timestamp;
 end if;
 if r ? 'endAt' and r->>'endAt' is not null then
  if (r->>'endAt')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$'
    then raise sqlstate 'PT400' using message='invalid_game';end if;
  ended:=(r->>'endAt')::timestamp;
 end if;
 place:=nullif(regexp_replace(btrim(r->>'venue'),'[[:space:]]+',' ','g'),'');num:=nullif(regexp_replace(btrim(r->>'number'),'[[:space:]]+',' ','g'),'');
 if length(place)>160 or length(num)>40 or coalesce(r->>'venue','')~'[[:cntrl:]]' or coalesce(r->>'number','')~'[[:cntrl:]]' then raise sqlstate 'PT400' using message='invalid_game';end if;
 perform pg_advisory_xact_lock(hashtextextended('game-command:'||cmd::text,0));
 select * into receipt from private.game_commands where command_id=cmd;
 if found then
 if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
 if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return receipt.result;
 end if;
 select s.championship_id into root from public.disputes d join public.seasons s on s.id=d.season_id where d.id=did;
 if root is null then raise sqlstate 'PT400' using message='invalid_game';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 perform pg_advisory_xact_lock(hashtextextended('game:'||gid::text,0));
 select * into old from public.games where id=gid for update;
 if (found and old.version<>expected) or (not found and expected<>0) then raise sqlstate 'PT409' using message='version_conflict';end if;
 if old.id is not null and old.dispute_id<>did then raise sqlstate 'PT400' using message='immutable_parent';end if;
 if not exists(select 1 from public.registrations where id=hid and dispute_id=did) or not exists(select 1 from public.registrations where id=aid and dispute_id=did) then raise sqlstate 'PT400' using message='invalid_game';end if;
 if not (r ? 'startAt') and old.id is not null then started:=old.started_at;end if;
 if not (r ? 'endAt') and old.id is not null then ended:=old.ended_at;end if;
 if ended is not null and (started is null or ended<=started or ended>started+interval '24 hours')
   then raise sqlstate 'PT400' using message='invalid_game_time';end if;
 -- Finished games accept private officiating and actual start/end corrections.
 -- Keep published context and agenda fixed; never reopen the game or its snapshots.
 if old.id is not null and old.state<>'scheduled' and
  row(hid,aid,day,hour,place,num) is distinct from
  row(old.home_registration_id,old.away_registration_id,old.scheduled_date,old.scheduled_time,old.venue,old.game_number)
  then raise sqlstate 'PT409' using message='game_locked';end if;
 kind:=case when r ? 'stageKind' then r->>'stageKind' else coalesce(old.stage_kind,'round_robin') end;
 round_no:=case when r ? 'round' then (r->>'round')::integer else old.round_number end;
 stage:=case when r ? 'knockoutStage' then nullif(regexp_replace(btrim(r->>'knockoutStage'),'[[:space:]]+',' ','g'),'') else old.knockout_stage end;
 if old.id is not null and actor_role='game_operator' then
  op_access:=private.game_operator_access(gid,actor);
  if not coalesce((op_access->>'canEdit')::boolean,false) then raise sqlstate 'PT403' using message=coalesce('operator_'||(op_access->>'lockedReason'),'operator_forbidden');end if;
  if not coalesce((op_access->>'canEditMatchup')::boolean,false) then
   if not ((hid=old.home_registration_id and aid=old.away_registration_id) or (hid=old.away_registration_id and aid=old.home_registration_id)) or kind is distinct from old.stage_kind or round_no is distinct from old.round_number or stage is distinct from old.knockout_stage then
    raise sqlstate 'PT403' using message='operator_matchup_locked';
   end if;
  end if;
 end if;
 if (round_no is not null and round_no<1) or length(stage)>100 or coalesce(r->>'knockoutStage','')~'[[:cntrl:]]' or (stage is not null and kind<>'knockout') then raise sqlstate 'PT400' using message='invalid_game';end if;
 next_version:=coalesce(old.version,0)+1;
 if old.id is null then insert into public.games(id,dispute_id,home_registration_id,away_registration_id,scheduled_date,scheduled_time,started_at,ended_at,venue,game_number,stage_kind,round_number,knockout_stage) values(gid,did,hid,aid,day,hour,started,ended,place,num,kind,round_no,stage);insert into private.entity_creators(kind,entity_id,actor_id,created_at) values('game',gid,actor,clock_timestamp()) on conflict do nothing;
 else update public.games set home_registration_id=hid,away_registration_id=aid,scheduled_date=day,scheduled_time=hour,started_at=started,ended_at=ended,venue=place,game_number=num,stage_kind=kind,round_number=round_no,knockout_stage=stage,version=next_version,saved_at=clock_timestamp() where id=gid;
  -- A decision depends on the opponents, not on the agenda or the officials.
  -- Carry the current one to the new game version, keeping its author and reason.
  select v.* into decision from private.game_occurrence_records o join private.game_occurrence_heads h on h.id=o.id
   join private.game_occurrence_versions v on v.id=h.id and v.version=h.version
   where o.game_id=gid and v.game_version=old.version
   and v.publication_version is not distinct from (select p.version from public.published_games p where p.game_id=gid)
   and ((v.effect->>'kind'='wo' and least(hid,aid)=least(old.home_registration_id,old.away_registration_id) and greatest(hid,aid)=greatest(old.home_registration_id,old.away_registration_id))
    or (v.effect->>'kind'='administrative' and hid=old.home_registration_id and aid=old.away_registration_id));
  if found then
   insert into private.game_occurrence_versions(id,version,game_id,dispute_id,game_version,publication_version,regulation_version,home_registration_id,away_registration_id,effect,reason,context_fingerprint,saved_by,saved_at)
   values(decision.id,decision.version+1,gid,did,next_version,decision.publication_version,decision.regulation_version,hid,aid,decision.effect,decision.reason,encode(sha256(convert_to(private.regulation_context(did)::text,'UTF8')),'hex'),decision.saved_by,clock_timestamp());
   update private.game_occurrence_heads set version=decision.version+1 where id=decision.id;
  end if;
  -- The statistics phase filter follows the published game right away.
  if kind is distinct from old.stage_kind and exists(select 1 from public.published_statistics_games where game_id=gid and dispute_id=did and phase is distinct from kind) then
   perform private.refresh_confirmed_statistics(did,gid);
   perform private.refresh_player_game(gid);
  end if;
 end if;
 update public.championships set saved_at=clock_timestamp() where id=root;
 result:=jsonb_build_object('id',gid,'version',next_version);
 insert into private.game_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_game';
end
$function$;

-- Rebuild the printable sheet from the published document.
CREATE OR REPLACE FUNCTION private.published_sheet_snapshot(gid uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('gameId',gid,'gameVersion',g.version,'version',v.source_version,'savedAt',v.published_at,'confirmed',true,'document',v.document,
  'staff',(select jsonb_object_agg(side,jsonb_build_object(
    'captain',v.snapshot#>array['staff',side,'captain'],
    'coach',case when v.document#>>array['staff',side,'coachStaffEntryId'] is null then 'null'::jsonb else v.snapshot#>array['staff',side,'coach'] end,
    'assistant',v.snapshot#>array['staff',side,'assistant'])) from unnest(array['home','away']) side),
  'participants',(select coalesce(jsonb_agg(jsonb_build_object('rosterEntryId',e.roster_entry_id,'registrationId',e.registration_id,'side',e.side,'person',f.value->'person') order by d.ordinality),'[]'::jsonb)
   from jsonb_array_elements(v.document->'participants') with ordinality d(value,ordinality)
   join private.game_publication_entries e on e.game_id=gid and e.version=v.version and e.roster_entry_id=(d.value->>'rosterEntryId')::uuid
   join jsonb_array_elements(v.snapshot#>'{facts,players}') f(value) on (f.value#>>'{person,id}')::uuid=e.person_id))
 from public.published_games p join private.game_publication_versions v on v.game_id=p.game_id and v.version=p.version
 join public.games g on g.id=p.game_id
 where p.game_id=gid and v.source_kind='sheet'
$function$;

-- Saving a correction draft keeps the published sheet printable.
CREATE OR REPLACE FUNCTION private.get_public_game_sheet_print(gid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare published integer; current_version integer; kind text;
begin
 if public.get_public_game_detail(gid) is null then return null; end if;
 select case when v.source_kind='sheet' then v.source_version else (
   select s.source_version from private.game_publication_secondary_sources s
   where s.game_id=v.game_id and s.version=v.version and s.source_kind='sheet') end,v.source_kind
 into published,kind
 from public.published_games p
 join private.game_publication_versions v on v.game_id=p.game_id and v.version=p.version
 where p.game_id=gid;
 select version into current_version from public.game_sheets where game_id=gid;
 if published is null or current_version is null then return null; end if;
 -- An unpublished correction never appears: the last published sheet stays available.
 if current_version<>published then
  if kind<>'sheet' then return null; end if;
  return private.game_sheet_print_payload(gid)||jsonb_build_object('sheet',private.published_sheet_snapshot(gid));
 end if;
 return private.game_sheet_print_payload(gid);
end$function$;

-- Current names of a published game's teams; the game result itself stays as published.
CREATE OR REPLACE FUNCTION private.current_registration(original jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select original||jsonb_build_object('name',r.name,'team',(original->'team')||jsonb_build_object('name',t.name,'abbreviation',t.abbreviation))
  from public.registrations r join public.teams t on t.id=r.team_id
  where r.id=(original->>'registrationId')::uuid and t.id=(original#>>'{team,id}')::uuid and private.dispute_is_visible(r.dispute_id)),original)
$function$;
CREATE OR REPLACE FUNCTION private.current_game_teams(game jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select game||jsonb_build_object('home',private.current_registration(game->'home'),'away',private.current_registration(game->'away'))
$function$;
-- Readers that run as anon cannot reach the private schema by name. Only names of
-- registrations in visible championships are returned.
CREATE OR REPLACE FUNCTION public.current_public_registration(original jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select private.current_registration(original)$function$;
CREATE OR REPLACE FUNCTION public.current_public_game_teams(game jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$select private.current_game_teams(game)$function$;
revoke all on function private.published_sheet_snapshot(uuid),private.current_registration(jsonb),private.current_game_teams(jsonb),public.current_public_registration(jsonb),public.current_public_game_teams(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.current_public_registration(jsonb),public.current_public_game_teams(jsonb) to anon,authenticated;

-- Game list with current team names.
CREATE OR REPLACE FUNCTION public.list_public_catalog_games(p_dispute_id uuid, p_after uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
BEGIN ATOMIC
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.game_id, 'disputeId', p.dispute_id, 'context', private.dispute_current_context(p.dispute_id, (p.snapshot -> 'context'::text)), 'game', public.current_public_game_teams((p.snapshot -> 'game'::text)), 'home', (p.snapshot #> '{facts,teams,home,points}'::text[]), 'away', (p.snapshot #> '{facts,teams,away,points}'::text[])) ORDER BY p.game_id), '[]'::jsonb) AS "coalesce"
    FROM ( SELECT published_games.game_id,
             published_games.dispute_id,
             published_games.version,
             published_games.snapshot,
             published_games.published_at
            FROM published_games
           WHERE (((list_public_catalog_games.p_dispute_id IS NULL) OR (published_games.dispute_id = list_public_catalog_games.p_dispute_id)) AND ((list_public_catalog_games.p_after IS NULL) OR (published_games.game_id > list_public_catalog_games.p_after)))
           ORDER BY published_games.game_id
          LIMIT 100) p;
END;

-- Statistics with current team names.
CREATE OR REPLACE FUNCTION public.get_public_statistics_page(p_dispute_id uuid, p_version integer, p_after uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare h public.published_statistics%rowtype;r record;items jsonb[]:='{}';item jsonb;total integer:=0;bytes integer:=0;last_id uuid;more boolean:=false;body jsonb;begin
 if p_dispute_id is null or p_version is null or p_version<1 then raise sqlstate 'PT400' using message='invalid_statistics_page';end if;
 select * into h from public.published_statistics where dispute_id=p_dispute_id;
 if not found then raise sqlstate 'PT404' using message='statistics_context_not_found';end if;
 if h.version<>p_version then raise sqlstate 'PT409' using message='statistics_source_changed';end if;
 for r in select m.game_id,m.phase,jsonb_set(jsonb_set(p.snapshot,'{context,name}',public.get_public_dispute_context(m.dispute_id)->'name'),'{game}',public.current_public_game_teams(p.snapshot->'game')) snapshot from public.published_statistics_games m
  join public.published_games p on p.game_id=m.game_id and p.dispute_id=m.dispute_id and p.version=m.publication_version
  where m.dispute_id=p_dispute_id and (p_after is null or m.game_id>p_after) order by m.game_id limit 101
 loop
  item:=jsonb_build_object('phase',r.phase,'snapshot',r.snapshot);
  if total=100 or bytes+octet_length(item::text)>3145728 then more:=true;exit;end if;
  items:=array_append(items,item);total:=total+1;bytes:=bytes+octet_length(item::text)+2;last_id:=r.game_id;
 end loop;
 if more and total=0 then raise sqlstate 'PT413' using message='statistics_page_too_large';end if;
 body:=jsonb_build_object('kind','confirmed-statistics-page-v1','disputeId',p_dispute_id,'version',h.version,'after',p_after,'next',case when more then last_id else null end,'games',to_jsonb(items));
 if octet_length(body::text)>4194304 then raise sqlstate 'PT413' using message='statistics_page_too_large';end if;
 return body;
end$function$;

-- Same names in the whole-dispute statistics source.
CREATE OR REPLACE FUNCTION public.get_public_statistics_source(p_dispute_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare h public.published_statistics%rowtype;body jsonb;games jsonb;bytes bigint;n integer;begin
 select * into h from public.published_statistics where dispute_id=p_dispute_id;
 if not found then return null;end if;
 body:=(h.snapshot-'gameCount')||jsonb_build_object('kind','confirmed-statistics-v1','games','[]'::jsonb);
 select count(*),coalesce(sum(octet_length(jsonb_build_object('phase',m.phase,'snapshot',jsonb_set(jsonb_set(p.snapshot,'{context,name}',public.get_public_dispute_context(m.dispute_id)->'name'),'{game}',public.current_public_game_teams(p.snapshot->'game')))::text)),0) into n,bytes
 from public.published_statistics_games m join public.published_games p on p.game_id=m.game_id and p.dispute_id=m.dispute_id and p.version=m.publication_version where m.dispute_id=p_dispute_id;
 if bytes+2*greatest(n-1,0)+octet_length(body::text)>4194304 then raise sqlstate 'PT413' using message='statistics_source_too_large';end if;
 select coalesce(jsonb_agg(jsonb_build_object('phase',m.phase,'snapshot',jsonb_set(jsonb_set(p.snapshot,'{context,name}',public.get_public_dispute_context(m.dispute_id)->'name'),'{game}',public.current_public_game_teams(p.snapshot->'game'))) order by m.game_id),'[]'::jsonb) into games
 from public.published_statistics_games m join public.published_games p on p.game_id=m.game_id and p.dispute_id=m.dispute_id and p.version=m.publication_version where m.dispute_id=p_dispute_id;
 return jsonb_set(body,'{games}',games);
end$function$;

-- Player career with current team names.
CREATE OR REPLACE FUNCTION public.get_player_career_source(p_person_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare profile jsonb;parts jsonb;honors jsonb;placements jsonb;body jsonb;begin
 if p_person_id is null then raise sqlstate 'PT400' using message='invalid_player_identity';end if;
 profile:=public.get_public_player_profile(p_person_id);
 select coalesce(jsonb_agg(x.snapshot order by x.game_id),'[]'::jsonb) into parts
 from (select jsonb_set(jsonb_set(jsonb_set(snapshot,'{fact,context,name}',public.get_public_dispute_context(dispute_id)->'name',false),'{game}',public.current_public_game_teams(snapshot->'game')),'{fact,registration}',public.current_public_registration(snapshot#>'{fact,registration}')) snapshot,game_id from public.published_player_games where person_id=p_person_id order by game_id limit 10001) x;
 if jsonb_array_length(parts)>10000 then raise sqlstate 'PT413' using message='player_career_source_too_large';end if;
 select coalesce(jsonb_agg(x.value order by x.dispute_id,x.honor_id),'[]'::jsonb) into honors from (
  select a.dispute_id,h->>'id' honor_id,jsonb_build_object('disputeId',a.dispute_id,'version',a.version,'confirmedAt',a.snapshot->'confirmedAt','context',jsonb_set(a.snapshot->'context','{name}',public.get_public_dispute_context(a.dispute_id)->'name'),
   'honor',jsonb_build_object('id',h->'id','title',h->'title'),
   'recipient',jsonb_build_object('personId',r->'personId','name',r->'name','nickname',r->'nickname','publicBirthYear',r->'publicBirthYear')) value
  from public.published_achievements a cross join lateral jsonb_array_elements(a.snapshot->'honors') h cross join lateral jsonb_array_elements(h->'athletes') r
  where a.snapshot @> jsonb_build_object('honors',jsonb_build_array(jsonb_build_object('athletes',jsonb_build_array(jsonb_build_object('personId',p_person_id)))))
   and r->>'personId'=p_person_id::text
  limit 10001
 ) x;
 if jsonb_array_length(honors)>10000 then raise sqlstate 'PT413' using message='player_career_source_too_large';end if;
 select coalesce(jsonb_agg(x.value order by x.dispute_id,x.registration_id),'[]'::jsonb) into placements from (
  select a.dispute_id,r->>'registrationId' registration_id,
   jsonb_build_object('disputeId',a.dispute_id,'version',a.version,'confirmedAt',a.snapshot->'confirmedAt','context',jsonb_set(a.snapshot->'context','{name}',public.get_public_dispute_context(a.dispute_id)->'name'),'position',p->'position','registration',r) value
  from public.published_achievements a cross join lateral jsonb_array_elements(a.snapshot->'placements') p cross join lateral jsonb_array_elements(p->'registrations') r
  where exists(select 1 from public.published_player_games g where g.person_id=p_person_id and g.dispute_id=a.dispute_id and g.snapshot#>>'{fact,registration,registrationId}'=r->>'registrationId' and g.snapshot#>>'{fact,registration,team,id}'=r->>'teamId')
  limit 10001
 ) x;
 if jsonb_array_length(placements)>10000 then raise sqlstate 'PT413' using message='player_career_source_too_large';end if;
 if profile is null and jsonb_array_length(parts)=0 and jsonb_array_length(honors)=0 then return null;end if;
 body:=jsonb_build_object('kind','confirmed-player-career-v1','personId',p_person_id,'profile',profile,'participations',parts,'honors',honors,'teamPlacements',placements);
 if octet_length(body::text)>4194304 then raise sqlstate 'PT413' using message='player_career_source_too_large';end if;
 return body;
end$function$;

-- Search teams by their current name and abbreviation; earlier published names still find them.
CREATE OR REPLACE FUNCTION private.public_search_entities()
 RETURNS TABLE(kind text, id uuid, name text, nickname text, abbreviation text, dispute_id uuid, aliases text[], scopes jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with
 public_contexts as materialized (
  select g.dispute_id,g.snapshot->'context' context,(g.snapshot->>'publishedAt')::timestamptz stamp from public.published_games g where private.game_is_public(g.game_id)
  union all
  select h.dispute_id,v.snapshot->'context',(v.snapshot->>'publishedAt')::timestamptz
   from private.public_standings_heads h join private.public_standings_versions v using(dispute_id,version) where private.dispute_is_visible(h.dispute_id)
  union all
  select a.dispute_id,a.snapshot->'context',a.confirmed_at from public.published_achievements a where private.dispute_is_visible(a.dispute_id) and not private.dispute_has_game_drafts(a.dispute_id)
  union all
  select a.dispute_id,private.dispute_current_context(a.dispute_id),'-infinity'::timestamptz
  from private.dispute_administration a where private.dispute_is_visible(a.dispute_id)
    and private.dispute_listed_explicitly(a.dispute_id)
 ),
 contexts as materialized (
  select distinct on(dispute_id) dispute_id,private.dispute_current_context(dispute_id,context) context,stamp from public_contexts order by dispute_id,stamp desc,context::text
 ),
 players as materialized (
  select p.person_id id,p.snapshot#>>'{fact,person,name}' name,p.snapshot#>>'{fact,person,nickname}' nickname,
   p.dispute_id,(p.snapshot#>>'{fact,publishedAt}')::timestamptz stamp,1 priority from public.published_player_games p where private.game_is_public(p.game_id)
  union all
  select p.person_id,p.snapshot#>>'{person,name}',p.snapshot#>>'{person,nickname}',null::uuid,
   (p.snapshot->>'confirmedAt')::timestamptz,0 from public.published_player_profiles p where private.preview_player_is_visible(p.person_id)
  union all
  select (r->>'personId')::uuid,r->>'name',r->>'nickname',a.dispute_id,a.confirmed_at,2
   from public.published_achievements a cross join lateral jsonb_array_elements(a.snapshot->'honors') h
   cross join lateral jsonb_array_elements(h->'athletes') r where private.dispute_is_visible(a.dispute_id) and not private.dispute_has_game_drafts(a.dispute_id)
 ),
 player_names as (
  select distinct on(id) id,name,nickname,dispute_id from players
   order by id,stamp desc nulls last,priority,name,nickname,dispute_id
 ),
 registrations as materialized (
  select g.dispute_id,(r->>'registrationId')::uuid registration_id,r->>'name' name,
   (r#>>'{team,id}')::uuid team_id,r#>>'{team,name}' team_name,r#>>'{team,abbreviation}' abbreviation,
   (g.snapshot->>'publishedAt')::timestamptz stamp,true has_results
   from public.published_games g cross join lateral jsonb_array_elements(jsonb_build_array(g.snapshot#>'{game,home}',g.snapshot#>'{game,away}')) r where private.game_is_public(g.game_id)
  union all
  select h.dispute_id,(r->>'id')::uuid,r->>'name',(r#>>'{team,id}')::uuid,r#>>'{team,name}',r#>>'{team,abbreviation}',
   (v.snapshot->>'publishedAt')::timestamptz,false
   from private.public_standings_heads h join private.public_standings_versions v using(dispute_id,version)
   cross join lateral jsonb_array_elements(v.snapshot->'registrations') r where private.dispute_is_visible(h.dispute_id)
  union all
  select a.dispute_id,(r->>'registrationId')::uuid,r->>'name',(r->>'teamId')::uuid,r->>'name',null::text,a.confirmed_at,false
   from public.published_achievements a cross join lateral jsonb_array_elements(a.snapshot->'placements') p
   cross join lateral jsonb_array_elements(p->'registrations') r where private.dispute_is_visible(a.dispute_id) and not private.dispute_has_game_drafts(a.dispute_id)
 ),
 team_names as (
  select t.id team_id,t.name team_name,t.abbreviation from public.teams t
   where exists(select from registrations r where r.team_id=t.id)
 ),
 team_scopes as (
  select distinct on(r.team_id,r.dispute_id,r.registration_id) r.team_id,r.dispute_id,r.registration_id,coalesce(current.name,r.name) name,c.context,
   bool_or(r.has_results) over(partition by r.team_id,r.dispute_id,r.registration_id) has_results
   from registrations r join contexts c using(dispute_id)
   left join public.registrations current on current.id=r.registration_id and current.dispute_id=r.dispute_id
   order by r.team_id,r.dispute_id,r.registration_id,r.stamp desc nulls last,r.name
 ),
 competition_names as (
  select distinct on(context->>'championshipId') (context->>'championshipId')::uuid id,context->>'name' name
   from contexts order by context->>'championshipId',stamp desc nulls last,context::text
 )
 select 'players',p.id,p.name,p.nickname,null::text,p.dispute_id,
  array(select distinct unnest(array[r.name,r.nickname]) from players r where r.id=p.id),'[]'::jsonb from player_names p
 union all
 select 'teams',t.team_id,t.team_name,null::text,t.abbreviation,null::uuid,
  array(select distinct unnest(array[r.name,r.team_name,r.abbreviation]) from registrations r where r.team_id=t.team_id) || array[t.team_name,t.abbreviation]
   || array(select distinct s.name from team_scopes s where s.team_id=t.team_id),
  (select jsonb_agg(jsonb_build_object('disputeId',s.dispute_id,'registrationId',s.registration_id,'name',s.name,'context',s.context,'hasResults',s.has_results)
   order by (s.context->>'year')::integer desc,s.context->>'name',s.context->>'gender',s.context->>'category',s.context->>'division',s.registration_id)
   from team_scopes s where s.team_id=t.team_id) from team_names t
 union all
 select 'competitions',c.id,c.name,null::text,null::text,null::uuid,
  array(select distinct unnest(array[r.context->>'name',concat_ws(' ',r.context->>'name',r.context->>'year',case r.context->>'gender' when 'masculino' then 'Masculino' else 'Feminino' end,r.context->>'category',r.context->>'division')]) from contexts r where r.context->>'championshipId'=c.id::text) || array(select distinct r.context->>'name' from public_contexts r where r.context->>'championshipId'=c.id::text),
  (select jsonb_agg(jsonb_build_object('disputeId',r.dispute_id,'context',r.context)
   order by (r.context->>'year')::integer desc,r.context->>'gender',r.context->>'category',r.context->>'division',r.dispute_id)
   from contexts r where r.context->>'championshipId'=c.id::text) from competition_names c
$function$;

-- Latest team of a player with its current name.
CREATE OR REPLACE FUNCTION public.search_public_entities_full(p_query text, p_type text DEFAULT 'all'::text, p_page integer DEFAULT 1, p_entity_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare needle text;page_size integer;body jsonb;begin
 if p_query is null or length(p_query)>120 or p_query~'[[:cntrl:]]' or p_type is null or p_type not in('all','players','teams','competitions') or p_page is null or p_page<1 or (p_entity_id is not null and p_type='all') then
  raise sqlstate 'PT400' using message='invalid_public_search';
 end if;
 needle:=private.public_search_key(p_query);
 if length(needle)<2 then raise sqlstate 'PT400' using message='invalid_public_search';end if;
 page_size:=20;
 with matches as materialized (
  select e.*,score.rank from private.public_search_entities() e
   cross join lateral (
    select min(case when key=needle then 0 when starts_with(key,needle) then 1 else 2 end) rank
    from unnest(e.aliases) alias cross join lateral (select private.public_search_key(alias) key) folded
    where strpos(key,needle)>0
   ) score
   where score.rank is not null and (p_type='all' or p_type=e.kind) and (p_entity_id is null or p_entity_id=e.id)
 ),
 totals as (
  select count(*) filter(where kind='players') players,count(*) filter(where kind='teams') teams,count(*) filter(where kind='competitions') competitions from matches
 ),
 bounds as (
  select greatest(1,ceil(greatest(players,teams,competitions)::numeric/page_size))::integer pages,* from totals
 ),
 numbered as (
  select m.*,row_number() over(partition by kind order by rank,private.public_search_key(name),id) n from matches m
 ),
 visible as (
  select m.* from numbered m cross join bounds b where m.n>(least(p_page,b.pages)::bigint-1)*page_size and m.n<=least(p_page,b.pages)::bigint*page_size
 )
 select jsonb_build_object('query',btrim(p_query),'type',p_type,'view','results','entityId',p_entity_id,'page',least(p_page,b.pages),'totalPages',b.pages,
  'counts',jsonb_build_object('players',b.players,'teams',b.teams,'competitions',b.competitions),
  'results',coalesce((select jsonb_agg(
    jsonb_build_object('kind',v.kind,'id',v.id,'name',v.name)||case v.kind
     when 'players' then jsonb_build_object('nickname',v.nickname,'disputeId',v.dispute_id,'latestTeam',(
       select private.current_registration(p.snapshot#>'{fact,registration}')->>'name' from public.published_player_games p
       where p.person_id=v.id and private.game_is_public(p.game_id)
       order by p.snapshot#>>'{game,date}' desc nulls last,
                p.snapshot#>>'{game,time}' desc nulls last,p.game_id desc
       limit 1))
     when 'teams' then jsonb_build_object('abbreviation',v.abbreviation,'participations',v.scopes)
     else jsonb_build_object('disputes',v.scopes,'directDisputeId',case when strpos(private.public_search_key(v.name),needle)=0 then
       (select case when count(*)=1 then min(s->>'disputeId') else null end from jsonb_array_elements(v.scopes) s
        where strpos(private.public_search_key(concat_ws(' ',s#>>'{context,name}',s#>>'{context,year}',case s#>>'{context,gender}' when 'masculino' then 'Masculino' else 'Feminino' end,s#>>'{context,category}',s#>>'{context,division}')),needle)>0)
       else null end) end order by v.kind,v.n) from visible v),'[]'::jsonb)) into body from bounds b;
 if octet_length(body::text)>1048576 then raise sqlstate 'PT413' using message='public_search_too_large';end if;
 return body;
end$function$;

-- Accept a suggestion source from the current competition setup.
CREATE OR REPLACE FUNCTION private.save_achievement_draft(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare own_source boolean;actor uuid:=auth.uid();cmd uuid;did uuid;root uuid;current_root uuid;old integer;nv integer;now_at timestamptz;
 receipt private.achievement_draft_commands%rowtype;ctx jsonb;d jsonb;s jsonb;result jsonb;pid uuid;rid uuid;anchor uuid;locked uuid[];current_people uuid[];
begin
 perform 1 from public.admin_access a where a.user_id=actor and a.enabled for share;
 if not found then raise sqlstate 'PT403' using message='forbidden';end if;
 if not coalesce(private.valid_achievement_draft_command(c),false) then raise sqlstate 'PT400' using message='invalid_achievement_draft';end if;
 cmd:=(c->>'commandId')::uuid;d:=c->'draft';did:=(d->>'disputeId')::uuid;s:=c->'source';
 perform pg_advisory_xact_lock(hashtextextended('achievement-draft-command:'||cmd::text,0));
 select * into receipt from private.achievement_draft_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>c then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 select se.championship_id into root from public.disputes di join public.seasons se on se.id=di.season_id where di.id=did;
 if root is null then raise sqlstate 'PT404' using message='achievement_context_not_found';end if;
 -- Bound before acquiring identity locks. All identity/athlete rows precede the root.
 if (select count(*)>10000 from(select distinct person_id from public.roster_entries where dispute_id=did limit 10001) q) then raise sqlstate 'PT413' using message='achievement_context_too_large';end if;
 locked:='{}';
 for pid in select p.id from public.persons p join private.athletes a on a.person_id=p.id where exists(select 1 from public.roster_entries r where r.person_id=p.id and r.dispute_id=did) order by p.id for share of p,a loop
  locked:=array_append(locked,pid);
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 current_root:=private.achievement_root(did);
 if current_root<>root then raise sqlstate 'PT409' using message='achievement_context_changed';end if;
 select coalesce(array_agg(distinct person_id order by person_id),'{}') into current_people from public.roster_entries where dispute_id=did;
 if current_people<>locked then raise sqlstate 'PT409' using message='context_conflict';end if;
 select version into old from private.achievement_draft_heads where dispute_id=did for update;
 if coalesce(old,0)<>(c->>'expectedVersion')::numeric::integer then raise sqlstate 'PT409' using message='version_conflict';end if;
 ctx:=private.get_achievement_context(did);
 if ctx->>'contextFingerprint'<>c->>'expectedContextFingerprint' then raise sqlstate 'PT409' using message='context_conflict';end if;
 -- Under the flexible setup the phases are derived by the admin, which confers the source.
 own_source:=jsonb_typeof(ctx#>'{regulation,definition}')='object' and not exists(select 1 from private.competition_setups where dispute_id=did);
 if own_source and s->>'kind'='group' and not exists(select 1 from jsonb_array_elements(ctx#>'{regulation,definition,groupPhases}') p cross join lateral jsonb_array_elements(p.value->'groups') g where (p.value->>'phaseId')::uuid=(s->>'phaseId')::uuid and (g.value->>'id')::uuid=(s->>'groupId')::uuid) then raise sqlstate 'PT400' using message='invalid_achievement_source';end if;
 if own_source and s->>'kind'='series' and (not exists(select 1 from jsonb_array_elements(ctx#>'{regulation,definition,series}') n where (n.value->>'id')::uuid=(s->>'finalSeriesId')::uuid) or (s->'bronzeSeriesId'<>'null'::jsonb and not exists(select 1 from jsonb_array_elements(ctx#>'{regulation,definition,series}') n where (n.value->>'id')::uuid=(s->>'bronzeSeriesId')::uuid))) then raise sqlstate 'PT400' using message='invalid_achievement_source';end if;
 for rid in select (r.value#>>'{}')::uuid from jsonb_array_elements(d->'placements') g cross join lateral jsonb_array_elements(g.value->'registrationIds') r loop
  if not exists(select 1 from public.registrations where id=rid and dispute_id=did) then raise sqlstate 'PT400' using message='invalid_achievement_registration';end if;
 end loop;
 for pid in select distinct (r.value#>>'{}')::uuid from jsonb_array_elements(d->'honors') h cross join lateral jsonb_array_elements(h.value->'personIds') r loop
  if not pid=any(locked) then raise sqlstate 'PT400' using message='invalid_achievement_recipient';end if;
 end loop;
 -- Normalize only the draft, retaining the original command for strict replay.
 d:=jsonb_build_object('disputeId',did,'placements',coalesce((select jsonb_agg(jsonb_build_object('position',g.value->'position','registrationIds',(select jsonb_agg((v.value#>>'{}')::uuid order by v.ordinality) from jsonb_array_elements(g.value->'registrationIds') with ordinality v(value,ordinality))) order by g.ordinality) from jsonb_array_elements(d->'placements') with ordinality g(value,ordinality)),'[]'::jsonb),
 'honors',coalesce((select jsonb_agg(jsonb_build_object('id',(h.value->>'id')::uuid,'title',private.achievement_title(h.value->'title'),'personIds',(select jsonb_agg((v.value#>>'{}')::uuid order by v.ordinality) from jsonb_array_elements(h.value->'personIds') with ordinality v(value,ordinality))) order by h.ordinality) from jsonb_array_elements(d->'honors') with ordinality h(value,ordinality)),'[]'::jsonb));
 nv:=coalesce(old,0)+1;now_at:=clock_timestamp();
 insert into private.achievement_draft_versions(dispute_id,version,draft,source,context_snapshot,context_fingerprint,regulation_version,saved_by,saved_at)
 values(did,nv,d,s,ctx,ctx->>'contextFingerprint',nullif((ctx#>>'{regulation,version}')::integer,0),actor,now_at);
 insert into private.achievement_draft_registrations(dispute_id,version,registration_id)
 select did,nv,(r.value#>>'{}')::uuid from jsonb_array_elements(d->'placements') g cross join lateral jsonb_array_elements(g.value->'registrationIds') r;
 for pid in select distinct (r.value#>>'{}')::uuid from jsonb_array_elements(d->'honors') h cross join lateral jsonb_array_elements(h.value->'personIds') r loop
  select id into anchor from public.roster_entries where person_id=pid and dispute_id=did order by started_at,id limit 1;
  insert into private.achievement_draft_people(dispute_id,version,person_id,roster_entry_id) values(did,nv,pid,anchor);
 end loop;
 insert into private.achievement_draft_heads(dispute_id,version) values(did,nv) on conflict(dispute_id) do update set version=excluded.version;
 update public.championships set saved_at=now_at where id=root;
 result:=jsonb_build_object('commandId',cmd,'disputeId',did,'version',nv,'savedAt',now_at,'contextFingerprint',ctx->'contextFingerprint');
 insert into private.achievement_draft_commands(command_id,actor_id,dispute_id,version,payload,result) values(cmd,actor,did,nv,c,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_achievement_draft';
end$function$;

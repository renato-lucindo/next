-- Scoped write RPCs for game_operator (part 1).

-- === private.confirm_player_profile ===
CREATE OR REPLACE FUNCTION private.confirm_player_profile(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;cmd uuid;pid uuid;pv integer;old_version integer;nv integer;at_time timestamptz;birth_date date;metadata jsonb;snapshot jsonb;result jsonb;root uuid;
 receipt private.player_profile_commands%rowtype;begin
 actor_role:=private.require_panel_actor_role(actor);
 if not coalesce(private.valid_player_profile_confirmation(c-'initialBatch'),false) then raise sqlstate 'PT400' using message='invalid_player_profile_confirmation';end if;
 if c ? 'initialBatch' and (c->'initialBatch' is distinct from 'true'::jsonb or (c->>'expectedPublicationVersion')::integer<>0)
 then raise sqlstate 'PT400' using message='invalid_player_profile_confirmation';end if;
 if actor_role='game_operator' and c ? 'initialBatch' then raise sqlstate 'PT403' using message='operator_forbidden';end if;
 cmd:=(c->>'commandId')::uuid;pid:=(c->>'personId')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('player-profile-command:'||cmd::text,0));
 select * into receipt from private.player_profile_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>c then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return receipt.result;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('person:'||pid::text,0));
 select p.version,a.birth_date into pv,birth_date from public.persons p join private.athletes a on a.person_id=p.id where p.id=pid for share of p,a;
 if not found then raise sqlstate 'PT404' using message='player_profile_not_found';end if;
 select version into old_version from public.published_player_profiles where person_id=pid for update;
 if actor_role='game_operator' and (old_version is not null or not exists(select 1 from private.entity_creators where kind='person' and entity_id=pid and actor_id=actor)) then raise sqlstate 'PT403' using message='operator_forbidden';end if;
 if pv<>(c->>'expectedPersonVersion')::numeric or coalesce(old_version,0)<>(c->>'expectedPublicationVersion')::numeric then raise sqlstate 'PT409' using message='version_conflict';end if;
 if pv>2147483646 or coalesce(old_version,0)>2147483646 then raise sqlstate 'PT409' using message='profile_version_limit';end if;
 metadata:=private.profile_person(pid);
 if c ? 'initialBatch' and (not private.has_public_player_evidence(pid) or not private.player_card_has_details(metadata))
 then raise sqlstate 'PT409' using message='profile_not_eligible';end if;
 metadata:=metadata||'{"dominantHand":null,"biography":null}'::jsonb;
 if not private.valid_profile_metadata(metadata) then raise sqlstate 'PT400' using message='invalid_profile_metadata';end if;
 nv:=coalesce(old_version,0)+1;at_time:=clock_timestamp();
 snapshot:=jsonb_build_object('kind','confirmed-player-profile-v1','personId',pid,'version',nv,'confirmedAt',at_time,'person',metadata);
 insert into private.player_profile_versions(person_id,version,person_version,confirmed_at,confirmed_by,reason,snapshot,birth_date) values(pid,nv,pv,at_time,actor,private.profile_confirmation_reason(c->'reason'),snapshot,birth_date);
 insert into public.published_player_profiles(person_id,version,snapshot) values(pid,nv,private.public_player_card(snapshot)) on conflict(person_id) do update set version=excluded.version,snapshot=excluded.snapshot;
 result:=jsonb_build_object('commandId',cmd,'personId',pid,'version',nv,'personVersion',pv,'confirmedAt',at_time);
 insert into private.player_profile_commands(command_id,actor_id,person_id,version,payload,result) values(cmd,actor,pid,nv,c,result);
 -- Identity before competition locks, in deterministic order, matching existing writers.
 for root in select distinct s.championship_id from public.roster_entries r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id where r.person_id=pid order by s.championship_id loop
  perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
  update public.championships set saved_at=at_time where id=root;
 end loop;
 return result;
end$function$
;

-- === private.finalize_sheet_game ===
CREATE OR REPLACE FUNCTION private.finalize_sheet_game(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.require_panel_actor_role(auth.uid());
 if jsonb_typeof(c->'reason') is distinct from 'string' or length(c->>'reason')>500 then raise sqlstate 'PT400' using message='invalid_publication';end if;
 if length(btrim(c->>'reason'))<10 then c:=jsonb_set(c,'{reason}',to_jsonb('Finalização/correção automática. Comentário: '||coalesce(nullif(btrim(c->>'reason'),''),'não informado')));end if;
 return private.publish_sheet_game(c);
end$function$
;

-- === private.guard_regulation_group_opponents ===
CREATE OR REPLACE FUNCTION private.guard_regulation_group_opponents()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$begin
 if current_setting('base_do_basquete.flexible_game_editor',true)='true' and new.dispute_id=old.dispute_id and private.has_panel_read_access() then return new;end if;
 if exists(select 1 from private.regulation_heads h join private.regulation_versions v on v.dispute_id=h.dispute_id and v.version=h.version
  cross join lateral jsonb_array_elements(v.definition->'groupPhases') p cross join lateral jsonb_array_elements(p.value->'groups') g
  where h.dispute_id=old.dispute_id and exists(select 1 from jsonb_array_elements_text(g.value->'gameIds') a(id) where a.id::uuid=old.id)
  and (new.dispute_id<>old.dispute_id or not exists(select 1 from jsonb_array_elements_text(g.value->'registrationIds') r(id) where r.id::uuid=new.home_registration_id) or not exists(select 1 from jsonb_array_elements_text(g.value->'registrationIds') r(id) where r.id::uuid=new.away_registration_id)))
 then raise sqlstate 'PT409' using message='regulation_group_opponents_locked';end if;return new;
end$function$
;

-- === private.publish_sheet_game ===
CREATE OR REPLACE FUNCTION private.publish_sheet_game(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.require_panel_actor_role(auth.uid());
 if not exists(select 1 from private.game_publication_commands where request_id=(p_command->>'requestId')::uuid) and
   (jsonb_typeof(p_command#>'{source,teamReview,home,disqualifications}') is distinct from 'number' or
    jsonb_typeof(p_command#>'{source,teamReview,away,disqualifications}') is distinct from 'number') then
  raise sqlstate 'PT400' using message='team_disqualifications_review_required';
 end if;
 return private.publish_sheet_game_before_collective_guard(p_command);
exception when invalid_text_representation or numeric_value_out_of_range then
 raise sqlstate 'PT400' using message='invalid_publication';
end$function$
;

-- === private.publish_sheet_game_before_collective_guard ===
CREATE OR REPLACE FUNCTION private.publish_sheet_game_before_collective_guard(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;gid uuid;gv integer;pv integer;sv integer;root uuid;src jsonb;d jsonb;reason text;fallback boolean;g public.games%rowtype;current_pub public.published_games%rowtype;receipt private.game_publication_commands%rowtype;sh public.game_sheets%rowtype;facts jsonb;players jsonb;payload jsonb;staff jsonb:='{}';s text;st jsonb;now_at timestamptz;result jsonb;
begin
 actor_role:=private.require_panel_actor_role(actor);
 if not private.context_keys(p_command,array['requestId','gameId','gameVersion','basePublicationVersion','source','reason','fallback']) or octet_length(p_command::text)>524288 then raise sqlstate 'PT400' using message='invalid_publication';end if;
 src:=p_command->'source';
 if not (private.context_keys(src,array['kind','baseSheetVersion','document']) or private.context_keys(src,array['kind','baseSheetVersion','document','teamReview'])) or src->>'kind' is distinct from 'sheet' or not private.pdf_number(p_command->'gameVersion') or not private.pdf_number(p_command->'basePublicationVersion') or not private.pdf_number(src->'baseSheetVersion') or jsonb_typeof(p_command->'reason') is distinct from 'string' or jsonb_typeof(p_command->'fallback') is distinct from 'boolean' then raise sqlstate 'PT400' using message='invalid_publication';end if;
 cmd:=(p_command->>'requestId')::uuid;gid:=(p_command->>'gameId')::uuid;gv:=(p_command->>'gameVersion')::integer;pv:=(p_command->>'basePublicationVersion')::integer;sv:=(src->>'baseSheetVersion')::integer;d:=src->'document';reason:=regexp_replace(p_command->>'reason','^[[:space:]]+|[[:space:]]+$','','g');fallback:=(p_command->>'fallback')::boolean;
 if cmd is null or gid is null or gv not between 1 and 2147483646 or pv not between 0 and 2147483646 or sv not between 0 and 2147483646 or length(reason)>500 then raise sqlstate 'PT400' using message='invalid_publication';end if;
 perform pg_advisory_xact_lock(hashtextextended('publication-command:'||cmd::text,0));
 select * into receipt from private.game_publication_commands where request_id=cmd;
 if found then if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;if receipt.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return receipt.result;end if;
 -- Same command/resource -> root -> game order as the sheet writer; no athlete/person row lock here.
 perform pg_advisory_xact_lock(hashtextextended('sheet-command:'||cmd::text,0));
 select se.championship_id into root from public.games ga join public.disputes di on di.id=ga.dispute_id join public.seasons se on se.id=di.season_id where ga.id=gid;
 if root is null then raise sqlstate 'PT400' using message='invalid_publication_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));perform pg_advisory_xact_lock(hashtextextended('game:'||gid::text,0));
 select * into g from public.games where id=gid for update;
 select * into current_pub from public.published_games where game_id=gid for update;
 select * into sh from public.game_sheets where game_id=gid for update;
 if actor_role='game_operator' then op_access:=private.game_operator_access(gid,actor);if not coalesce((op_access->>'canEdit')::boolean,false) then raise sqlstate 'PT403' using message=coalesce('operator_'||(op_access->>'lockedReason'),'operator_forbidden');end if;end if;
 if g.version<>gv or coalesce(current_pub.version,0)<>pv or coalesce(sh.version,0)<>sv then raise sqlstate 'PT409' using message='version_conflict';end if;
 if (pv>0 or fallback) and length(reason)<10 then raise sqlstate 'PT400' using message='review_reason_required';end if;
 if exists(select 1 from public.pdf_reviews r join public.pdf_sources so on so.id=r.source_id where r.game_id=gid and so.ready) and (not fallback or length(reason)<10) then raise sqlstate 'PT400' using message='fallback_decision_required';end if;
 facts:=private.enrich_sheet_team_statistics(d,private.final_sheet_facts_base(d),src->'teamReview');
 perform private.save_game_sheet(jsonb_build_object('requestId',cmd,'gameId',gid,'gameVersion',gv,'baseVersion',sv,'document',d,'confirm',false,'reason',reason));
 update public.game_sheets set confirmed=true where game_id=gid;
 select * into sh from public.game_sheets where game_id=gid;
 foreach s in array array['home','away'] loop
  st:=sh.staff_snapshot->s;
  staff:=jsonb_set(staff,array[s],jsonb_build_object('captain',private.publication_person(st->'captain'),'coach',private.publication_person(case when d->'staff'->s->>'coachStaffEntryId' is null then st->'captain' else st->'coach' end),'assistant',private.publication_person(st->'assistant'),'captainIsCoach',d->'staff'->s->>'coachStaffEntryId' is null));
 end loop;
 select jsonb_agg(jsonb_build_object('person',private.publication_person(en.person_snapshot),'registrationId',en.registration_id,'side',p->'side','jersey',p->'jersey','played',p->'played','starter',p->'starter','captain',p->'captain','two',p->'two','three',p->'three','free',p->'free','points',p->'points','fouls',p->'fouls','technical',p->'technical','unsportsmanlike',p->'unsportsmanlike','status',p->'status') order by n) into players from jsonb_array_elements(facts->'players') with ordinality x(p,n) join public.game_sheet_entries en on en.game_id=gid and en.roster_entry_id=(p->>'rosterEntryId')::uuid;
 facts:=jsonb_set(facts,'{players}',players);now_at:=clock_timestamp();
 select jsonb_build_object('id',gid,'disputeId',g.dispute_id,'version',pv+1,'publishedAt',now_at,'gameVersion',gv+1,
 'context',jsonb_build_object('championshipId',c.id,'name',c.name,'seasonId',se.id,'year',se.year,'gender',di.gender,'category',di.category,'division',di.division),
 'game',jsonb_build_object('date',g.scheduled_date,'time',case when g.scheduled_time is null then null else to_char(g.scheduled_time,'HH24:MI') end,'timeZone','America/Sao_Paulo','venue',g.venue,'number',g.game_number,
 'home',jsonb_build_object('registrationId',rh.id,'name',rh.name,'team',jsonb_build_object('id',th.id,'name',th.name,'abbreviation',th.abbreviation)),
 'away',jsonb_build_object('registrationId',ra.id,'name',ra.name,'team',jsonb_build_object('id',ta.id,'name',ta.name,'abbreviation',ta.abbreviation))),
 'source',jsonb_build_object('kind','sheet','version',sh.version,'rulesVersion','FIBA_2024'),'staff',staff,'facts',facts) into payload
 from public.disputes di join public.seasons se on se.id=di.season_id join public.championships c on c.id=se.championship_id join public.registrations rh on rh.id=g.home_registration_id join public.teams th on th.id=rh.team_id join public.registrations ra on ra.id=g.away_registration_id join public.teams ta on ta.id=ra.team_id where di.id=g.dispute_id;
 if payload is null or jsonb_array_length(players)<>jsonb_array_length(d->'participants') then raise sqlstate 'PT400' using message='invalid_publication_context';end if;
 insert into private.game_publication_versions(game_id,version,source_kind,source_id,source_version,snapshot,document,reason,published_by,published_at) values(gid,pv+1,'sheet',gid,sh.version,payload,d,reason,actor,now_at);
 insert into private.game_publication_entries(game_id,version,person_id,roster_entry_id,registration_id,side,jersey) select gid,pv+1,person_id,roster_entry_id,registration_id,side,jersey from public.game_sheet_entries where game_id=gid;
 insert into public.published_games(game_id,dispute_id,version,snapshot,published_at) values(gid,g.dispute_id,pv+1,payload,now_at) on conflict(game_id) do update set version=excluded.version,snapshot=excluded.snapshot,published_at=excluded.published_at;
 update public.games set state='finished',version=gv+1,saved_at=now_at where id=gid;
 update public.championships set saved_at=now_at where id=root;
 result:=jsonb_build_object('requestId',cmd,'gameId',gid,'version',pv+1,'sourceVersion',sh.version,'gameVersion',gv+1,'publishedAt',now_at);
 insert into private.game_publication_commands(request_id,actor_id,payload,result) values(cmd,actor,p_command,result);return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_publication';
end$function$;

-- === private.save_flexible_game_editor ===
CREATE OR REPLACE FUNCTION private.save_flexible_game_editor(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare previous_setting text:=coalesce(current_setting('base_do_basquete.flexible_game_editor',true),'');r jsonb;begin
 perform private.require_panel_actor_role(auth.uid());
 perform set_config('base_do_basquete.flexible_game_editor','true',true);
 r:=private.save_game_editor(c);
 perform set_config('base_do_basquete.flexible_game_editor',previous_setting,true);return r;
exception when others then perform set_config('base_do_basquete.flexible_game_editor',previous_setting,true);raise;
end$function$
;

-- === private.save_flexible_game_sheet ===
CREATE OR REPLACE FUNCTION private.save_flexible_game_sheet(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.require_panel_actor_role(auth.uid());
 if jsonb_typeof(c->'reason') is distinct from 'string' or length(c->>'reason')>500 then raise sqlstate 'PT400' using message='invalid_sheet';end if;
 if length(btrim(c->>'reason'))<10 then c:=jsonb_set(c,'{reason}',to_jsonb('Rascunho de correção; comentário opcional: '||coalesce(nullif(btrim(c->>'reason'),''),'não informado')));end if;
 return private.save_game_sheet(c);
end$function$
;

-- === private.save_game ===
CREATE OR REPLACE FUNCTION private.save_game(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();actor_role text;op_access jsonb;cmd uuid;gid uuid;did uuid;hid uuid;aid uuid;root uuid;expected integer;r jsonb;receipt private.game_commands%rowtype;old public.games%rowtype;next_version integer;day date;hour time;started timestamp;ended timestamp;place text;num text;kind text;round_no integer;stage text;result jsonb;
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
 else update public.games set home_registration_id=hid,away_registration_id=aid,scheduled_date=day,scheduled_time=hour,started_at=started,ended_at=ended,venue=place,game_number=num,stage_kind=kind,round_number=round_no,knockout_stage=stage,version=next_version,saved_at=clock_timestamp() where id=gid;end if;
 update public.championships set saved_at=clock_timestamp() where id=root;
 result:=jsonb_build_object('id',gid,'version',next_version);
 insert into private.game_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_game';
end
$function$
;

-- === private.save_game_editor ===
CREATE OR REPLACE FUNCTION private.save_game_editor(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();cmd uuid;gid uuid;fn text;item jsonb;oid uuid;label text;key text;result jsonb;receipt private.game_officiating_commands%rowtype;
 sent text[];
begin
 perform private.require_panel_actor_role(actor);
 if not private.context_keys(c,array['commandId','expectedVersion','game','officiating']) or octet_length(c::text)>8192 or not private.regulation_uuid(c->'commandId') or not private.valid_game_officiating(c->'officiating') then raise sqlstate 'PT400' using message='invalid_officiating';end if;
 cmd:=(c->>'commandId')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('game-command:'||cmd::text,0));
 select * into receipt from private.game_officiating_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>c then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 if exists(select 1 from private.game_commands where command_id=cmd) then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
 -- Preserve the authoritative writer's command -> competition -> game lock order and all guards.
 result:=private.save_game(c-'officiating');gid:=(result->>'id')::uuid;
 -- Order all identities before names; cross-game UUID collisions cannot invert row insertion order.
 for oid in select (v->>'id')::uuid from jsonb_each(c->'officiating') e(k,v) where v<>'null'::jsonb order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended('official-identity:'||oid::text,0));
 end loop;
 -- Names are not identities. Ordered locks only serialize explicit homonym confirmation.
 for key in select distinct private.official_name_key(v->>'name') from jsonb_each(c->'officiating') e(k,v) where v->>'kind'='new' order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended('official-name:'||key,0));
 end loop;
 select array_agg(k) into sent from jsonb_object_keys(c->'officiating') k;
 foreach fn in array sent loop
  item:=c->'officiating'->fn;if item='null'::jsonb then continue;end if;
  oid:=(item->>'id')::uuid;
  if item->>'kind'='new' then
   label:=private.official_label(item->>'name');key:=private.official_name_key(label);
   if exists(select 1 from private.game_officials where id=oid) then raise sqlstate 'PT409' using message='official_identity_conflict';end if;
   if exists(select 1 from private.game_officials where name_key=key) and not(item->>'confirmHomonym')::boolean then raise sqlstate 'PT409' using message='official_homonym_confirmation_required';end if;
   insert into private.game_officials(id,name,name_key) values(oid,label,key);
  elsif not exists(select 1 from private.game_officials where id=oid) then raise sqlstate 'PT400' using message='invalid_official';end if;
 end loop;
 -- Only the roles present in the command are replaced; an older client that omits
 -- "commissioner" keeps the stored representative.
 delete from private.game_official_assignments where game_id=gid and role=any(sent);
 foreach fn in array sent loop
  item:=c->'officiating'->fn;if item='null'::jsonb then continue;end if;
  oid:=(item->>'id')::uuid;
  insert into private.game_official_assignments(game_id,role,official_id,name_snapshot)
  select gid,fn,id,name from private.game_officials where id=oid;
 end loop;
 insert into private.game_officiating_commands(command_id,actor_id,game_id,payload,result,officiating_snapshot)
 values(cmd,actor,gid,c,result,private.game_editor_officiating(gid));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_officiating';
end$function$
;

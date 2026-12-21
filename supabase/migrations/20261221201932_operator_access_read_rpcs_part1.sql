-- Read-only RPCs opened to game_operator via has_panel_read_access / require_panel_actor_role (part 1).

-- === private.get_competition_setup ===
CREATE OR REPLACE FUNCTION private.get_competition_setup(did uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ctx jsonb;head private.competition_setups%rowtype;begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 if not exists(select 1 from public.disputes where id=did) then raise sqlstate 'PT404' using message='context_not_found';end if;
 ctx:=private.regulation_context(did);select * into head from private.competition_setups where dispute_id=did;
 return jsonb_build_object('disputeId',did,'version',coalesce(head.version,0),'savedAt',head.saved_at,'document',head.document,
 'legacyDefinition',(select v.definition from private.regulation_heads h join private.regulation_versions v on v.dispute_id=h.dispute_id and v.version=h.version where h.dispute_id=did),
 'legacyRegulationVersion',coalesce((select h.version from private.regulation_heads h where h.dispute_id=did),0),
 'context',ctx,'contextFingerprint',encode(sha256(convert_to(ctx::text,'UTF8')),'hex'),
 'registrations',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'teamName',t.name) order by r.name,r.id) from public.registrations r join public.teams t on t.id=r.team_id where r.dispute_id=did),'[]'),
 'games',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'disputeId',did,'version',g.version,'homeRegistrationId',g.home_registration_id,'awayRegistrationId',g.away_registration_id,'stageKind',g.stage_kind,'number',g.game_number,'date',g.scheduled_date) order by g.id) from public.games g where g.dispute_id=did),'[]'),
 'history',coalesce((select jsonb_agg(q.doc order by q.version desc) from (select v.version,jsonb_build_object('version',v.version,'savedAt',v.saved_at,'actorId',v.actor_id) doc from private.competition_setup_versions v where v.dispute_id=did order by v.version desc limit 20) q),'[]'));
end$function$
;

-- === private.get_competition_with_organizer ===
CREATE OR REPLACE FUNCTION private.get_competition_with_organizer(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden'; end if;
  select public.get_competition(p_id) || jsonb_build_object(
    'organizer',case when o.id is not null then private.organizer_json(o) end,
    'organizerLocked',coalesce(o.kind='system' or exists(
      select from public.seasons s join public.disputes d on d.season_id=s.id
      join private.dispute_administration a on a.dispute_id=d.id
      where s.championship_id=c.id and a.was_public
    ),false) and o.id is not null
  ) into result
  from public.championships c left join private.competition_organizers o on o.id=c.organizer_id
  where c.id=p_id;
  if result is null then raise sqlstate 'PT404' using message='context_not_found'; end if;
  return result;
end
$function$
;

-- === private.get_game_editor ===
CREATE OR REPLACE FUNCTION private.get_game_editor(gid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g jsonb;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 g:=public.get_game(gid);if g is null then return null;end if;
 return jsonb_build_object('game',g,'officiating',private.game_editor_officiating(gid));
end$function$
;

-- === private.get_game_occurrence_state ===
CREATE OR REPLACE FUNCTION private.get_game_occurrence_state(gid uuid, off integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare root uuid;g public.games%rowtype;ctx jsonb;head jsonb;history jsonb;rv integer;pv integer;begin
 perform private.require_panel_actor_role(auth.uid());
 select s.championship_id into root from public.games game join public.disputes d on d.id=game.dispute_id join public.seasons s on s.id=d.season_id where game.id=gid;
 if root is null then raise sqlstate 'PT404' using message='game_not_found';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('competition:'||root::text,0));
 select * into g from public.games where id=gid;if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 ctx:=private.regulation_context(g.dispute_id);
 select version into rv from private.regulation_heads where dispute_id=g.dispute_id;
 select version into pv from public.published_games where game_id=gid;
 select private.game_occurrence_json(v) into head from private.game_occurrence_records o join private.game_occurrence_heads h on h.id=o.id join private.game_occurrence_versions v on v.id=h.id and v.version=h.version where o.game_id=gid;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',version,'reason',reason,'actorId',saved_by,'savedAt',saved_at,'active',effect is not null) order by version desc),'[]'::jsonb) into history from(select * from private.game_occurrence_versions where game_id=gid order by version desc limit 20 offset greatest(0,least(coalesce(off,0),100000))) q;
 return jsonb_build_object('disputeId',g.dispute_id,'gameId',gid,'gameVersion',g.version,'publicationVersion',coalesce(pv,0),'regulationVersion',coalesce(rv,0),'contextFingerprint',encode(sha256(convert_to(ctx::text,'UTF8')),'hex'),'head',head,'history',history,'hasMore',exists(select 1 from private.game_occurrence_versions where game_id=gid order by version desc limit 1 offset greatest(0,least(coalesce(off,0),100000))+20));
end$function$
;

-- === private.get_game_occurrence_version ===
CREATE OR REPLACE FUNCTION private.get_game_occurrence_version(gid uuid, wanted integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 perform private.require_panel_actor_role(auth.uid());
 return(select private.game_occurrence_json(v) from private.game_occurrence_versions v where game_id=gid and version=wanted);
end$function$
;

-- === private.get_game_publication_state ===
CREATE OR REPLACE FUNCTION private.get_game_publication_state(p_game_id uuid, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 if not exists(select 1 from public.games where id=p_game_id) then return null;end if;
 return jsonb_build_object('gameId',p_game_id,'requiresFallback',exists(select 1 from public.pdf_reviews r join public.pdf_sources so on so.id=r.source_id where r.game_id=p_game_id and so.ready) or coalesce((select snapshot->'source'->>'kind'='pdf' from public.published_games where game_id=p_game_id),false),'version',coalesce((select version from public.published_games where game_id=p_game_id),0),'published',(select snapshot from public.published_games where game_id=p_game_id),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('version',version,'sourceKind',source_kind,'sourceVersion',source_version,'reason',reason,'actorId',published_by,'publishedAt',published_at) order by version desc),'[]'::jsonb) from(select * from private.game_publication_versions where game_id=p_game_id order by version desc limit 20 offset greatest(0,least(coalesce(p_offset,0),100000))) h),
 'hasMore',(select count(*)>20 from(select 1 from private.game_publication_versions where game_id=p_game_id order by version desc limit 21 offset greatest(0,least(coalesce(p_offset,0),100000))) h));
end$function$
;

-- === private.get_game_publication_version ===
CREATE OR REPLACE FUNCTION private.get_game_publication_version(p_game_id uuid, p_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 return(select jsonb_build_object('gameId',game_id,'version',version,'sourceKind',source_kind,'sourceVersion',source_version,'snapshot',snapshot,'document',document,'reason',reason,'actorId',published_by,'publishedAt',published_at) from private.game_publication_versions where game_id=p_game_id and version=p_version);
end$function$
;

-- === private.get_game_sheet_preparation ===
CREATE OR REPLACE FUNCTION private.get_game_sheet_preparation(p_game_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g public.games%rowtype; reg uuid; s text; source_side text; previous_game uuid;
 one jsonb; history jsonb; candidates jsonb; coaches jsonb; jerseys jsonb; saved_regs jsonb; result jsonb;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='admin_required'; end if;
 select * into g from public.games where id=p_game_id;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 select coalesce(jsonb_object_agg(e.person_id::text,a.federation_registration),'{}'::jsonb)
 into saved_regs
 from public.game_sheet_entries e
 join private.athletes a on a.person_id=e.person_id
 where e.game_id=g.id and nullif(a.federation_registration,'') is not null;
 result:=jsonb_build_object('gameId',g.id,'gameVersion',g.version,'sides','{}'::jsonb,'federationRegistrations',saved_regs);
 foreach s in array array['home','away'] loop
  reg:=case when s='home' then g.home_registration_id else g.away_registration_id end;
  if (select count(*) from public.roster_entries where registration_id=reg and ended_at is null)>2000 or
     (select count(*) from public.staff_entries where registration_id=reg and ended_at is null)>200 then
   raise sqlstate 'PT413' using message='preparation_context_limit';end if;
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,
   'registrationId',r.registration_id,
   'personId',r.person_id,
   'jersey',r.jersey,
   'federationRegistration',a.federation_registration,
   'person',jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname)
  ) order by r.jersey::integer nulls last,length(r.jersey),p.name,r.id),'[]'::jsonb)
  into candidates
  from public.roster_entries r
  join public.persons p on p.id=r.person_id
  left join private.athletes a on a.person_id=p.id
  where r.registration_id=reg and r.dispute_id=g.dispute_id and r.ended_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',se.id,'personId',se.person_id,'role',se.role,
   'person',jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname)) order by se.role,p.name,se.id),'[]'::jsonb)
  into coaches from public.staff_entries se join public.persons p on p.id=se.person_id where se.registration_id=reg and se.dispute_id=g.dispute_id and se.ended_at is null;
  select past.id into previous_game
  from public.games past
  join public.game_sheets sh on sh.game_id=past.id
  where past.id<>g.id
   and past.dispute_id=g.dispute_id
   and reg in(past.home_registration_id,past.away_registration_id)
   and exists(select 1 from public.game_sheet_entries e where e.game_id=past.id and e.registration_id=reg)
  order by
   case when g.scheduled_date is not null and past.scheduled_date is not null then 0 else 1 end,
   case when g.scheduled_date is not null and past.scheduled_date is not null then abs(past.scheduled_date-g.scheduled_date) end asc nulls last,
   case
    when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date<g.scheduled_date then 0
    when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date=g.scheduled_date and (g.scheduled_time is null or past.scheduled_time is null or past.scheduled_time<=g.scheduled_time) then 0
    else 1
   end,
   case when g.scheduled_date is not null and past.scheduled_date=g.scheduled_date and g.scheduled_time is not null and past.scheduled_time is not null then abs(extract(epoch from (past.scheduled_time-g.scheduled_time))) end asc nulls last,
   case when g.scheduled_date is null then past.scheduled_date end desc nulls last,
   case when g.scheduled_date is null then past.scheduled_time end desc nulls last,
   sh.saved_at desc,
   past.id
  limit 1;
  history:=null;
  if previous_game is not null then
   select case when home_registration_id=reg then 'home' else 'away' end into source_side from public.games where id=previous_game;
   select jsonb_build_object('gameId',past.id,'version',sh.version,'date',past.scheduled_date,'time',to_char(past.scheduled_time,'HH24:MI'),'savedAt',sh.saved_at,
    'players',coalesce((select jsonb_agg(jsonb_build_object('personId',e.person_id,'jersey',e.jersey,'starter',(p->>'starter')::boolean) order by e.ordinal)
      from public.game_sheet_entries e cross join lateral jsonb_array_elements(sh.document->'participants') p
      where e.game_id=past.id and e.registration_id=reg and p->>'rosterEntryId'=e.roster_entry_id::text),'[]'::jsonb),
    'captainPersonId',(select e.person_id from public.game_sheet_entries e where e.game_id=past.id and e.registration_id=reg and e.roster_entry_id::text=sh.document->'staff'->source_side->>'captainRosterEntryId'),
    'coachPersonId',(select se.person_id from public.staff_entries se where se.registration_id=reg and se.id::text=sh.document->'staff'->source_side->>'coachStaffEntryId'),
    'assistantPersonId',(select se.person_id from public.staff_entries se where se.registration_id=reg and se.id::text=sh.document->'staff'->source_side->>'assistantStaffEntryId'))
   into history from public.games past join public.game_sheets sh on sh.game_id=past.id where past.id=previous_game;
  end if;
  with last as(
   select distinct on(e.person_id) e.person_id,e.jersey
   from public.game_sheet_entries e
   join public.games past on past.id=e.game_id
   join public.game_sheets sh on sh.game_id=past.id
   where e.registration_id=reg
    and past.dispute_id=g.dispute_id
    and past.id<>g.id
   order by
    e.person_id,
    case when g.scheduled_date is not null and past.scheduled_date is not null then 0 else 1 end,
    case when g.scheduled_date is not null and past.scheduled_date is not null then abs(past.scheduled_date-g.scheduled_date) end asc nulls last,
    case
     when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date<g.scheduled_date then 0
     when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date=g.scheduled_date and (g.scheduled_time is null or past.scheduled_time is null or past.scheduled_time<=g.scheduled_time) then 0
     else 1
    end,
    case when g.scheduled_date is not null and past.scheduled_date=g.scheduled_date and g.scheduled_time is not null and past.scheduled_time is not null then abs(extract(epoch from (past.scheduled_time-g.scheduled_time))) end asc nulls last,
    case when g.scheduled_date is null then past.scheduled_date end desc nulls last,
    case when g.scheduled_date is null then past.scheduled_time end desc nulls last,
    sh.saved_at desc,
    past.id
  ) select coalesce(jsonb_object_agg(r.id::text,last.jersey),'{}'::jsonb) into jerseys
   from public.roster_entries r join last on last.person_id=r.person_id where r.registration_id=reg and r.ended_at is null;
  one:=jsonb_build_object('registrationId',reg,'roster',candidates,'staff',coaches,'previous',history,'lastJerseys',jerseys);
  result:=jsonb_set(result,array['sides',s],one);
 end loop;
 if octet_length(result::text)>4194304 then raise sqlstate 'PT413' using message='preparation_context_limit';end if;
 return result;
end$function$
;

-- === private.get_game_sheet_print ===
CREATE OR REPLACE FUNCTION private.get_game_sheet_print(gid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not private.has_panel_read_access() then
  raise sqlstate 'PT403' using message='forbidden';
 end if;
 return private.game_sheet_print_payload(gid);
end$function$
;

-- === private.get_game_visibility ===
CREATE OR REPLACE FUNCTION private.get_game_visibility(gid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g public.games%rowtype;h private.game_visibility_heads%rowtype;pv integer;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 select * into g from public.games where id=gid;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 select * into h from private.game_visibility_heads where game_id=gid;
 select coalesce(p.version,0) into pv from public.published_games p where p.game_id=gid;
 return jsonb_build_object('gameId',gid,'disputeId',g.dispute_id,
  'version',coalesce(h.version,0),'visibility',coalesce(h.visibility,'published'),
  'reason',h.reason,'savedAt',h.saved_at,'gameVersion',g.version,
  'publicationVersion',coalesce(pv,0));
end$function$
;

-- === private.get_player_profile_proposal ===
CREATE OR REPLACE FUNCTION private.get_player_profile_proposal(pid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pv integer;metadata jsonb;begin
 perform private.require_panel_actor_role(auth.uid());
 perform pg_advisory_xact_lock(hashtextextended('person:'||pid::text,0));
 select p.version into pv from public.persons p join private.athletes a on a.person_id=p.id where p.id=pid for share of p,a;
 if not found then raise sqlstate 'PT404' using message='player_profile_not_found';end if;
 metadata:=private.profile_person(pid);
 if not private.valid_profile_metadata(metadata) then raise sqlstate 'PT400' using message='invalid_profile_metadata';end if;
 return jsonb_build_object('personId',pid,'personVersion',pv,'person',metadata);
end$function$
;

-- === private.get_player_profile_version ===
CREATE OR REPLACE FUNCTION private.get_player_profile_version(pid uuid, wanted integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 perform private.require_panel_actor_role(auth.uid());
 if wanted is null or wanted<1 then raise sqlstate 'PT400' using message='invalid_profile_version';end if;
 return (select jsonb_build_object('personId',person_id,'version',version,'personVersion',person_version,'confirmedAt',confirmed_at,'actorId',confirmed_by,'reason',reason,'snapshot',snapshot) from private.player_profile_versions where person_id=pid and version=wanted);
end$function$
;

-- === private.get_regulation_draft ===
CREATE OR REPLACE FUNCTION private.get_regulation_draft(did uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare root uuid;begin
 perform private.require_panel_actor_role(auth.uid());
 select s.championship_id into root from public.disputes d join public.seasons s on s.id=d.season_id where d.id=did;
 if root is null then raise sqlstate 'PT404' using message='context_not_found';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('competition:'||root::text,0));
 return (select jsonb_build_object('disputeId',dispute_id,'version',version,'baseRegulationVersion',base_regulation_version,'document',document,'savedAt',saved_at,'actorId',saved_by) from private.regulation_drafts where dispute_id=did);
end$function$
;

-- === private.get_regulation_state ===
CREATE OR REPLACE FUNCTION private.get_regulation_state(did uuid, off integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare root uuid;v private.regulation_versions%rowtype;ctx jsonb;begin
 perform private.require_panel_actor_role(auth.uid());
 select s.championship_id into root from public.disputes d join public.seasons s on s.id=d.season_id where d.id=did;
 if root is null then raise sqlstate 'PT404' using message='regulation_not_found';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('competition:'||root::text,0));
 select r.* into v from private.regulation_heads h join private.regulation_versions r on r.dispute_id=h.dispute_id and r.version=h.version where h.dispute_id=did;
 ctx:=private.regulation_context(did);
 return jsonb_build_object('disputeId',did,'version',coalesce(v.version,0),'definition',v.definition,'savedAt',v.saved_at,'contextFingerprint',encode(sha256(convert_to(ctx::text,'UTF8')),'hex'),'context',ctx,
  'history',coalesce((select jsonb_agg(jsonb_build_object('version',q.version,'savedAt',q.saved_at,'actorId',q.saved_by,'reason',q.reason) order by q.version desc) from(select * from private.regulation_versions where dispute_id=did order by version desc limit 20 offset greatest(0,least(coalesce(off,0),100000))) q),'[]'::jsonb),
  'hasMore',(select count(*)>20 from(select 1 from private.regulation_versions where dispute_id=did order by version desc limit 21 offset greatest(0,least(coalesce(off,0),100000))) q));
end$function$
;

-- === private.get_regulation_version ===
CREATE OR REPLACE FUNCTION private.get_regulation_version(did uuid, wanted integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 perform private.require_panel_actor_role(auth.uid());
 return (select jsonb_build_object('disputeId',r.dispute_id,'version',r.version,'definition',r.definition,'contextFingerprint',r.context_fingerprint,'context',r.context,'savedAt',r.saved_at,'actorId',r.saved_by,'reason',r.reason,'algorithmVersion',r.algorithm_version) from private.regulation_versions r where r.dispute_id=did and r.version=wanted);
end$function$
;

-- === private.list_admin_dispute_catalog_with_organizer ===
CREATE OR REPLACE FUNCTION private.list_admin_dispute_catalog_with_organizer(p_query jsonb, include_organizer boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q jsonb := p_query;
  result jsonb;
  championship_ids uuid[];
begin
  if not private.has_panel_read_access() then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;
  if not private.context_keys(q, array['q', 'year', 'championshipIds', 'gender', 'status', 'visibility', 'sort', 'direction', 'offset'])
    or jsonb_typeof(q -> 'q') is distinct from 'string' or length(q ->> 'q') > 120
    or (q -> 'year' <> 'null'::jsonb and not private.regulation_integer(q -> 'year', 1, 9999))
    or jsonb_typeof(q -> 'championshipIds') is distinct from 'array'
    or (q -> 'gender' <> 'null'::jsonb and coalesce(q ->> 'gender', '') not in ('masculino', 'feminino'))
    or (q -> 'status' <> 'null'::jsonb and coalesce(q ->> 'status', '') not in ('planned', 'in_progress', 'completed', 'cancelled'))
    or (q -> 'visibility' <> 'null'::jsonb and coalesce(q ->> 'visibility', '') not in ('public', 'private', 'test'))
    or coalesce(q ->> 'sort', '') <> all(
      array['activity', 'championship', 'year', 'category', 'gender', 'division', 'status', 'visibility']
      || case when include_organizer then array['organizer'] else array[]::text[] end
    )
    or coalesce(q ->> 'direction', '') not in ('asc', 'desc')
    or not private.regulation_integer(q -> 'offset', 0, 100000) then
    raise sqlstate 'PT400' using message = 'invalid_dispute_query';
  end if;
  if exists (
    select from jsonb_array_elements(q -> 'championshipIds') item
    where not private.regulation_uuid(item)
  ) then
    raise sqlstate 'PT400' using message = 'invalid_dispute_query';
  end if;
  select array(select value::uuid from jsonb_array_elements_text(q -> 'championshipIds')) into championship_ids;
  with matches as materialized (
    select d.id, s.id season_id, c.id championship_id, c.name, s.year, d.gender, d.category, d.division,
      activity.touched_at,
      case when o.id is not null then private.organizer_json(o) end organizer,
      private.dispute_administration_json(a) administration,
      case q ->> 'sort'
        when 'championship' then lower(c.name)
        when 'organizer' then lower(coalesce(o.abbreviation, o.name, 'Não definido'))
        when 'year' then lpad(s.year::text, 4, '0')
        when 'category' then case d.category_kind
          when 'base' then '0' || lpad(d.category_age::text, 2, '0')
          when 'adult' then '1'
          when 'master' then '2' || lpad(d.category_age::text, 2, '0')
          else '3' || lower(d.category) end
        when 'gender' then d.gender
        when 'division' then lower(coalesce(d.division, ''))
        when 'status' then case a.status when 'planned' then 'Planejada' when 'in_progress' then 'Em andamento' when 'completed' then 'Concluída' else 'Cancelada' end
        when 'visibility' then case when a.is_test then 'Teste' when a.visibility in ('public', 'legacy') then 'Pública' else 'Privada' end
      end sort_key
    from public.disputes d
    join public.seasons s on s.id = d.season_id
    join public.championships c on c.id = s.championship_id
    left join private.competition_organizers o on o.id = c.organizer_id
    join private.dispute_administration a on a.dispute_id = d.id
    left join private.dispute_activity activity on activity.dispute_id = d.id
    where position(
        private.public_search_key(q ->> 'q')
        in private.public_search_key(concat_ws(' ', c.name, s.year, d.gender, d.category, d.division))
      ) > 0
      and (q ->> 'year' is null or s.year = (q ->> 'year')::int)
      and (cardinality(championship_ids) = 0 or c.id = any(championship_ids))
      and (q ->> 'gender' is null or d.gender = q ->> 'gender')
      and (q ->> 'status' is null or a.status = q ->> 'status')
      and (q ->> 'visibility' is null or case q ->> 'visibility'
        when 'test' then a.is_test
        when 'public' then not a.is_test and a.visibility in ('public', 'legacy')
        else not a.is_test and a.visibility = 'private' end)
  ), ordered as (
    select *, row_number() over (order by
      case when q ->> 'sort' = 'activity' and q ->> 'direction' = 'asc' then touched_at end asc nulls last,
      case when q ->> 'sort' = 'activity' and q ->> 'direction' = 'desc' then touched_at end desc nulls last,
      case when q ->> 'direction' = 'asc' then sort_key end asc,
      case when q ->> 'direction' = 'desc' then sort_key end desc,
      lower(name), year desc, gender, lower(category), lower(coalesce(division, '')), id) ordinal
    from matches
  ), page as (
    select * from ordered order by ordinal limit 25 offset (q ->> 'offset')::int
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'competitionId', championship_id,
          'seasonId', season_id,
          'name', name,
          'year', year,
          'gender', gender,
          'category', category,
          'division', division,
          'lastActivityAt', touched_at,
          'administration', administration
        ) || case when include_organizer then jsonb_build_object('organizer', organizer) else '{}'::jsonb end
        order by ordinal
      )
      from page
    ), '[]'),
    'total', (select count(*) from matches),
    'hasMore', (select count(*) > (q ->> 'offset')::int + 25 from matches),
    'championships', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name), c.id)
      from public.championships c
    ), '[]'),
    'years', coalesce((
      select jsonb_agg(year order by year desc)
      from (select distinct year from public.seasons) years
    ), '[]')
  ) into result;
  return result;
end;
$function$
;

-- Read-only RPCs opened to game_operator via has_panel_read_access / require_panel_actor_role (part 2).

-- === private.list_admin_games_filtered ===
CREATE OR REPLACE FUNCTION private.list_admin_games_filtered(p_dispute_id uuid, p_query text, p_offset integer, p_sort text, p_direction text, p_team_id uuid, p_state text, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  wo_rule jsonb;
  result jsonb;
begin
  if not private.has_panel_read_access() then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;

  if p_dispute_id is null or p_query is null or length(p_query) > 120
    or p_offset is null or p_offset not between 0 and 100000
    or p_sort is null or p_sort not in ('number', 'matchup', 'date', 'time', 'venue', 'state')
    or p_direction is null or p_direction not in ('asc', 'desc')
    or (p_state is not null and p_state not in ('scheduled', 'finished')) then
    raise sqlstate 'PT400' using message = 'invalid_game_order';
  end if;

  select rv.definition #> '{occurrenceRules,wo}' into wo_rule
  from private.regulation_heads rh
  join private.regulation_versions rv
    on rv.dispute_id = rh.dispute_id and rv.version = rh.version
  where rh.dispute_id = p_dispute_id;
  if wo_rule is null or wo_rule = 'null'::jsonb then
    select cs.document #> '{occurrenceRules,wo}' into wo_rule
    from private.competition_setups cs
    where cs.dispute_id = p_dispute_id;
  end if;
  if wo_rule = 'null'::jsonb then wo_rule := null; end if;

  with candidates as (
    select g.id, g.home_registration_id, g.state, g.game_number, g.scheduled_date,
      g.scheduled_time, g.venue, h_reg.name as home_name, a_reg.name as away_name,
      pub.snapshot as pub_snapshot, v.effect as occ_effect,
      case
        when v.effect ->> 'kind' = 'wo' and wo_rule is not null then 'wo'
        when v.effect ->> 'kind' = 'administrative'
         and v.effect #>> '{decision,kind}' = 'award' then 'award'
        else null
      end as decision
    from public.games g
    join public.registrations h_reg on h_reg.id = g.home_registration_id and h_reg.dispute_id = g.dispute_id
    join public.registrations a_reg on a_reg.id = g.away_registration_id and a_reg.dispute_id = g.dispute_id
    left join public.published_games pub
      on pub.game_id = g.id and pub.dispute_id = p_dispute_id
    left join private.game_occurrence_records r
      on r.game_id = g.id
    left join private.game_occurrence_heads oh
      on oh.id = r.id
    left join private.game_occurrence_versions v
      on v.id = oh.id and v.version = oh.version
     and v.effect is not null
     and v.game_version = g.version
     and coalesce(v.publication_version, 0) = coalesce(pub.version, 0)
    where g.dispute_id = p_dispute_id
      and (p_team_id is null or p_team_id in (g.home_registration_id, g.away_registration_id))
      and (p_date is null or g.scheduled_date = p_date)
      and position(
        private.public_search_key(p_query)
        in private.public_search_key(
          h_reg.name || ' ' || a_reg.name || ' ' || coalesce(g.venue, '') || ' ' || coalesce(g.game_number, '')
        )
      ) > 0
  ), matching as materialized (
    select c.id, c.home_registration_id, c.pub_snapshot, c.occ_effect, c.decision,
      case p_sort
        when 'number' then case when nullif(btrim(c.game_number), '') is not null then
          array(
            select case when token[1] ~ '^[0-9]+$'
              then '0' || lpad(coalesce(nullif(ltrim(token[1], '0'), ''), '0'), 40, '0')
              else '1' || lower(token[1])
            end
            from regexp_matches(c.game_number, '([0-9]+|[^0-9]+)', 'g')
              with ordinality as parts(token, n)
            order by n
          )
        end
        when 'matchup' then array[lower(c.home_name || ' × ' || c.away_name)]
        when 'date' then case when c.scheduled_date is not null
          then array[c.scheduled_date::text, coalesce(c.scheduled_time::text, '~')] end
        when 'time' then case when c.scheduled_time is not null
          then array[c.scheduled_time::text] end
        when 'venue' then case when nullif(btrim(c.venue), '') is not null
          then array[lower(c.venue)] end
        when 'state' then array[case
          when c.state = 'finished' or c.decision is not null then 'Resultado registrado'
          else 'Sem resultado' end]
      end as sort_key
    from candidates c
    where p_state is null
      or (p_state = 'finished' and (c.state = 'finished' or c.decision is not null))
      or (p_state = 'scheduled' and c.state = 'scheduled' and c.decision is null)
  ), numbered as (
    select id, home_registration_id, pub_snapshot, occ_effect, decision,
      row_number() over (
        order by sort_key is null,
          case when p_direction = 'asc' then sort_key end collate "C" asc,
          case when p_direction = 'desc' then sort_key end collate "C" desc,
          id
      ) as n
    from matching
  ), page as (
    select id, home_registration_id, pub_snapshot, occ_effect, decision, n
    from numbered
    where n > p_offset and n <= p_offset + 20
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(
        public.get_game(p.id) || jsonb_build_object(
          'decision', p.decision,
          'score', case
            when p.decision = 'wo' then
              case
                when jsonb_typeof(wo_rule -> 'score') = 'object'
                 and private.regulation_integer(wo_rule #> '{score,winner}', 0, 2147483647)
                 and private.regulation_integer(wo_rule #> '{score,loser}', 0, 2147483647)
                then case
                  when (p.occ_effect ->> 'winnerRegistrationId')::uuid = p.home_registration_id
                    then jsonb_build_object('home', wo_rule #> '{score,winner}', 'away', wo_rule #> '{score,loser}')
                  else jsonb_build_object('home', wo_rule #> '{score,loser}', 'away', wo_rule #> '{score,winner}')
                end
                else null
              end
            when p.decision = 'award' then
              case
                when jsonb_typeof(p.occ_effect #> '{decision,score}') = 'object'
                 and private.regulation_integer(p.occ_effect #> '{decision,score,homePoints}', 0, 2147483647)
                 and private.regulation_integer(p.occ_effect #> '{decision,score,awayPoints}', 0, 2147483647)
                then jsonb_build_object(
                  'home', p.occ_effect #> '{decision,score,homePoints}',
                  'away', p.occ_effect #> '{decision,score,awayPoints}'
                )
                else null
              end
            when private.regulation_integer(p.pub_snapshot #> '{facts,teams,home,points}', 0, 2147483647)
             and private.regulation_integer(p.pub_snapshot #> '{facts,teams,away,points}', 0, 2147483647)
            then jsonb_build_object(
              'home', p.pub_snapshot #> '{facts,teams,home,points}',
              'away', p.pub_snapshot #> '{facts,teams,away,points}'
            )
            else null
          end
        )
        order by p.n
      )
      from page p
    ), '[]'::jsonb),
    'hasMore', exists(select 1 from numbered where n > p_offset + 20)
  ) into result;

  return result;
end;
$function$
;

-- === private.list_competition_organizers ===
CREATE OR REPLACE FUNCTION private.list_competition_organizers(p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  if not private.has_panel_read_access() then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;
  if p_query is null or length(p_query) > 120 then
    raise sqlstate 'PT400' using message = 'invalid_input';
  end if;
  select coalesce(jsonb_agg(private.organizer_json(candidate) order by lower(candidate.name), candidate.id), '[]')
  into result
  from (
    select o.*
    from private.competition_organizers o
    where o.kind <> 'system'
      and (
        position(private.public_search_key(p_query) in private.public_search_key(o.name)) > 0
        or position(private.public_search_key(p_query) in private.public_search_key(coalesce(o.abbreviation, ''))) > 0
      )
    order by lower(o.name), o.id
    limit 25
  ) candidate;
  return result;
end;
$function$
;

-- === private.list_game_officials ===
CREATE OR REPLACE FUNCTION private.list_game_officials(p_query text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare needle text;result jsonb;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 if p_query is null or length(p_query)>160 or p_query~'[[:cntrl:]]' or p_offset is null or p_offset<0 or p_offset>100000 then raise sqlstate 'PT400' using message='invalid_official_query';end if;
 needle:=private.official_name_key(p_query);
 with matching as(select id,name,name_key from private.game_officials where position(needle in name_key)>0 order by name_key,id limit 21 offset p_offset),
 page as(select * from matching order by name_key,id limit 20)
 select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name_key,id) from page),'[]'::jsonb),'hasMore',(select count(*)>20 from matching)) into result;
 return result;
end$function$
;

-- === private.list_game_venues ===
CREATE OR REPLACE FUNCTION private.list_game_venues(p_query text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare needle text;result jsonb;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden';end if;
 if p_query is null or length(p_query)>160 or p_query~'[[:cntrl:]]' or p_offset is null or p_offset<0 or p_offset>100000 then raise sqlstate 'PT400' using message='invalid_venue_query';end if;
 needle:=private.venue_key(p_query);
 with matching as (
  select name_key,name from private.game_venues where position(needle in name_key)>0 order by name_key limit 21 offset p_offset
 ),page as(select name_key,name from matching order by name_key limit 20)
 select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object('name',name) order by name_key) from page),'[]'::jsonb),'hasMore',(select count(*)>20 from matching)) into result;
 return result;
end
$function$
;

-- === private.preview_public_standings ===
CREATE OR REPLACE FUNCTION private.preview_public_standings(did uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare root uuid;s jsonb;begin
 perform private.require_panel_actor_role(auth.uid());
 select se.championship_id into root from public.disputes di join public.seasons se on se.id=di.season_id where di.id=did;
 if root is null then raise sqlstate 'PT404' using message='context_not_found';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('competition:'||root::text,0));
 s:=private.public_standings_candidate(did);
 return jsonb_build_object('fingerprint',encode(sha256(convert_to(s::text,'UTF8')),'hex'),'source',s);
end$function$
;

-- === public.get_dispute_administration ===
CREATE OR REPLACE FUNCTION public.get_dispute_administration(p_competition_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden'; end if;
  return coalesce((select jsonb_agg(private.dispute_administration_json(a) order by a.dispute_id)
    from private.dispute_administration a join public.disputes d on d.id=a.dispute_id
    join public.seasons s on s.id=d.season_id where s.championship_id=p_competition_id),'[]');
end
$function$
;

-- === public.list_admin_dispute_catalog ===
CREATE OR REPLACE FUNCTION public.list_admin_dispute_catalog(p_query jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q jsonb:=p_query;
  result jsonb;
  championship_ids uuid[];
begin
  if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden'; end if;
  if not private.context_keys(q,array['q','year','championshipIds','gender','status','visibility','recent','sort','direction','offset'])
    or jsonb_typeof(q->'q') is distinct from 'string' or length(q->>'q')>120
    or (q->'year'<>'null'::jsonb and not private.regulation_integer(q->'year',1,9999))
    or jsonb_typeof(q->'championshipIds') is distinct from 'array'
    or (q->'gender'<>'null'::jsonb and coalesce(q->>'gender','') not in ('masculino','feminino'))
    or (q->'status'<>'null'::jsonb and coalesce(q->>'status','') not in ('planned','in_progress','completed','cancelled'))
    or (q->'visibility'<>'null'::jsonb and coalesce(q->>'visibility','') not in ('public','private','test'))
    or jsonb_typeof(q->'recent') is distinct from 'boolean'
    or coalesce(q->>'sort','') not in ('championship','year','category','gender','division','status','visibility')
    or coalesce(q->>'direction','') not in ('asc','desc')
    or not private.regulation_integer(q->'offset',0,100000)
    then raise sqlstate 'PT400' using message='invalid_dispute_query'; end if;
  if exists (select from jsonb_array_elements(q->'championshipIds') item
    where not private.regulation_uuid(item))
    then raise sqlstate 'PT400' using message='invalid_dispute_query'; end if;
  select array(select value::uuid from jsonb_array_elements_text(q->'championshipIds')) into championship_ids;
  with matches as materialized (
    select d.id,s.id season_id,c.id championship_id,c.name,s.year,d.gender,d.category,d.division,
      c.saved_at,private.dispute_administration_json(a) administration,
      case q->>'sort'
        when 'championship' then lower(c.name)
        when 'year' then lpad(s.year::text,4,'0')
        when 'category' then case d.category_kind
          when 'base' then '0'||lpad(d.category_age::text,2,'0')
          when 'adult' then '1'
          when 'master' then '2'||lpad(d.category_age::text,2,'0')
          else '3'||lower(d.category) end
        when 'gender' then d.gender
        when 'division' then lower(coalesce(d.division,''))
        when 'status' then case a.status when 'planned' then 'Planejada' when 'in_progress' then 'Em andamento' when 'completed' then 'Concluída' else 'Cancelada' end
        when 'visibility' then case when a.is_test then 'Teste' when a.visibility in ('public','legacy') then 'Pública' else 'Privada' end
      end sort_key
    from public.disputes d join public.seasons s on s.id=d.season_id
    join public.championships c on c.id=s.championship_id
    join private.dispute_administration a on a.dispute_id=d.id
    where position(lower(q->>'q') in lower(concat_ws(' ',c.name,s.year,d.gender,d.category,d.division)))>0
      and (q->>'year' is null or s.year=(q->>'year')::int)
      and (cardinality(championship_ids)=0 or c.id=any(championship_ids))
      and (q->>'gender' is null or d.gender=q->>'gender')
      and (q->>'status' is null or a.status=q->>'status')
      and (q->>'visibility' is null or case q->>'visibility'
        when 'test' then a.is_test
        when 'public' then not a.is_test and a.visibility in ('public','legacy')
        else not a.is_test and a.visibility='private' end)
  ), ordered as (
    select *,row_number() over(order by
      case when (q->>'recent')::boolean then saved_at end desc,
      case when q->>'direction'='asc' then sort_key end asc,
      case when q->>'direction'='desc' then sort_key end desc,
      lower(name),year desc,gender,lower(category),lower(coalesce(division,'')),id) ordinal
    from matches
  ), page as (
    select * from ordered order by ordinal limit 25 offset (q->>'offset')::int
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
    'competitionId',championship_id,'seasonId',season_id,'name',name,'year',year,
    'gender',gender,'category',category,'division',division,'administration',administration)
    order by ordinal) from page),'[]'),
    'total',(select count(*) from matches),
    'hasMore',(select count(*)>(q->>'offset')::int+25 from matches),
    'championships',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name)
      order by lower(c.name),c.id) from public.championships c),'[]'),
    'years',coalesce((select jsonb_agg(year order by year desc) from(select distinct year from public.seasons) years),'[]'))
    into result;
  return result;
end
$function$
;

-- === public.list_admin_disputes ===
CREATE OR REPLACE FUNCTION public.list_admin_disputes(p_query jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q jsonb:=p_query;
  result jsonb;
begin
  if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='forbidden'; end if;
  if not private.context_keys(q,array['q','year','championshipId','gender','status','visibility','recent','sort','direction','offset'])
    or jsonb_typeof(q->'q') is distinct from 'string' or length(q->>'q')>120
    or (q->'year'<>'null'::jsonb and not private.regulation_integer(q->'year',1,9999))
    or (q->'championshipId'<>'null'::jsonb and not private.regulation_uuid(q->'championshipId'))
    or (q->'gender'<>'null'::jsonb and coalesce(q->>'gender','') not in ('masculino','feminino'))
    or (q->'status'<>'null'::jsonb and coalesce(q->>'status','') not in ('planned','in_progress','completed','cancelled'))
    or (q->'visibility'<>'null'::jsonb and coalesce(q->>'visibility','') not in ('public','private','test'))
    or jsonb_typeof(q->'recent') is distinct from 'boolean'
    or coalesce(q->>'sort','') not in ('championship','year','category','gender','division','status','visibility')
    or coalesce(q->>'direction','') not in ('asc','desc')
    or not private.regulation_integer(q->'offset',0,100000)
    then raise sqlstate 'PT400' using message='invalid_dispute_query'; end if;
  with matches as materialized (
    select d.id,s.id season_id,c.id championship_id,c.name,s.year,d.gender,d.category,d.division,
      c.saved_at,private.dispute_administration_json(a) administration,
      case q->>'sort'
        when 'championship' then lower(c.name)
        when 'year' then lpad(s.year::text,4,'0')
        when 'category' then lower(d.category)
        when 'gender' then d.gender
        when 'division' then lower(coalesce(d.division,''))
        when 'status' then case a.status when 'planned' then 'Planejada' when 'in_progress' then 'Em andamento' when 'completed' then 'Concluída' else 'Cancelada' end
        when 'visibility' then case when a.is_test then 'Teste' when a.visibility in ('public','legacy') then 'Pública' else 'Privada' end
      end sort_key
    from public.disputes d join public.seasons s on s.id=d.season_id
    join public.championships c on c.id=s.championship_id
    join private.dispute_administration a on a.dispute_id=d.id
    where position(lower(q->>'q') in lower(concat_ws(' ',c.name,s.year,d.gender,d.category,d.division)))>0
      and (q->>'year' is null or s.year=(q->>'year')::int)
      and (q->>'championshipId' is null or c.id=(q->>'championshipId')::uuid)
      and (q->>'gender' is null or d.gender=q->>'gender')
      and (q->>'status' is null or a.status=q->>'status')
      and (q->>'visibility' is null or case q->>'visibility'
        when 'test' then a.is_test
        when 'public' then not a.is_test and a.visibility in ('public','legacy')
        else not a.is_test and a.visibility='private' end)
  ), ordered as (
    select *,row_number() over(order by
      case when (q->>'recent')::boolean then saved_at end desc,
      case when q->>'direction'='asc' then sort_key end asc,
      case when q->>'direction'='desc' then sort_key end desc,
      lower(name),year desc,gender,lower(category),lower(coalesce(division,'')),id) ordinal
    from matches
  ), page as (
    select * from ordered order by ordinal limit 25 offset (q->>'offset')::int
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
    'competitionId',championship_id,'seasonId',season_id,'name',name,'year',year,
    'gender',gender,'category',category,'division',division,'administration',administration)
    order by ordinal) from page),'[]'),
    'total',(select count(*) from matches),
    'hasMore',(select count(*)>(q->>'offset')::int+25 from matches),
    'years',coalesce((select jsonb_agg(year order by year desc) from(select distinct year from public.seasons) years),'[]'))
    into result;
  return result;
end
$function$
;

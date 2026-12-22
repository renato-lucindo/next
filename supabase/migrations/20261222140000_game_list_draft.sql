-- Tell saved but unpublished sheets apart in the admin game list ('draft').
-- Apply after the admin that accepts the field is live: the earlier contract is strict.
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
      end as decision,
      g.state = 'scheduled' and exists (
        select from public.game_sheets gs where gs.game_id = g.id
      ) as has_sheet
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
    select c.id, c.home_registration_id, c.pub_snapshot, c.occ_effect, c.decision, c.has_sheet,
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
          when c.has_sheet then 'Rascunho'
          else 'Sem resultado' end]
      end as sort_key
    from candidates c
    where p_state is null
      or (p_state = 'finished' and (c.state = 'finished' or c.decision is not null))
      or (p_state = 'scheduled' and c.state = 'scheduled' and c.decision is null)
  ), numbered as (
    select id, home_registration_id, pub_snapshot, occ_effect, decision, has_sheet,
      row_number() over (
        order by sort_key is null,
          case when p_direction = 'asc' then sort_key end collate "C" asc,
          case when p_direction = 'desc' then sort_key end collate "C" desc,
          id
      ) as n
    from matching
  ), page as (
    select id, home_registration_id, pub_snapshot, occ_effect, decision, has_sheet, n
    from numbered
    where n > p_offset and n <= p_offset + 20
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(
        public.get_game(p.id) || jsonb_build_object(
          'decision', p.decision,
          'draft', p.has_sheet and p.decision is null,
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
$function$;

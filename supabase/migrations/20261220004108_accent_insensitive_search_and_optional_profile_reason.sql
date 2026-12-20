-- Accent-insensitive global search across all administrative and test-preview
-- listing RPCs, and optional confirmation reason for player profile revisions.

grant execute on function private.public_search_key(text) to authenticated;

create or replace function public.list_teams(
  p_query text default '',
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with matches as (
    select t.id, lower(t.name) as sort
    from public.teams t
    where length(p_query) <= 120
      and p_offset between 0 and 100000
      and strpos(
        private.public_search_key(t.name || ' ' || coalesce(t.abbreviation, '')),
        private.public_search_key(p_query)
      ) > 0
  ),
  page as (
    select * from matches
    order by sort, id
    limit 20 offset greatest(0, least(p_offset, 100000))
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(public.get_team(id) order by sort, id) from page), '[]'::jsonb),
    'hasMore', (select count(*) > p_offset + 20 from matches)
  )
$$;

create or replace function public.list_registrations(
  p_dispute_id uuid,
  p_query text default '',
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with matches as (
    select r.id, lower(r.name) as sort
    from public.registrations r
    join public.teams t on t.id = r.team_id
    where r.dispute_id = p_dispute_id
      and length(p_query) <= 120
      and p_offset between 0 and 100000
      and strpos(
        private.public_search_key(r.name || ' ' || t.name || ' ' || coalesce(t.abbreviation, '')),
        private.public_search_key(p_query)
      ) > 0
  ),
  page as (
    select * from matches
    order by sort, id
    limit 20 offset greatest(0, least(p_offset, 100000))
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(public.get_registration(id) order by sort, id) from page), '[]'::jsonb),
    'hasMore', (select count(*) > p_offset + 20 from matches)
  )
$$;

create or replace function public.list_competitions(
  p_query text default '',
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with summaries as (
    select c.id, c.saved_at, c.name,
      jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'version', c.version,
        'savedAt', c.saved_at,
        'contexts', coalesce(x.contexts, '[]'::jsonb)
      ) as item,
      c.name || ' ' || coalesce(x.words, '') as words
    from public.championships c
    left join lateral (
      select
        jsonb_agg(
          jsonb_build_object(
            'year', s.year,
            'gender', d.gender,
            'category', d.category,
            'division', d.division
          )
          order by s.year desc, d.gender, d.category, d.division nulls first, d.id
        ) as contexts,
        string_agg(
          s.year::text || ' ' || d.gender || ' ' || d.category || ' ' || coalesce(d.division, ''),
          ' '
        ) as words
      from public.seasons s
      join public.disputes d on d.season_id = s.id
      where s.championship_id = c.id
    ) x on true
  ), filtered as (
    select *
    from summaries
    where position(
      private.public_search_key(left(coalesce(p_query, ''), 120))
      in private.public_search_key(words)
    ) > 0
    order by name, id
    limit 21 offset greatest(0, least(coalesce(p_offset, 0), 100000))
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(item order by name, id)
      from (select * from filtered order by name, id limit 20) p
    ), '[]'::jsonb),
    'hasMore', (select count(*) > 20 from filtered),
    'recents', coalesce((
      select jsonb_agg(item order by saved_at desc, id)
      from (select * from summaries order by saved_at desc, id limit 10) r
    ), '[]'::jsonb)
  )
$$;

create or replace function public.list_games(
  p_dispute_id uuid,
  p_query text default '',
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with matching as (
    select g.id, g.scheduled_date, g.scheduled_time
    from public.games g
    join public.registrations h on h.id = g.home_registration_id and h.dispute_id = g.dispute_id
    join public.registrations a on a.id = g.away_registration_id and a.dispute_id = g.dispute_id
    where g.dispute_id = p_dispute_id
      and position(
        private.public_search_key(left(coalesce(p_query, ''), 120))
        in private.public_search_key(h.name || ' ' || a.name || ' ' || coalesce(g.venue, '') || ' ' || coalesce(g.game_number, ''))
      ) > 0
    order by g.scheduled_date nulls last, g.scheduled_time nulls last, g.id
    limit 21 offset greatest(0, least(coalesce(p_offset, 0), 100000))
  ), page as (
    select * from matching
    order by scheduled_date nulls last, scheduled_time nulls last, id
    limit 20
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(public.get_game(id) order by scheduled_date nulls last, scheduled_time nulls last, id)
      from page
    ), '[]'::jsonb),
    'hasMore', (select count(*) > 20 from matching)
  )
$$;

create or replace function public.list_games_ordered(
  p_dispute_id uuid,
  p_query text default '',
  p_offset integer default 0,
  p_sort text default 'date',
  p_direction text default 'asc'
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_dispute_id is null or p_query is null or length(p_query) > 120
    or p_offset is null or p_offset not between 0 and 100000
    or p_sort is null or p_sort not in ('number', 'matchup', 'date', 'time', 'venue', 'state')
    or p_direction is null or p_direction not in ('asc', 'desc') then
    raise sqlstate 'PT400' using message = 'invalid_game_order';
  end if;
  with matching as materialized (
    select g.id,
      case p_sort
        when 'number' then case when nullif(btrim(g.game_number), '') is not null then
          array(
            select case when token[1] ~ '^[0-9]+$'
              then '0' || lpad(coalesce(nullif(ltrim(token[1], '0'), ''), '0'), 40, '0')
              else '1' || lower(token[1])
            end
            from regexp_matches(g.game_number, '([0-9]+|[^0-9]+)', 'g') with ordinality as parts(token, n)
            order by n
          )
        end
        when 'matchup' then array[lower(h.name || ' × ' || a.name)]
        when 'date' then case when g.scheduled_date is not null then array[g.scheduled_date::text, coalesce(g.scheduled_time::text, '~')] end
        when 'time' then case when g.scheduled_time is not null then array[g.scheduled_time::text] end
        when 'venue' then case when nullif(btrim(g.venue), '') is not null then array[lower(g.venue)] end
        when 'state' then array[case g.state when 'finished' then 'Resultado publicado' else 'Sem resultado' end]
      end as sort_key
    from public.games g
    join public.registrations h on h.id = g.home_registration_id and h.dispute_id = g.dispute_id
    join public.registrations a on a.id = g.away_registration_id and a.dispute_id = g.dispute_id
    where g.dispute_id = p_dispute_id
      and position(
        private.public_search_key(p_query)
        in private.public_search_key(h.name || ' ' || a.name || ' ' || coalesce(g.venue, '') || ' ' || coalesce(g.game_number, ''))
      ) > 0
  ), numbered as (
    select id, row_number() over (
      order by sort_key is null,
        case when p_direction = 'asc' then sort_key end collate "C" asc,
        case when p_direction = 'desc' then sort_key end collate "C" desc,
        id
    ) n
    from matching
  ), page as (
    select id, n from numbered where n > p_offset and n <= p_offset + 20
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(public.get_game(id) order by n) from page), '[]'::jsonb),
    'hasMore', exists(select 1 from numbered where n > p_offset + 20)
  ) into result;
  return result;
end;
$$;

create or replace function private.list_admin_games_filtered(
  p_dispute_id uuid, p_query text, p_offset integer, p_sort text, p_direction text,
  p_team_id uuid, p_state text, p_date date
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  wo_rule jsonb;
  result jsonb;
begin
  if not exists (select from public.admin_access where user_id = auth.uid() and enabled) then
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
$$;

create or replace function private.list_competition_organizers(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not exists (select from public.admin_access where user_id = auth.uid() and enabled) then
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
$$;

create or replace function private.list_admin_dispute_catalog_with_organizer(
  p_query jsonb,
  include_organizer boolean
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q jsonb := p_query;
  result jsonb;
  championship_ids uuid[];
begin
  if not exists (select from public.admin_access where user_id = auth.uid() and enabled) then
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
$$;

create or replace function public.list_persons(
  p_query text default '',
  p_kind text default 'all',
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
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
        or (p_kind = 'coach' and exists (select 1 from public.coaches c where c.person_id = p.id))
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
          'coach', exists (select 1 from public.coaches c where c.person_id = p.id),
          'contexts', private.person_contexts(p.id)
        )
        from public.persons p
        where p.id = page.id
      ) order by name_key, id)
      from page
    ), '[]'::jsonb),
    'hasMore', (select p_offset < 100000 and count(*) > p_offset + 20 from matches)
  )
$$;

create or replace function public.read_test_dispute(
  p_id uuid,
  p_operation text,
  p_args jsonb
) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  previous_scope text := current_setting('bdb.preview_dispute', true);
  result jsonb;
  q text := p_args ->> 'p_query';
  filter_id uuid := (p_args ->> 'p_dispute_id')::uuid;
  person_id uuid := (p_args ->> 'p_person_id')::uuid;
  game_id uuid := (p_args ->> 'p_id')::uuid;
  needle text := p_args ->> 'term';
begin
  perform private.require_test_dispute(p_id);
  perform set_config('bdb.preview_dispute', p_id::text, true);
  case p_operation
    when 'list_public_catalog_games' then
      result := public.list_public_catalog_games(filter_id, (p_args ->> 'p_after')::uuid);
    when 'list_public_disputes' then result := public.list_public_disputes(filter_id);
    when 'list_live_competition_disputes' then result := public.list_live_competition_disputes(filter_id);
    when 'get_public_dispute_status' then result := to_jsonb(public.get_public_dispute_status(filter_id));
    when 'get_public_game' then result := public.get_public_game(game_id);
    when 'get_public_game_detail' then result := public.get_public_game_detail(game_id);
    when 'get_public_standings' then result := public.get_public_standings(filter_id);
    when 'get_live_competition_source' then result := public.get_live_competition_source(filter_id);
    when 'get_public_achievements' then result := public.get_public_achievements(filter_id);
    when 'get_public_statistics_head' then result := public.get_public_statistics_head(filter_id);
    when 'get_public_statistics_page' then
      result := public.get_public_statistics_page(filter_id, (p_args ->> 'p_version')::integer, (p_args ->> 'p_after')::uuid);
    when 'get_player_career_source' then result := public.get_player_career_source(person_id);
    when 'get_player_career_with_age' then result := public.get_player_career_with_age(person_id);
    when 'search_public_entities' then
      result := public.search_public_entities(q, p_args ->> 'p_type', (p_args ->> 'p_page')::integer, (p_args ->> 'p_entity_id')::uuid);
    when 'search_public_entities_full' then
      result := public.search_public_entities_full(q, p_args ->> 'p_type', (p_args ->> 'p_page')::integer, (p_args ->> 'p_entity_id')::uuid);
    when 'published_player_games' then
      select coalesce(jsonb_agg(x.item order by x.person_id, x.game_id), '[]') into result
      from (
        select p.person_id, p.game_id,
          jsonb_build_object('person', p.snapshot #> '{fact,person}', 'disputeId', p.dispute_id) item
        from public.published_player_games p
        where p.dispute_id = p_id
          and (
            strpos(private.public_search_key(coalesce(p.snapshot #>> '{fact,person,name}', '')), private.public_search_key(coalesce(needle, ''))) > 0
            or strpos(private.public_search_key(coalesce(p.snapshot #>> '{fact,person,nickname}', '')), private.public_search_key(coalesce(needle, ''))) > 0
          )
        order by p.person_id, p.game_id
        limit 50
      ) x;
    when 'published_player_profiles' then
      select coalesce(jsonb_agg(x.item order by x.person_id), '[]') into result
      from (
        select p.person_id,
          jsonb_build_object('id', p.person_id, 'name', p.snapshot #> '{person,name}', 'nickname', p.snapshot #> '{person,nickname}') item
        from public.published_player_profiles p
        where strpos(private.public_search_key(coalesce(p.snapshot #>> '{person,name}', '')), private.public_search_key(coalesce(needle, ''))) > 0
          or strpos(private.public_search_key(coalesce(p.snapshot #>> '{person,nickname}', '')), private.public_search_key(coalesce(needle, ''))) > 0
        order by p.person_id
        limit 50
      ) x;
    else raise sqlstate 'PT400' using message = 'invalid_test_preview_operation';
  end case;
  perform set_config('bdb.preview_dispute', coalesce(previous_scope, ''), true);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise sqlstate 'PT400' using message = 'invalid_test_preview_query';
end;
$$;

-- Player profile publication/revision confirmation reason is now optional.
create or replace function private.profile_confirmation_reason(v jsonb) returns text
language plpgsql immutable security invoker set search_path = '' as $$
declare t text;
begin
  if jsonb_typeof(v) is distinct from 'string' then return null; end if;
  t := btrim(
    v #>> '{}',
    E' \t\n\r\f' || chr(11) || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)
  );
  if private.profile_text_units(t) > 2000 then return null; end if;
  return t;
end;
$$;

create or replace function private.valid_player_profile_confirmation(c jsonb) returns boolean
language plpgsql immutable security invoker set search_path = '' as $$
declare r text;
begin
  if not private.context_keys(c, array['commandId', 'personId', 'expectedPersonVersion', 'expectedPublicationVersion', 'reason', 'acknowledgeImpact'])
    or not private.regulation_uuid(c -> 'commandId')
    or not private.regulation_uuid(c -> 'personId')
    or not private.regulation_integer(c -> 'expectedPersonVersion', 1, 2147483646)
    or not private.regulation_integer(c -> 'expectedPublicationVersion', 0, 2147483646)
    or c -> 'acknowledgeImpact' is distinct from 'true'::jsonb then
    return false;
  end if;
  r := private.profile_confirmation_reason(c -> 'reason');
  return r is not null;
exception when invalid_text_representation or numeric_value_out_of_range then
  return false;
end;
$$;

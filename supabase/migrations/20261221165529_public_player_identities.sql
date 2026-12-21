-- Public player identities for statistics tables.
-- Game publications freeze the athlete's name/nickname at publication time and
-- stay untouched. A confirmed player profile is the explicit publication of a
-- later identity (name/nickname). Statistics readers combine both sources and
-- show the most recent public statement for each athlete.
create function public.get_public_player_identities(p_dispute_id uuid,p_version integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare h public.published_statistics%rowtype;items jsonb;n integer;body jsonb;begin
 if p_dispute_id is null or p_version is null or p_version<1 then raise sqlstate 'PT400' using message='invalid_player_identities';end if;
 select * into h from public.published_statistics where dispute_id=p_dispute_id;
 if not found then raise sqlstate 'PT404' using message='statistics_context_not_found';end if;
 if h.version<>p_version then raise sqlstate 'PT409' using message='statistics_source_changed';end if;
 select count(*),coalesce(jsonb_agg(jsonb_build_object(
   'personId',x.person_id,'name',x.snapshot#>'{person,name}','nickname',x.snapshot#>'{person,nickname}',
   'confirmedAt',x.snapshot->'confirmedAt') order by x.person_id),'[]'::jsonb) into n,items
 from (
  select pp.person_id,pp.snapshot from public.published_player_profiles pp
  where exists(select from public.published_player_games g where g.person_id=pp.person_id and g.dispute_id=p_dispute_id)
  order by pp.person_id limit 10001
 ) x;
 if n>10000 then raise sqlstate 'PT413' using message='player_identities_too_large';end if;
 body:=jsonb_build_object('kind','confirmed-player-identities-v1','disputeId',p_dispute_id,'version',h.version,'identities',items);
 if octet_length(body::text)>4194304 then raise sqlstate 'PT413' using message='player_identities_too_large';end if;
 return body;
end$$;
revoke all on function public.get_public_player_identities(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_public_player_identities(uuid,integer) to anon,authenticated;

-- Test previews read the same identities, scoped to the previewed dispute.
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
    when 'get_public_player_identities' then
      result := public.get_public_player_identities(filter_id, (p_args ->> 'p_version')::integer);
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


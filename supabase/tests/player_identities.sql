-- After publication.sql, transaction remains open; all writes below roll back.
reset role;
create temporary table pi_target as
 select person_id from public.published_player_games where dispute_id=pg_temp.pu_id(3) order by person_id limit 1;
create temporary table pi_before as
 select game_id,version,snapshot from private.game_publication_versions;
create temporary table pi_players_before as
 select person_id,game_id,publication_version,statistics_version,snapshot from public.published_player_games;
grant select on pi_target to anon,authenticated;
set local role anon;
select pg_temp.pu_assert((public.get_public_player_identities(pg_temp.pu_id(3),(public.get_public_statistics_head(pg_temp.pu_id(3))->>'version')::integer)->'identities')='[]'::jsonb,'no confirmed profile, no identity');
select pg_temp.pu_error('select public.get_public_player_identities(pg_temp.pu_id(3),0)','PT400');
select pg_temp.pu_error('select public.get_public_player_identities(pg_temp.pu_id(999),1)','PT404');
select pg_temp.pu_error('select public.get_public_player_identities(pg_temp.pu_id(3),(public.get_public_statistics_head(pg_temp.pu_id(3))->>''version'')::integer+1)','PT409');
reset role;
-- Nickname edited after the games were published, then the profile is confirmed.
update public.persons set nickname='Apelido Público' where id=(select person_id from pi_target);
insert into private.athletes(person_id,sex) select person_id,'male' from pi_target on conflict do nothing;
update public.admin_access set enabled=true where user_id=pg_temp.pu_id(98);
set local request.jwt.claim.sub='f9200000-0000-4000-8000-000000000098';
set local role authenticated;
select public.confirm_player_profile(jsonb_build_object('commandId',pg_temp.pu_id(9950),'personId',(select person_id from pi_target),
 'expectedPersonVersion',(select version from public.persons where id=(select person_id from pi_target)),'expectedPublicationVersion',0,'reason','','acknowledgeImpact',true));
set local role anon;
select pg_temp.pu_assert((select x->'identities'=jsonb_build_array(jsonb_build_object('personId',t.person_id,'name',p.snapshot#>'{person,name}','nickname','Apelido Público','confirmedAt',p.snapshot->'confirmedAt'))
 from (select public.get_public_player_identities(pg_temp.pu_id(3),(public.get_public_statistics_head(pg_temp.pu_id(3))->>'version')::integer) x) q
 cross join pi_target t join public.published_player_profiles p on p.person_id=t.person_id),'confirmed profile identity is public for the dispute');
select pg_temp.pu_assert((public.get_public_player_identities(pg_temp.pu_id(3),(public.get_public_statistics_head(pg_temp.pu_id(3))->>'version')::integer)->>'kind')='confirmed-player-identities-v1','identities kind');
reset role;
-- Frozen game publications and player projections are never rewritten.
select pg_temp.pu_assert((select count(*)=0 from (select game_id,version,snapshot from private.game_publication_versions except select * from pi_before) d),'game publication history unchanged');
select pg_temp.pu_assert((select count(*)=0 from (select person_id,game_id,publication_version,statistics_version,snapshot from public.published_player_games except select * from pi_players_before) d),'player snapshots unchanged');
select pg_temp.pu_assert((select snapshot#>>'{fact,person,nickname}' is null from public.published_player_games where person_id=(select person_id from pi_target) limit 1),'historical snapshot keeps frozen nickname');
set local role service_role;
select pg_temp.pu_error('select public.get_public_player_identities(pg_temp.pu_id(3),1)','42501');
reset role;
rollback;

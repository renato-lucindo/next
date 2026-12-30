-- Concluding a championship publishes, in the same transaction, the placements the
-- administrator checked and the regular-season statistical leaders. Nothing is changed in
-- existing functions or data.

-- Regular season only: points for every championship and, when the games came with
-- a box score, assists, rebounds, blocks and steals. A game without a confirmed
-- phase, or without the number of someone who played, leaves the award undecided:
-- it is reported and never guessed. In a tie, who played fewer regular-season
-- games wins; if that is also equal, everyone tied is awarded.
create function private.dispute_leaders(did uuid) returns jsonb
language sql stable set search_path='' as $$
 with facts as (
  select p.person_id,p.game_id,p.snapshot#>>'{fact,phase}' phase,p.snapshot#>'{fact,scoring}' scoring,
   p.snapshot#>'{fact,advanced,statistics}' advanced,p.snapshot#>>'{fact,registration,name}' team,
   (p.snapshot#>>'{fact,played}')::boolean played
  from public.published_player_games p where p.dispute_id=did
 ),games as (
  select count(distinct game_id) filter(where phase='round_robin') regular,
   count(distinct game_id) filter(where phase is null) unphased from facts
 ),metrics(ordinal,metric) as (values(1,'points'),(2,'assists'),(3,'rebounds'),(4,'blocks'),(5,'steals')
 ),cells as (
  select m.metric,f.person_id,f.game_id,f.team,
   (case when m.metric='points' then f.scoring else f.advanced end->>m.metric)::integer value
  from metrics m cross join facts f where f.phase='round_robin' and f.played
 ),coverage as (
  select m.ordinal,m.metric,count(distinct c.game_id) filter(where c.value is not null) measured,
   count(distinct c.game_id) filter(where c.value is null) missing
  from metrics m left join cells c on c.metric=m.metric group by m.ordinal,m.metric
 ),totals as (
  select metric,person_id,sum(value) value,count(*) games,string_agg(distinct team,' / ') team from cells group by metric,person_id
 ),best as (
  select v.*,case when v.missing=0 and g.unphased=0
   then (select nullif(max(t.value),0) from totals t where t.metric=v.metric) end value
  from coverage v cross join games g
 ),winners as (
  select b.*,(select min(t.games) from totals t where t.metric=b.metric and t.value=b.value) games from best b
 )
 select jsonb_build_object('regularGames',g.regular,'unphasedGames',g.unphased,'leaders',
  (select jsonb_agg(jsonb_build_object('metric',b.metric,'measuredGames',b.measured,'missingGames',b.missing,'value',b.value,'games',b.games,
   'athletes',coalesce((select jsonb_agg(jsonb_build_object('personId',a.id,'name',a.name,'nickname',a.nickname,'team',t.team) order by a.name,a.id)
    from totals t join public.persons a on a.id=t.person_id where t.metric=b.metric and t.value=b.value and t.games=b.games),'[]'::jsonb)) order by b.ordinal) from winners b))
 from games g
$$;
create function private.dispute_leader_keys(leaders jsonb) returns text[]
language sql immutable set search_path='' as $$
 select coalesce(array_agg(concat(l->>'metric',':',p) order by concat(l->>'metric',':',p)),'{}')
 from jsonb_array_elements(leaders) l cross join lateral jsonb_array_elements_text(l->'personIds') p
$$;

create function private.get_dispute_completion_source(did uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.achievement_root(did);
 return jsonb_build_object('disputeId',did,
  'setupVersion',coalesce((select version from private.competition_setups where dispute_id=did),0),
  'statistics',private.dispute_leaders(did));
end$$;
create function public.get_dispute_completion_source(p_dispute_id uuid) returns jsonb
language sql set search_path='' as $$select private.get_dispute_completion_source(p_dispute_id)$$;

create function private.complete_dispute_with_achievements(c jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.require_competition_admin();cmd uuid;did uuid;admin_command jsonb;result jsonb;
 draft jsonb;honors jsonb:='[]';dv integer;pv integer;
begin
 if not private.context_keys(c,array['commandId','disputeId','expectedVersion','expectedSetupVersion','expectedContextFingerprint','placements','leaders'])
  or not private.regulation_uuid(c->'commandId') or not private.regulation_uuid(c->'disputeId')
  or not private.regulation_integer(c->'expectedSetupVersion',0,2147483646)
  or jsonb_typeof(c->'expectedContextFingerprint') is distinct from 'string'
  or jsonb_typeof(c->'leaders') is distinct from 'array'
  or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(c->'leaders')='array' then c->'leaders' else '[]'::jsonb end) l
   where not private.context_keys(l,array['metric','personIds']) or not private.regulation_ids(l->'personIds',1000))
  then raise sqlstate 'PT400' using message='invalid_administration';end if;
 cmd:=(c->>'commandId')::uuid;did:=(c->>'disputeId')::uuid;
 admin_command:=jsonb_build_object('commandId',c->'commandId','disputeId',c->'disputeId','expectedVersion',c->'expectedVersion','action','complete','visibility',null,'reason',null);
 result:=private.administration_replay(cmd,actor,admin_command);
 if result is not null then return result;end if;
 -- An unknown metric has no title, and the draft validation below refuses it.
 select coalesce(jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'title',case l.value->>'metric'
   when 'points' then 'Cestinha do campeonato' when 'assists' then 'Líder em assistências' when 'rebounds' then 'Líder em rebotes'
   when 'blocks' then 'Líder em tocos' when 'steals' then 'Líder em roubos de bola' end,'personIds',l.value->'personIds') order by l.ordinality),'[]'::jsonb)
 into honors from jsonb_array_elements(c->'leaders') with ordinality l(value,ordinality);
 draft:=jsonb_build_object('disputeId',did,'placements',c->'placements','honors',honors);
 if not coalesce(private.valid_achievement_draft(draft),false) then raise sqlstate 'PT400' using message='invalid_administration';end if;
 select version into dv from private.achievement_draft_heads where dispute_id=did;
 select version into pv from public.published_achievements where dispute_id=did;
 -- After a reopening, an empty result also has to replace what was published before.
 if pv is not null or jsonb_array_length(c->'placements')>0 or jsonb_array_length(honors)>0 then
  dv:=(private.save_achievement_draft(jsonb_build_object('commandId',cmd,'expectedVersion',coalesce(dv,0),
   'expectedContextFingerprint',c->'expectedContextFingerprint','source',null,'draft',draft))->>'version')::integer;
  perform private.confirm_achievements(jsonb_build_object('commandId',cmd,'disputeId',did,'expectedDraftVersion',dv,
   'expectedPublicationVersion',coalesce(pv,0),'expectedContextFingerprint',c->'expectedContextFingerprint',
   'reason',case when pv is null then 'Conclusão do campeonato' else 'Nova conclusão após reabertura' end,'acknowledgeImpact',true));
 end if;
 result:=private.save_dispute_administration(admin_command);
 -- The championship lock is held from here on, so what was checked is what is stored.
 if coalesce((select version from private.competition_setups where dispute_id=did),0)<>(c->>'expectedSetupVersion')::integer
  or private.get_achievement_context(did)->>'contextFingerprint'<>c->>'expectedContextFingerprint'
  or private.dispute_leader_keys(c->'leaders')<>(select private.dispute_leader_keys(jsonb_agg(jsonb_build_object('metric',l->'metric',
    'personIds',(select coalesce(jsonb_agg(a->'personId'),'[]'::jsonb) from jsonb_array_elements(l->'athletes') a))))
   from jsonb_array_elements(private.dispute_leaders(did)->'leaders') l)
  then raise sqlstate 'PT409' using message='completion_changed';end if;
 return result;
end$$;
create function public.complete_dispute_with_achievements(p_command jsonb) returns jsonb
language sql set search_path='' as $$select private.complete_dispute_with_achievements(p_command)$$;

revoke all on function private.dispute_leaders(uuid),private.dispute_leader_keys(jsonb),private.get_dispute_completion_source(uuid),public.get_dispute_completion_source(uuid),
 private.complete_dispute_with_achievements(jsonb),public.complete_dispute_with_achievements(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.get_dispute_completion_source(uuid),public.get_dispute_completion_source(uuid),
 private.complete_dispute_with_achievements(jsonb),public.complete_dispute_with_achievements(jsonb) to authenticated;

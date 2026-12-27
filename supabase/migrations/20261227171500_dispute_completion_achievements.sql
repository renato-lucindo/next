-- Concluding a championship publishes, in the same transaction, the placements the
-- administrator checked and the regular-season top scorer. Nothing is changed in
-- existing functions or data.

-- Regular season only. A game without a confirmed phase, or a player without known
-- points, makes the award uncertain: it is reported and never guessed.
create function private.dispute_top_scorers(did uuid) returns jsonb
language sql stable set search_path='' as $$
 with facts as (
  select p.person_id,p.game_id,p.snapshot#>>'{fact,phase}' phase,
   (p.snapshot#>>'{fact,played}')::boolean played,
   (p.snapshot#>>'{fact,scoring,points}')::integer points,
   p.snapshot#>>'{fact,registration,name}' team
  from public.published_player_games p where p.dispute_id=did
 ),totals as (
  select person_id,sum(points) points,string_agg(distinct team,' / ') team
  from facts where phase='round_robin' and played group by person_id
 ),checks as (
  select count(distinct game_id) filter(where phase='round_robin') regular,
   count(distinct game_id) filter(where phase is null or (phase='round_robin' and played and points is null)) uncertain
  from facts
 ),best as (select nullif(max(points),0) points from totals)
 select jsonb_build_object('regularGames',c.regular,'uncertainGames',c.uncertain,
  'points',case when c.uncertain=0 then b.points end,
  'athletes',case when c.uncertain=0 then coalesce((
   select jsonb_agg(jsonb_build_object('personId',a.id,'name',a.name,'nickname',a.nickname,'team',t.team) order by a.name,a.id)
   from totals t join public.persons a on a.id=t.person_id where t.points=b.points),'[]'::jsonb) else '[]'::jsonb end)
 from checks c cross join best b
$$;

create function private.get_dispute_completion_source(did uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.achievement_root(did);
 return jsonb_build_object('disputeId',did,
  'setupVersion',coalesce((select version from private.competition_setups where dispute_id=did),0),
  'topScorers',private.dispute_top_scorers(did));
end$$;
create function public.get_dispute_completion_source(p_dispute_id uuid) returns jsonb
language sql set search_path='' as $$select private.get_dispute_completion_source(p_dispute_id)$$;

create function private.complete_dispute_with_achievements(c jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.require_competition_admin();cmd uuid;did uuid;admin_command jsonb;result jsonb;
 draft jsonb;honors jsonb:='[]';dv integer;pv integer;
begin
 if not private.context_keys(c,array['commandId','disputeId','expectedVersion','expectedSetupVersion','expectedContextFingerprint','placements','topScorerIds'])
  or not private.regulation_uuid(c->'commandId') or not private.regulation_uuid(c->'disputeId')
  or not private.regulation_integer(c->'expectedSetupVersion',0,2147483646)
  or jsonb_typeof(c->'expectedContextFingerprint') is distinct from 'string'
  or jsonb_typeof(c->'topScorerIds') is distinct from 'array'
  then raise sqlstate 'PT400' using message='invalid_administration';end if;
 cmd:=(c->>'commandId')::uuid;did:=(c->>'disputeId')::uuid;
 admin_command:=jsonb_build_object('commandId',c->'commandId','disputeId',c->'disputeId','expectedVersion',c->'expectedVersion','action','complete','visibility',null,'reason',null);
 result:=private.administration_replay(cmd,actor,admin_command);
 if result is not null then return result;end if;
 if jsonb_array_length(c->'topScorerIds')>0 then
  honors:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Cestinha do campeonato','personIds',c->'topScorerIds'));
 end if;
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
  or coalesce((select jsonb_agg(v order by v) from jsonb_array_elements_text(c->'topScorerIds') v),'[]'::jsonb)
   <>coalesce((select jsonb_agg(v->>'personId' order by v->>'personId') from jsonb_array_elements(private.dispute_top_scorers(did)->'athletes') v),'[]'::jsonb)
  then raise sqlstate 'PT409' using message='completion_changed';end if;
 return result;
end$$;
create function public.complete_dispute_with_achievements(p_command jsonb) returns jsonb
language sql set search_path='' as $$select private.complete_dispute_with_achievements(p_command)$$;

revoke all on function private.dispute_top_scorers(uuid),private.get_dispute_completion_source(uuid),public.get_dispute_completion_source(uuid),
 private.complete_dispute_with_achievements(jsonb),public.complete_dispute_with_achievements(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.get_dispute_completion_source(uuid),public.get_dispute_completion_source(uuid),
 private.complete_dispute_with_achievements(jsonb),public.complete_dispute_with_achievements(jsonb) to authenticated;

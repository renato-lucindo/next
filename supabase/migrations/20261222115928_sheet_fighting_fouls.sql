-- Fighting (FIBA art. 39): F left the bench, F2 took part, FC took part and compensated.
-- One linked B2/BC per team and period, game disqualification by linked penalties and
-- D of a player already excluded with five fouls. No stored document is rewritten.
create or replace function private.compute_sheet_facts_v2(d jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare
  base jsonb; facts jsonb; players jsonb; teams jsonb; e jsonb; p jsonb; ps jsonb; st jsonb;
  people jsonb:='{"home":{},"away":{}}'; player_state jsonb:='{}'; current_coach jsonb:='{}';
  assignments jsonb:='{}'; team jsonb; person jsonb; actor text; captain text; assistant text;
  active text; chosen text; automatic text; successor text; side text; target text; code text;
  kind text; person_key text; roster_id text; free integer; t integer; u integer; f integer;
  to_first jsonb:='{"home":0,"away":0}'::jsonb; to_second jsonb:='{"home":0,"away":0}'::jsonb;
  to_late jsonb:='{"home":0,"away":0}'::jsonb; to_extra jsonb:='{}'::jsonb; to_minute integer; to_count integer;
  player_status text; idx integer;
  incidents jsonb:='{}'; incident text; charged jsonb:='{}'; fight boolean; late_d boolean; cancelled boolean; charge boolean;
begin
  if not private.context_keys(d,array['formatVersion','rulesVersion','periods','participants','staff','events'])
    or d->>'formatVersion' <> '2' or jsonb_typeof(d->'formatVersion') <> 'number'
    then raise sqlstate 'PT400' using message='invalid_sheet'; end if;
  -- Run all structural and roster checks through the unmodified v1 validator.
  base:=d-'formatVersion';
  -- Fighting codes and the D of a player already excluded with five fouls are
  -- unknown to the historical engine: they are checked and added further below.
  base:=jsonb_set(base,'{events}',coalesce((
    select jsonb_agg(value-'actorId'-'successorId'-'penaltyCancelled' order by ordinal)
      from (select q.value,q.ordinal,
        count(*) filter(where q.value->>'code' !~ '^([123]|F[2C]?)$') over(
          partition by q.value->>'side',q.value->>'target'
          order by (q.value->>'period')::numeric,q.ordinal
          rows between unbounded preceding and 1 preceding) earlier_fouls
        from jsonb_array_elements(d->'events') with ordinality q(value,ordinal)) x
      where value->>'target' not in ('C','AT','TO')
        and value->>'code' !~ '^F[2C]?$'
        and not (value->>'code' ~ '^D[123C]?$' and earlier_fouls>=5)
  ),'[]'::jsonb));
  -- Validate v2-only fields before discarding them in the legacy projection.
  for e in select value from jsonb_array_elements(d->'events') loop
    if not private.context_keys(e-'actorId'-'successorId'-'penaltyCancelled',array['id','side','period','target','code'])
      or jsonb_typeof(e->'id') is distinct from 'string'
      or coalesce(e->>'side','') not in ('home','away')
      or jsonb_typeof(e->'period') is distinct from 'number'
      or coalesce(e->>'period','') !~ '^[0-9]+$'
      or (e->>'period')::integer not between 1 and (d->>'periods')::integer
      or jsonb_typeof(e->'target') is distinct from 'string'
      or jsonb_typeof(e->'code') is distinct from 'string'
      or length(e->>'code')>3
      or (e ? 'actorId' and (jsonb_typeof(e->'actorId') <> 'string' or e->>'actorId' is null))
      or (e ? 'successorId' and (jsonb_typeof(e->'successorId') <> 'string' or e->>'successorId' is null))
      or (e ? 'actorId' and e->>'target' not in ('C','AT'))
      or (e ? 'penaltyCancelled' and (e->'penaltyCancelled'<>'true'::jsonb or e->>'code' !~ '^[DF]'))
      or coalesce(e->>'target','') !~ '^(00|0|[1-9][0-9]?|C|AT|TO)$'
      then raise sqlstate 'PT400' using message='invalid_sheet'; end if;
    perform (e->>'id')::uuid;
    if e ? 'actorId' then perform (e->>'actorId')::uuid; end if;
    if e ? 'successorId' then perform (e->>'successorId')::uuid; end if;
    if e->>'target'='TO' and (e ? 'actorId' or e ? 'successorId' or coalesce(e->>'code','') !~ '^([1-9]|10)$' or (e->>'period')::integer>4 and (e->>'code')::integer>5) then
      raise sqlstate 'PT400' using message='invalid_sheet_timeout';end if;
    if e->>'target' in ('C','AT') and
      ((e->>'target'='C' and coalesce(e->>'code','') !~ '^(B[1C]|C[1C]|D[123C]?|F[2C]?)$')
       or (e->>'target'='AT' and coalesce(e->>'code','') !~ '^(D[123C]?|F[2C]?)$'))
      then raise sqlstate 'PT400' using message='invalid_sheet'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(d->'events') q
    group by (q->>'id')::uuid having count(*)>1) then
    raise sqlstate 'PT400' using message='invalid_sheet';end if;
  -- Player actions are computed by the historical engine; staff adds one penalty per occurrence.
  facts:=private.compute_sheet_facts_v1(base);
  teams:=facts->'teams';
  -- One incident per team and period (art. 39.3.1). A fight by both teams in the
  -- same period cancels the equal penalties (art. 42.2.3).
  select coalesce(jsonb_object_agg(k,jsonb_build_object('coach',coach,'cancelled',flagged or both_sides)),'{}'::jsonb) into incidents
    from (select q->>'side'||':'||(q->>'period') k,bool_or(q->>'target'='C') coach,bool_or(q ? 'penaltyCancelled') flagged,
        count(*) over(partition by q->>'period')>1 both_sides
      from jsonb_array_elements(d->'events') q where q->>'target'<>'TO' and q->>'code' ~ '^F[2C]?$'
      group by q->>'side',q->>'period') x;
  for p in select value from jsonb_array_elements(d->'participants') loop
    player_state:=jsonb_set(player_state,array[p->>'rosterEntryId'],
      jsonb_build_object('f',0,'t',0,'u',0,'status','eligible','played',(p->>'played')::boolean));
  end loop;
  foreach side in array array['home','away'] loop
    st:=d->'staff'->side;
    captain:=st->>'captainRosterEntryId';
    active:=coalesce(st->>'coachStaffEntryId',captain,'');
    assistant:=coalesce(st->>'assistantStaffEntryId','');
    assignments:=jsonb_set(assignments,array[side],jsonb_build_object('captain',coalesce(captain,''),'assistant',assistant));
    current_coach:=jsonb_set(current_coach,array[side],to_jsonb(active));
    foreach actor in array array[active,assistant,coalesce(captain,'')] loop
      if actor<>'' and people->side->actor is null then
        people:=jsonb_set(people,array[side,actor],'{"b":0,"c":0,"bench":0,"status":"eligible"}'::jsonb);
      end if;
    end loop;
  end loop;
  -- Match the stable period/order sort of the TS engine.
  for e in select value from jsonb_array_elements(d->'events') with ordinality q(value,ordinal)
     order by (value->>'period')::integer, ordinal loop
    side:=e->>'side'; target:=e->>'target';code:=e->>'code';kind:=left(code,1);
    if target='TO' then
      to_minute:=code::integer;
      if (e->>'period')::integer<=2 then
        to_count:=(to_first->>side)::integer+1;
        if to_count>2 then raise sqlstate 'PT400' using message='invalid_sheet_timeout';end if;
        to_first:=jsonb_set(to_first,array[side],to_jsonb(to_count));
      elsif (e->>'period')::integer<=4 then
        to_count:=(to_second->>side)::integer+1;
        if to_count>3 then raise sqlstate 'PT400' using message='invalid_sheet_timeout';end if;
        to_second:=jsonb_set(to_second,array[side],to_jsonb(to_count));
        if (e->>'period')::integer=4 and to_minute>=9 then
          to_count:=(to_late->>side)::integer+1;
          if to_count>2 then raise sqlstate 'PT400' using message='invalid_sheet_timeout';end if;
          to_late:=jsonb_set(to_late,array[side],to_jsonb(to_count));
        end if;
      else
        to_count:=coalesce((to_extra->>(side||':'||(e->>'period')))::integer,0)+1;
        if to_count>1 then raise sqlstate 'PT400' using message='invalid_sheet_timeout';end if;
        to_extra:=jsonb_set(to_extra,array[side||':'||(e->>'period')],to_jsonb(to_count),true);
      end if;
      continue;
    end if;
    -- TS handles player baskets before staff attribution, including unfinished drafts.
    -- Keep v2 exclusions checked here: the legacy projection cannot see staff fouls.
    if code in ('1','2','3') then
      select value into p from jsonb_array_elements(d->'participants')
        where value->>'side'=side and value->>'jersey'=target;
      ps:=player_state->(p->>'rosterEntryId');
      if ps is null or not (ps->>'played')::boolean or ps->>'status'<>'eligible'
        then raise sqlstate 'PT400' using message='invalid_sheet_player';end if;
      continue;
    end if;
    active:=current_coach->>side; st:=d->'staff'->side;
    assistant:=coalesce(st->>'assistantStaffEntryId','');
    captain:=coalesce(st->>'captainRosterEntryId','');
    if active is null or active='' then raise sqlstate 'PT400' using message='invalid_sheet_coach';end if;
    person:=people->side->active;
    if person is null or person->>'status'<>'eligible' then raise sqlstate 'PT400' using message='invalid_sheet_coach';end if;
    fight:=code ~ '^F[2C]?$';incident:=side||':'||(e->>'period');late_d:=false;
    charge:=fight and not (incidents->incident->>'coach')::boolean and not charged ? incident;
    if charge then charged:=charged||jsonb_build_object(incident,true);end if;
    cancelled:=case when fight then (incidents->incident->>'cancelled')::boolean
      else e ? 'penaltyCancelled' or right(code,1)='C' end;
    free:=case when right(code,1)~'^[123]$' then right(code,1)::integer else 0 end;
    if target in ('C','AT') then
      actor:=e->>'actorId';
      if actor is null or (target='AT' and actor<>assistant) or (target='C' and actor<>active)
        or (target='AT' and ((assistant=active and not (fight and not charge)) or people->side->assistant->>'status'<>'eligible'))
        then raise sqlstate 'PT400' using message='invalid_sheet_actor';end if;
      if target='AT' then
        people:=jsonb_set(people,array[side,assistant,'status'],'"D"'::jsonb);
      else
        person:=people->side->active;
        if kind='C' then person:=jsonb_set(person,'{c}',to_jsonb((person->>'c')::int+1));end if;
        if kind='B' then person:=jsonb_set(person,'{b}',to_jsonb((person->>'b')::int+1));end if;
        if kind in ('D','F') then person:=jsonb_set(person,'{status}','"D"'::jsonb);end if;
        people:=jsonb_set(people,array[side,active],person);
      end if;
      if fight and target='C' then free:=case when cancelled or code='FC' then 0 else 2 end;
      elsif target='AT' and e ? 'penaltyCancelled' and not fight then free:=0;end if;
    else
      select value into p from jsonb_array_elements(d->'participants')
        where value->>'side'=side and value->>'jersey'=target;
      roster_id:=p->>'rosterEntryId';ps:=player_state->roster_id;
      -- Leaving the bench in a fight does not require having entered the game, and
      -- an excluded player may still be disqualified on the bench.
      late_d:=not fight and kind='D' and coalesce(ps->>'status','')='excluded';
      if ps is null or not (fight or (ps->>'played')::boolean)
        or not (ps->>'status'='eligible' or ps->>'status'='excluded' and (fight or late_d))
        then raise sqlstate 'PT400' using message='invalid_sheet_player';end if;
      if late_d then free:=case when cancelled then 0 else 2 end;end if;
      if code not in ('1','2','3') then
        f:=(ps->>'f')::int+case when (ps->>'played')::boolean then 1 else 0 end;t:=(ps->>'t')::int+case when kind='T' then 1 else 0 end;
        u:=(ps->>'u')::int+case when kind='U' then 1 else 0 end;
        player_status:=case when kind in ('D','F') then 'D' when t+u>=2 then 'GD'
          when f>=5 then 'excluded' else 'eligible' end;
        ps:=ps||jsonb_build_object('f',f,'t',t,'u',u,'status',player_status);
        player_state:=jsonb_set(player_state,array[roster_id],ps);
      end if;
    end if;
    if charge and not (fight and target='C') and not cancelled then free:=free+2;end if;
    -- The historical engine already added the free throws of ordinary player fouls.
    if target in ('C','AT') or fight or late_d then
      team:=teams->side;
      teams:=jsonb_set(teams,array[side,'freeConceded'],to_jsonb((team->>'freeConceded')::int+free));
      chosen:=case when side='home' then 'away' else 'home' end;
      teams:=jsonb_set(teams,array[chosen,'freeTaken'],to_jsonb((teams->chosen->>'freeTaken')::int+free));
    end if;
    -- Linked B2/BC: one for each D of the assistant or of an excluded player, a
    -- single one for the whole fight. They count towards the game disqualification.
    if charge or late_d or (target='AT' and not fight) then
      people:=jsonb_set(people,array[side,active,'bench'],to_jsonb((people->side->active->>'bench')::int+1));
    end if;
    -- The current coach may also be a rostered player, including the captain.
    ps:=player_state->active;person:=people->side->active;
    if ps is not null and ps->>'status' in ('D','GD','excluded') then
      person:=jsonb_set(person,'{status}',to_jsonb(case when ps->>'status'='D' then 'D' else 'GD' end));
    end if;
    if person->>'status'<>'D' and ((person->>'c')::int>=2
      or (person->>'c')::int+(person->>'b')::int+(person->>'bench')::int>=3
      or (ps is not null and (ps->>'t')::int+(ps->>'u')::int>0
        and ((person->>'c')::int>0 or (person->>'b')::int+(person->>'bench')::int>=2))) then
      person:=jsonb_set(person,'{status}','"GD"'::jsonb);
    end if;
    people:=jsonb_set(people,array[side,active],person);
    if ps is not null and person->>'status'<>'eligible' then
      player_state:=jsonb_set(player_state,array[active,'status'],person->'status');
    end if;
    if person->>'status'<>'eligible' then
      automatic:='';
      foreach actor in array array[assistant,captain] loop
        if actor<>'' and actor<>active and coalesce(people->side->actor->>'status','eligible')='eligible'
          and coalesce(player_state->actor->>'status','eligible')='eligible'
          and (player_state->actor is null or (player_state->actor->>'played')::boolean)
          then automatic:=actor;exit;end if;
      end loop;
      successor:=coalesce(e->>'successorId','');
      if automatic<>'' then
        if successor<>'' then raise sqlstate 'PT400' using message='invalid_sheet_successor';end if;
        chosen:=automatic;
      else
        chosen:=successor;
        if chosen='' or chosen=active or not exists(
          select 1 from jsonb_array_elements(d->'participants') q
           where q->>'rosterEntryId'=chosen and q->>'side'=side and (q->>'played')::boolean)
          or coalesce(player_state->chosen->>'status','')<>'eligible'
          or coalesce(people->side->chosen->>'status','eligible')<>'eligible'
          then raise sqlstate 'PT400' using message='invalid_sheet_successor';end if;
      end if;
      if people->side->chosen is null then
        people:=jsonb_set(people,array[side,chosen],'{"b":0,"c":0,"bench":0,"status":"eligible"}'::jsonb);
      end if;
      current_coach:=jsonb_set(current_coach,array[side],to_jsonb(chosen));
    elsif e ? 'successorId' then raise sqlstate 'PT400' using message='invalid_sheet_successor';end if;
  end loop;
  foreach side in array array['home','away'] loop
    active:=current_coach->>side;person:=people->side->active;
    team:=teams->side;
    teams:=jsonb_set(teams,array[side],team||jsonb_build_object(
      'coachB',coalesce((person->>'b')::int,0),'coachC',coalesce((person->>'c')::int,0),
      'coachStatus',coalesce(person->>'status','eligible')));
  end loop;
  select coalesce(jsonb_agg(value||jsonb_build_object(
      'status',coalesce(player_state->(value->>'rosterEntryId')->'status',value->'status'),
      'fouls',coalesce(player_state->(value->>'rosterEntryId')->'f',value->'fouls')) order by ordinal),'[]'::jsonb)
    into players from jsonb_array_elements(facts->'players') with ordinality q(value,ordinal);
  return facts||jsonb_build_object('teams',teams,'players',players,
    '_staffDiscipline',(select jsonb_object_agg(s, (select count(*) from jsonb_each(people->s) x
      where x.value->>'status' in ('GD','D') and not exists(select 1 from jsonb_array_elements(d->'participants') q where q->>'rosterEntryId'=x.key)))
      from unnest(array['home','away']) s));
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or null_value_not_allowed then
  raise sqlstate 'PT400' using message='invalid_sheet';
end$$;

create or replace function private.public_game_period_detail(payload jsonb,d jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare current_facts jsonb; previous_facts jsonb;
 cuts jsonb:='[]'; rows jsonb; teams jsonb; events jsonb; fouls jsonb; i integer; s text;
begin
 if payload is null then return null;end if;
 -- PDF sources do not establish individual participation or chronology by period.
 if payload->'source'->>'kind'<>'sheet' then return payload||'{"details":null}'::jsonb;end if;
 previous_facts:=private.compute_sheet_facts(jsonb_set(d,'{events}','[]'::jsonb));
 for i in 1..(d->>'periods')::integer loop
  select coalesce(jsonb_agg(e order by ordinal),'[]'::jsonb) into events
  from jsonb_array_elements(d->'events') with ordinality q(e,ordinal) where (e->>'period')::integer<=i;
  current_facts:=private.compute_sheet_facts(jsonb_set(d,'{events}',events));
  select jsonb_agg(jsonb_build_object(
   'side',p->'side','jersey',p->'jersey',
   'played',case when not (p->>'played')::boolean then 'false'::jsonb
    when (old->>'status')<>'eligible' then 'false'::jsonb
    when (i=1 and (p->>'starter')::boolean) or exists(
     select 1 from jsonb_array_elements(d->'events') e
     where (e->>'period')::integer=i and e->>'side'=p->>'side' and e->>'target'=p->>'jersey'
    ) then 'true'::jsonb else 'null'::jsonb end,
   'points',(p->>'points')::integer-(old->>'points')::integer,
   'two',(p->>'two')::integer-(old->>'two')::integer,
   'three',(p->>'three')::integer-(old->>'three')::integer,
   'free',(p->>'free')::integer-(old->>'free')::integer,
   'fouls',(p->>'fouls')::integer-(old->>'fouls')::integer,
   'technical',(p->>'technical')::integer-(old->>'technical')::integer,
   'unsportsmanlike',(p->>'unsportsmanlike')::integer-(old->>'unsportsmanlike')::integer,
   'status',p->'status') order by ordinal) into rows
  from jsonb_array_elements(current_facts->'players') with ordinality q(p,ordinal)
  join lateral (select value old from jsonb_array_elements(previous_facts->'players')
   where value->>'side'=p->>'side' and value->>'jersey'=p->>'jersey') b on true;
  teams:='{}'::jsonb;
  foreach s in array array['home','away'] loop
   teams:=teams||jsonb_build_object(s,jsonb_build_object(
    'points',(current_facts->'teams'->s->>'points')::integer-(previous_facts->'teams'->s->>'points')::integer,
    'freeMade',(current_facts->'teams'->s->>'freeMade')::integer-(previous_facts->'teams'->s->>'freeMade')::integer,
    'freeTaken',(current_facts->'teams'->s->>'freeTaken')::integer-(previous_facts->'teams'->s->>'freeTaken')::integer,
    'fouls',(select coalesce(sum((p->>'fouls')::integer),0) from jsonb_array_elements(rows) p where p->>'side'=s)));
  end loop;
  cuts:=cuts||jsonb_build_array(jsonb_build_object('players',rows,'teams',teams));
  previous_facts:=current_facts;
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object('side',e->'side','jersey',e->'target','period',e->'period','code',e->'code') order by (e->>'period')::integer,ordinal),'[]'::jsonb)
 into fouls from jsonb_array_elements(d->'events') with ordinality q(e,ordinal)
 where e->>'target' ~ '^(00|0|[1-9][0-9]?)$' and (e->>'code' ~ '^[PTUD][123C]?$'
  -- A substitute who left the bench without entering the game has no public foul.
  or (e->>'code' ~ '^F[2C]?$' and exists(select 1 from jsonb_array_elements(d->'participants') q2
   where q2->>'side'=e->>'side' and q2->>'jersey'=e->>'target' and (q2->>'played')::boolean)));
 return payload||jsonb_build_object('details',jsonb_build_object('periods',cuts,'fouls',fouls));
end$$;

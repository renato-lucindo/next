-- Regulamento: o banco passa a aceitar o que o site já valida.
-- 1. Classificação geral entre grupos (qualificationPools e qualification_rank).
-- 2. Rascunho com confrontos: a variável "v" era ambígua e recusava qualquer série.
create or replace function private.regulation_reference(v jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$begin
 case v->>'kind'
 when 'registration' then return private.context_keys(v,array['kind','registrationId']) and private.regulation_uuid(v->'registrationId');
 when 'group_rank' then return private.context_keys(v,array['kind','phaseId','groupId','position']) and private.regulation_uuid(v->'phaseId') and private.regulation_uuid(v->'groupId') and private.regulation_integer(v->'position',1,1000);
 when 'series_winner','series_loser' then return private.context_keys(v,array['kind','seriesId']) and private.regulation_uuid(v->'seriesId');
 when 'qualification_rank' then return private.context_keys(v,array['kind','poolId','position']) and private.regulation_uuid(v->'poolId') and private.regulation_integer(v->'position',1,1000);
 else return false;end case;
end$$;

create or replace function private.valid_qualification_pools(d jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare q jsonb;x jsonb;pools jsonb:=coalesce(d->'qualificationPools','[]');begin
 if jsonb_typeof(pools) is distinct from 'array' or jsonb_array_length(pools)>64 then return false;end if;
 for q in select value from jsonb_array_elements(pools) loop
  if not private.context_keys(q-array['size','manualOrder'],array['id','phaseId','directPerGroup','extras','comparison']) or not private.regulation_uuid(q->'id') or not private.regulation_uuid(q->'phaseId') or not private.regulation_integer(q->'directPerGroup',0,1000) then return false;end if;
  if q ? 'size' and not private.regulation_integer(q->'size',1,1000) then return false;end if;
  if jsonb_typeof(q->'extras') is distinct from 'array' or jsonb_array_length(q->'extras')>32 then return false;end if;
  for x in select value from jsonb_array_elements(q->'extras') loop
   if not private.context_keys(x,array['position','count']) or not private.regulation_integer(x->'position',1,1000) or not private.regulation_integer(x->'count',1,1000) then return false;end if;
  end loop;
  if jsonb_typeof(q->'comparison') is distinct from 'array' or jsonb_array_length(q->'comparison') not between 1 and 8 or (select count(distinct value) from jsonb_array_elements(q->'comparison'))<>jsonb_array_length(q->'comparison') then return false;end if;
  for x in select value from jsonb_array_elements(q->'comparison') loop
   if jsonb_typeof(x) is distinct from 'string' or x#>>'{}' not in('league_points_per_game','difference_per_game','points_for_per_game','wins_per_game','league_points','difference','points_for','wins') then return false;end if;
  end loop;
  if q ? 'manualOrder' then
   if jsonb_typeof(q->'manualOrder') is distinct from 'array' or jsonb_array_length(q->'manualOrder')>1000 then return false;end if;
   for x in select value from jsonb_array_elements(q->'manualOrder') loop if x<>'null'::jsonb and not private.regulation_uuid(x) then return false;end if;end loop;
  end if;
 end loop;
 return true;
exception when others then return false;
end
$$;
revoke all on function private.valid_qualification_pools(jsonb) from public,anon,authenticated,service_role;

create or replace function private.valid_regulation_definition(d jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare p jsonb;g jsonb;n jsonb;r jsonb;x jsonb;target jsonb;wo jsonb;points jsonb;refs uuid[];phases uuid[]:='{}';knockouts uuid[]:='{}';series_ids uuid[]:='{}';group_ids uuid[];members uuid[];group_members uuid[];assigned uuid[]:='{}';ids uuid[];slots integer[];slot integer;maximum integer;group_count integer:=0;
begin
 if not private.valid_regulation_extras(d) or not private.valid_qualification_pools(d) then return false;end if;
 if d ? 'transfers' and d->'transfers'<>'null'::jsonb and (jsonb_typeof(d->'transfers') is distinct from 'string' or d->>'transfers' not in('allowed','forbidden')) then return false;end if;
 if octet_length(d::text)>1048576 or not private.context_keys(d-array['transfers','customized','customReason','tieDecisions','tieNotes','qualificationPools'],array['registrationIds','occurrenceRules','groupPhases','knockoutPhases','series']) or not private.regulation_ids(d->'registrationIds',1000) then return false;end if;
 if not private.context_keys(d->'occurrenceRules',array['wo']) then return false;end if;
 wo:=d#>'{occurrenceRules,wo}';
 if wo<>'null'::jsonb then
  if not private.context_keys(wo,array['winnerLeaguePoints','loserLeaguePoints','score']) or not private.regulation_integer(wo->'winnerLeaguePoints',-1000000,1000000) or not private.regulation_integer(wo->'loserLeaguePoints',-1000000,1000000) then return false;end if;
  if wo->'score'<>'null'::jsonb and (not private.context_keys(wo->'score',array['winner','loser']) or not private.regulation_integer(wo#>'{score,winner}',0,2147483647) or not private.regulation_integer(wo#>'{score,loser}',0,2147483647) or (wo#>>'{score,winner}')::numeric<=(wo#>>'{score,loser}')::numeric) then return false;end if;
 end if;
 if jsonb_typeof(d->'groupPhases') is distinct from 'array' or jsonb_array_length(d->'groupPhases')>64 or jsonb_typeof(d->'knockoutPhases') is distinct from 'array' or jsonb_array_length(d->'knockoutPhases')>64 or jsonb_typeof(d->'series') is distinct from 'array' or jsonb_array_length(d->'series')>256 then return false;end if;
 select coalesce(array_agg((value#>>'{}')::uuid),'{}') into refs from jsonb_array_elements(d->'registrationIds');
 for p in select value from jsonb_array_elements(d->'groupPhases') loop
  if not private.context_keys(p,array['phaseId','name','rules','groups']) or not private.regulation_uuid(p->'phaseId') or not private.pdf_text(p->'name',100,1) or btrim(p->>'name')='' or (p->>'phaseId')::uuid=any(phases) then return false;end if;
  phases:=array_append(phases,(p->>'phaseId')::uuid);r:=p->'rules';points:=r->'points';
  if r ? 'calculationPolicy' and (jsonb_typeof(r->'calculationPolicy') is distinct from 'string' or r->>'calculationPolicy'<>'fiba-2026') then return false;end if;
  if r ? 'turns' and (not private.regulation_integer(r->'turns',1,2)) then return false;end if;
  if not private.context_keys(r-array['calculationPolicy','turns'],array['format','points','tieBreakers']) or r->>'format' is distinct from 'round_robin' or not private.context_keys(points,array['win','loss']) or not private.regulation_integer(points->'win',-1000000,1000000) or not private.regulation_integer(points->'loss',-1000000,1000000) or jsonb_typeof(r->'tieBreakers') is distinct from 'array' or jsonb_array_length(r->'tieBreakers')>6 then return false;end if;
  if exists(select 1 from jsonb_array_elements(r->'tieBreakers') value where jsonb_typeof(value)<>'string' or (value#>>'{}') not in('wins','point_difference','points_for','head_to_head_points','head_to_head_difference','head_to_head_for')) or (select count(*)<>count(distinct value) from jsonb_array_elements(r->'tieBreakers') value) then return false;end if;
  if jsonb_typeof(p->'groups') is distinct from 'array' or jsonb_array_length(p->'groups')>1000 then return false;end if;
  group_ids:='{}';members:='{}';group_count:=group_count+jsonb_array_length(p->'groups');
  for g in select value from jsonb_array_elements(p->'groups') loop
   if not private.context_keys(g,array['id','name','registrationIds','gameIds']) or not private.regulation_uuid(g->'id') or not private.pdf_text(g->'name',100,1) or btrim(g->>'name')='' or (g->>'id')::uuid=any(group_ids) or not private.regulation_ids(g->'registrationIds',1000) or not private.regulation_ids(g->'gameIds',10000) then return false;end if;
   group_ids:=array_append(group_ids,(g->>'id')::uuid);
   select coalesce(array_agg((value#>>'{}')::uuid),'{}') into group_members from jsonb_array_elements(g->'registrationIds');
   if not group_members<@refs or group_members&&members then return false;end if;members:=members||group_members;
   select coalesce(array_agg((value#>>'{}')::uuid),'{}') into ids from jsonb_array_elements(g->'gameIds');
   if assigned&&ids then return false;end if;assigned:=assigned||ids;
  end loop;
 end loop;
 for p in select value from jsonb_array_elements(d->'knockoutPhases') loop
  if not private.context_keys(p,array['id','name']) or not private.regulation_uuid(p->'id') or not private.pdf_text(p->'name',100,1) or btrim(p->>'name')='' or (p->>'id')::uuid=any(phases) then return false;end if;
  knockouts:=array_append(knockouts,(p->>'id')::uuid);phases:=array_append(phases,(p->>'id')::uuid);
 end loop;
 for n in select value from jsonb_array_elements(d->'series') loop
  if not private.context_keys(n,array['id','phaseId','name','format','home','away','games']) or not private.regulation_uuid(n->'id') or not private.regulation_uuid(n->'phaseId') or not private.pdf_text(n->'name',100,1) or btrim(n->>'name')='' or (n->>'id')::uuid=any(series_ids) or not (n->>'phaseId')::uuid=any(knockouts) or coalesce(n->>'format','') not in('single','two_leg','best_of_3','best_of_5','best_of_7') then return false;end if;
  series_ids:=array_append(series_ids,(n->>'id')::uuid);
 end loop;
 for n in select value from jsonb_array_elements(d->'series') loop
  for x in select v from (values(n->'home'),(n->'away')) r(v) loop
   if not private.regulation_reference(x) then return false;end if;
   if x->>'kind'='registration' and not (x->>'registrationId')::uuid=any(refs) then return false;end if;
   if x->>'kind' in('series_winner','series_loser') and not (x->>'seriesId')::uuid=any(series_ids) then return false;end if;
   if x->>'kind'='qualification_rank' and not exists(select 1 from jsonb_array_elements(coalesce(d->'qualificationPools','[]')) q where (q.value->>'id')::uuid=(x->>'poolId')::uuid) then return false;end if;
   if x->>'kind'='group_rank' then
    select gg.value into target from jsonb_array_elements(d->'groupPhases') pp cross join lateral jsonb_array_elements(pp.value->'groups') gg where (pp.value->>'phaseId')::uuid=(x->>'phaseId')::uuid and (gg.value->>'id')::uuid=(x->>'groupId')::uuid;
    if not found or (x->>'position')::numeric>jsonb_array_length(target->'registrationIds') then return false;end if;
   end if;
  end loop;
  maximum:=case n->>'format' when 'single' then 1 when 'two_leg' then 2 when 'best_of_3' then 3 when 'best_of_5' then 5 else 7 end;slots:='{}';
  if jsonb_typeof(n->'games') is distinct from 'array' or jsonb_array_length(n->'games')>7 then return false;end if;
  for g in select value from jsonb_array_elements(n->'games') loop
   if not private.context_keys(g,array['slot','gameId']) or not private.regulation_integer(g->'slot',1,maximum) or not private.regulation_uuid(g->'gameId') then return false;end if;
   slot:=(g->>'slot')::numeric::integer;
   if slot=any(slots) or (g->>'gameId')::uuid=any(assigned) then return false;end if;
   slots:=array_append(slots,slot);assigned:=array_append(assigned,(g->>'gameId')::uuid);
  end loop;
 end loop;
 if cardinality(assigned)>10000 or group_count>1000 then return false;end if;
 return not exists(with recursive edges(a,b) as (
   select (n.value->>'id')::uuid,(r.ref->>'seriesId')::uuid from jsonb_array_elements(d->'series') n cross join lateral(values(n.value->'home'),(n.value->'away')) r(ref) where r.ref->>'kind' in('series_winner','series_loser')
  ), reach(a,b) as(select a,b from edges union select r.a,e.b from reach r join edges e on e.a=r.b) select 1 from reach where a=b);
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then return false;
end$$;

create or replace function private.valid_regulation_draft(doc jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare d jsonb:=doc->'definition';p jsonb;g jsonb;r jsonb;wo jsonb;x jsonb;n jsonb;v jsonb;ref jsonb;k text;begin
 if not private.context_keys(doc,array['definition']) or octet_length(doc::text)>1048576 or not private.context_keys(d-array['transfers','customized','customReason','tieDecisions','tieNotes','qualificationPools'],array['registrationIds','occurrenceRules','groupPhases','knockoutPhases','series']) or not private.regulation_ids(d->'registrationIds',1000) then return false;end if;
 if d ? 'transfers' and d->'transfers'<>'null'::jsonb and coalesce(d->>'transfers','') not in('allowed','forbidden') then return false;end if;
 if not private.context_keys(d->'occurrenceRules',array['wo']) then return false;end if;
 wo:=d#>'{occurrenceRules,wo}';
 if wo<>'null'::jsonb then
  if not private.context_keys(wo,array['winnerLeaguePoints','loserLeaguePoints','score']) then return false;end if;
  for v in select value from jsonb_each(wo-'score') loop if v<>'null'::jsonb and not private.regulation_integer(v,-1000000,2147483647) then return false;end if;end loop;
  if wo->'score'<>'null'::jsonb then
   if not private.context_keys(wo->'score',array['winner','loser']) then return false;end if;
   for v in select value from jsonb_each(wo->'score') loop if v<>'null'::jsonb and not private.regulation_integer(v,-1000000,2147483647) then return false;end if;end loop;
  end if;
 end if;
 if jsonb_typeof(d->'groupPhases') is distinct from 'array' or jsonb_array_length(d->'groupPhases')>64 or jsonb_typeof(d->'knockoutPhases') is distinct from 'array' or jsonb_array_length(d->'knockoutPhases')>64 or jsonb_typeof(d->'series') is distinct from 'array' or jsonb_array_length(d->'series')>256 then return false;end if;
 for p in select value from jsonb_array_elements(d->'groupPhases') loop
  if not private.context_keys(p,array['phaseId','name','rules','groups']) or not private.regulation_uuid(p->'phaseId') or jsonb_typeof(p->'name') is distinct from 'string' or length(p->>'name')>100 then return false;end if;
  r:=p->'rules';
  if not private.context_keys(r-array['calculationPolicy','turns'],array['format','points','tieBreakers']) or r->>'format' is distinct from 'round_robin' or not private.context_keys(r->'points',array['win','loss']) then return false;end if;
  for v in select value from jsonb_each(r->'points') loop if v<>'null'::jsonb and not private.regulation_integer(v,-1000000,2147483647) then return false;end if;end loop;
  if r ? 'calculationPolicy' and r->>'calculationPolicy' is distinct from 'fiba-2026' then return false;end if;
  if r ? 'turns' and not private.regulation_integer(r->'turns',1,2) then return false;end if;
  if jsonb_typeof(r->'tieBreakers') is distinct from 'array' or jsonb_array_length(r->'tieBreakers')>6 or exists(select 1 from jsonb_array_elements(r->'tieBreakers') x where jsonb_typeof(x.value) is distinct from 'string' or x.value#>>'{}' not in('wins','point_difference','points_for','head_to_head_points','head_to_head_difference','head_to_head_for')) then return false;end if;
  if jsonb_typeof(p->'groups') is distinct from 'array' or jsonb_array_length(p->'groups')>1000 then return false;end if;
  for g in select value from jsonb_array_elements(p->'groups') loop
   if not private.context_keys(g,array['id','name','registrationIds','gameIds']) or not private.regulation_uuid(g->'id') or jsonb_typeof(g->'name') is distinct from 'string' or length(g->>'name')>100 or not private.regulation_ids(g->'registrationIds',1000) or not private.regulation_ids(g->'gameIds',10000) then return false;end if;
  end loop;
 end loop;
 for p in select value from jsonb_array_elements(d->'knockoutPhases') loop
  if not private.context_keys(p,array['id','name']) or not private.regulation_uuid(p->'id') or jsonb_typeof(p->'name') is distinct from 'string' or length(p->>'name')>100 then return false;end if;
 end loop;
 for n in select value from jsonb_array_elements(d->'series') loop
  if not private.context_keys(n,array['id','phaseId','name','format','home','away','games']) or not private.regulation_uuid(n->'id') or not private.regulation_uuid(n->'phaseId') or jsonb_typeof(n->'name') is distinct from 'string' or length(n->>'name')>100 or coalesce(n->>'format','') not in('single','two_leg','best_of_3','best_of_5','best_of_7') then return false;end if;
  for x in select q.side from(values(n->'home'),(n->'away')) q(side) loop
   ref:=x;
   foreach k in array array['registrationId','phaseId','groupId','seriesId','poolId'] loop if ref->>k='' then ref:=jsonb_set(ref,array[k],to_jsonb('00000000-0000-4000-8000-000000000001'::text));end if;end loop;
   if not private.regulation_reference(ref) then return false;end if;
  end loop;
  if jsonb_typeof(n->'games') is distinct from 'array' or jsonb_array_length(n->'games')>7 then return false;end if;
  for g in select value from jsonb_array_elements(n->'games') loop
   if not private.context_keys(g,array['slot','gameId']) or not private.regulation_integer(g->'slot',1,7) or not private.regulation_uuid(g->'gameId') then return false;end if;
  end loop;
 end loop;
 return private.valid_regulation_extras(d) and private.valid_qualification_pools(d);
exception when others then return false;
end$$;

-- Importação por texto: grafia única das posições ("Ala-armador", "Ala-pivô").
-- As formas sem hífen continuam aceitas para revisões já gravadas.
create or replace function private.valid_import_data(p jsonb,p_ready boolean default false) returns boolean language plpgsql immutable set search_path='' as $$
declare k text;v jsonb;dt date;num numeric;
begin
 if not private.context_keys(p,array['name','jersey','nickname','birthDate','birthYear','positions','heightCm','weightKg','dominantHand','federationRegistration']) or jsonb_typeof(p->'name') is distinct from 'string' or length(p->>'name')>20000 or jsonb_typeof(p->'dominantHand') is distinct from 'string' or p->>'dominantHand' not in('left','right','both') or jsonb_typeof(p->'positions') is distinct from 'array' or jsonb_array_length(p->'positions')>20 then return false;end if;
 foreach k in array array['jersey','nickname','birthDate','federationRegistration'] loop
  if jsonb_typeof(p->k) not in('string','null') then return false;end if;
  if length(p->>k)>(case when k='nickname' then 20000 when k='federationRegistration' then 120 else 32 end) then return false;end if;
 end loop;
 foreach k in array array['birthYear','heightCm','weightKg'] loop
  if jsonb_typeof(p->k) not in('number','null') then return false;end if;
 end loop;
 if p->'birthYear'<>'null'::jsonb and (p->>'birthYear') !~ '^-?[0-9]+$' then return false;end if;
 for v in select value from jsonb_array_elements(p->'positions') loop
  if jsonb_typeof(v)<>'string' or length(v#>>'{}')>80 then return false;end if;
 end loop;
 if not p_ready then return true;end if;
 if length(btrim(p->>'name')) not between 1 and 120 or length(p->>'nickname')>120 or (p->'jersey'<>'null'::jsonb and (p->>'jersey')!~'^(00|0|[1-9][0-9]?)$') or (p->'federationRegistration'<>'null'::jsonb and (p->>'federationRegistration')!~'^[0-9]{6}$') or jsonb_array_length(p->'positions')>2 then return false;end if;
 if exists(select 1 from jsonb_array_elements_text(p->'positions') x where x not in('Armador','Ala-armador','Ala','Ala-pivô','Pivô','Ala Armador','Ala Pivô')) then return false;end if;
 foreach k in array array['heightCm','weightKg'] loop if p->k<>'null'::jsonb then num:=(p->>k)::numeric;if num<=0 or num>1000 then return false;end if;end if;end loop;
 if p->'birthYear'<>'null'::jsonb and (p->>'birthYear')::integer not between 1 and 9999 then return false;end if;
 if p->'birthDate'<>'null'::jsonb then
  if (p->>'birthDate')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false;end if;
  dt:=(p->>'birthDate')::date;
  if p->'birthYear'<>'null'::jsonb and extract(year from dt)<>(p->>'birthYear')::integer then return false;end if;
 end if;
 return true;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then return false;
end$$;

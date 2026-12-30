-- The format as a sequence of phases (groups, league, knockout, double elimination).
-- Documents saved before keep their fields and stay valid without phases.

create function private.valid_competition_phases(v jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare p jsonb;s jsonb;k text;f jsonb;n integer:=0;seen text[]:='{}';taken text[]:='{}';begin
 if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) not between 1 and 16 then return false;end if;
 for p in select value from jsonb_array_elements(v) loop
  n:=n+1;s:=p->'source';
  if not private.context_keys(p-'manualOrder',array['id','type','name','source','teams','groups','advance','best','turns','formats','until','thirdPlace','crossed']) then return false;end if;
  if jsonb_typeof(p->'id') is distinct from 'string' or p->>'id' !~ '^[a-z0-9-]{1,40}$' or p->>'id'=any(seen) or p->'type' not in('"league"','"groups"','"knockout"','"double"') then return false;end if;
  if jsonb_typeof(p->'name') is distinct from 'string' or length(p->>'name')>60 or p->>'name' ~ '[[:cntrl:]]' then return false;end if;
  -- Only the first phase is played by the registered teams; the others by a previous phase.
  if (n=1)<>(s='null'::jsonb) then return false;end if;
  if n>1 then
   if not private.context_keys(s,array['phase','who']) or jsonb_typeof(s->'phase') is distinct from 'string' or not (s->>'phase'=any(seen)) or s->'who' not in('"qualified"','"rest"','"winners"','"losers"') or (s->>'phase')||':'||(s->>'who')=any(taken) or p->'teams'<>'null'::jsonb then return false;end if;
   taken:=taken||((s->>'phase')||':'||(s->>'who'));
  elsif p->'teams'<>'null'::jsonb then
   if jsonb_typeof(p->'teams') is distinct from 'array' or jsonb_array_length(p->'teams')>32 or exists(select 1 from jsonb_array_elements(p->'teams') g where jsonb_typeof(g.value) is distinct from 'array') then return false;end if;
   if not private.regulation_ids((select coalesce(jsonb_agg(t.value),'[]') from jsonb_array_elements(p->'teams') g cross join lateral jsonb_array_elements(g.value) t),1000) then return false;end if;
  end if;
  if not private.regulation_integer(p->'groups',1,32) or not private.regulation_integer(p->'advance',0,1000) or not private.regulation_integer(p->'best',0,32) or not private.regulation_integer(p->'turns',1,2) or not private.regulation_integer(p->'until',0,6) or jsonb_typeof(p->'thirdPlace') is distinct from 'boolean' or jsonb_typeof(p->'crossed') is distinct from 'boolean' or jsonb_typeof(p->'formats') is distinct from 'object' then return false;end if;
  for k,f in select * from jsonb_each(p->'formats') loop if k not in('2','4','8','16','32','64','bracket','final') or f not in('"single"','"two_leg"','"best_of_3"','"best_of_5"','"best_of_7"') then return false;end if;end loop;
  if p ? 'manualOrder' and not private.regulation_ids(p->'manualOrder',1000) then return false;end if;
  seen:=seen||(p->>'id');
 end loop;
 return true;
exception when others then return false;end$$;
revoke all on function private.valid_competition_phases(jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.valid_competition_setup(d jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare x jsonb;r jsonb;k text;v jsonb;begin
 if d ? 'transfers' and (d->'transfers' not in('null'::jsonb,'"allowed"'::jsonb,'"forbidden"'::jsonb)) then return false;end if;
 if d ? 'phases' and not private.valid_competition_phases(d->'phases') then return false;end if;
 if not private.context_keys(d-array['transfers','phases'],array['schemaVersion','mode','groupCount','turns','directPerGroup','extras','comparison','knockoutSize','seriesFormat','roundFormats','groupNames','memberships','assignments','manualOrder','manualEntrants','rules','occurrenceRules','tieDecisions','tieNotes','customDefinition']) or octet_length(d::text)>1048576 or d->>'schemaVersion' is distinct from 'competition-setup-v1' or coalesce(d->>'mode','') not in('standard','custom') then return false;end if;
 if not private.regulation_integer(d->'groupCount',0,32) or not private.regulation_integer(d->'turns',1,2) or not private.regulation_integer(d->'directPerGroup',0,1000) or not private.regulation_integer(d->'knockoutSize',0,64) or (d->>'knockoutSize')::int not in(0,2,4,8,16,32,64) then return false;end if;
 if coalesce(d->>'seriesFormat','') not in('single','two_leg','best_of_3','best_of_5','best_of_7') or jsonb_typeof(d->'roundFormats') is distinct from 'object' or jsonb_typeof(d->'memberships') is distinct from 'object' or jsonb_typeof(d->'manualEntrants') is distinct from 'object' then return false;end if;
 for k,v in select * from jsonb_each(d->'roundFormats') loop if k not in('2','4','8','16','32','64') or jsonb_typeof(v) is distinct from 'string' or v#>>'{}' not in('single','two_leg','best_of_3','best_of_5','best_of_7') then return false;end if;end loop;
 if (select count(*) from jsonb_each(d->'memberships'))>1000 or (select count(*) from jsonb_each(d->'manualEntrants'))>256 then return false;end if;
 for k,v in select * from jsonb_each(d->'memberships') loop if not private.regulation_uuid(to_jsonb(k)) or (v<>'null'::jsonb and not private.regulation_integer(v,0,31)) then return false;end if;end loop;
 for k,v in select * from jsonb_each(d->'manualEntrants') loop if not private.regulation_uuid(to_jsonb(k)) or not private.context_keys(v,array['home','away']) then return false;end if;for x in select value from jsonb_each(v) loop if x<>'null'::jsonb and not private.regulation_uuid(x) then return false;end if;end loop;end loop;
 if jsonb_typeof(d->'extras') is distinct from 'array' or jsonb_array_length(d->'extras')>32 or jsonb_typeof(d->'groupNames') is distinct from 'array' or jsonb_array_length(d->'groupNames')>32 or jsonb_typeof(d->'assignments') is distinct from 'array' or jsonb_array_length(d->'assignments')>10000 or jsonb_typeof(d->'manualOrder') is distinct from 'array' or jsonb_array_length(d->'manualOrder')>1000 then return false;end if;
 if exists(select 1 from jsonb_array_elements(d->'manualOrder') r where r.value<>'null'::jsonb and not private.regulation_uuid(r.value)) or (select count(distinct value) from jsonb_array_elements(d->'manualOrder') where value<>'null'::jsonb)<>(select count(*) from jsonb_array_elements(d->'manualOrder') where value<>'null'::jsonb) then return false;end if;
 for x in select value from jsonb_array_elements(d->'extras') loop if not private.context_keys(x,array['position','count']) or not private.regulation_integer(x->'position',1,1000) or not private.regulation_integer(x->'count',1,1000) then return false;end if;end loop;
 for x in select value from jsonb_array_elements(d->'groupNames') loop if jsonb_typeof(x) is distinct from 'string' or length(btrim(x#>>'{}')) not between 1 and 100 then return false;end if;end loop;
 if jsonb_typeof(d->'comparison') is distinct from 'array' or jsonb_array_length(d->'comparison') not between 1 and 8 or (select count(distinct value) from jsonb_array_elements(d->'comparison'))<>jsonb_array_length(d->'comparison') then return false;end if;
 for x in select value from jsonb_array_elements(d->'comparison') loop if jsonb_typeof(x) is distinct from 'string' or x#>>'{}' not in('league_points_per_game','difference_per_game','points_for_per_game','wins_per_game','league_points','difference','points_for','wins') then return false;end if;end loop;
 for x in select value from jsonb_array_elements(d->'assignments') loop
  if not private.regulation_uuid(x->'gameId') then return false;end if;
  if x->>'kind'='unassigned' then if not private.context_keys(x,array['gameId','kind']) then return false;end if;
  elsif x->>'kind'='group' then if not private.context_keys(x,array['gameId','kind','groupId']) or not private.regulation_uuid(x->'groupId') then return false;end if;
  elsif x->>'kind'='series' then if not private.context_keys(x,array['gameId','kind','seriesId','slot']) or not private.regulation_uuid(x->'seriesId') or not private.regulation_integer(x->'slot',1,7) then return false;end if;
  else return false;end if;
 end loop;
 if (select count(distinct value->>'gameId') from jsonb_array_elements(d->'assignments'))<>jsonb_array_length(d->'assignments') then return false;end if;
 -- Reuse the bounded rendering validator for sporting rule fields; no completeness gate.
 r:=jsonb_build_object('registrationIds','[]'::jsonb,'occurrenceRules',d->'occurrenceRules','groupPhases',jsonb_build_array(jsonb_build_object('phaseId','00000000-0000-4000-8000-000000000001','name','Rules','rules',d->'rules','groups','[]'::jsonb)),'knockoutPhases','[]'::jsonb,'series','[]'::jsonb);
 if not private.valid_regulation_definition(r) then return false;end if;
 if not private.regulation_integer(d#>'{rules,points,win}',-1000000,1000000) or not private.regulation_integer(d#>'{rules,points,loss}',-1000000,1000000) then return false;end if;
 if d->'customDefinition'<>'null'::jsonb and not private.valid_regulation_definition(d->'customDefinition') then return false;end if;
 if jsonb_typeof(d->'tieDecisions') is distinct from 'array' or jsonb_array_length(d->'tieDecisions')>1000 or jsonb_typeof(d->'tieNotes') is distinct from 'array' or jsonb_array_length(d->'tieNotes')>1000 then return false;end if;
 for x in select value from jsonb_array_elements(d->'tieDecisions') loop
  if not private.context_keys(x,array['id','phaseId','groupId','order','basis']) or not private.regulation_uuid(x->'id') or not private.regulation_uuid(x->'phaseId') or not private.regulation_uuid(x->'groupId') or not private.regulation_ids(x->'order',1000) or jsonb_array_length(x->'order')<2 or jsonb_typeof(x->'basis') is distinct from 'string' or length(x->>'basis') not between 1 and 1048576 then return false;end if;
  if not exists(select 1 from jsonb_array_elements(d->'tieNotes') n where n.value->>'id'=x->>'id' and jsonb_typeof(n.value->'comment')='string' and length(btrim(n.value->>'comment')) between 1 and 2000) then return false;end if;
 end loop;
 for x in select value from jsonb_array_elements(d->'tieNotes') loop if not private.context_keys(x-array['actorId','decidedAt'],array['id','comment']) or not private.regulation_uuid(x->'id') or jsonb_typeof(x->'comment') is distinct from 'string' or length(btrim(x->>'comment')) not between 1 and 2000 or not exists(select 1 from jsonb_array_elements(d->'tieDecisions') n where n.value->>'id'=x->>'id') then return false;end if;end loop;
 return true;
exception when others then return false;end$function$;

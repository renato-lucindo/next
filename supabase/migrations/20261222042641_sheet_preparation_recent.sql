-- Return the team's saved sheets of the dispute (closest first, at most 40), so
-- the admin can suggest the most used lineup as well as the last one.
-- 'previous' stays as the closest sheet for clients that only read it.
CREATE OR REPLACE FUNCTION private.get_game_sheet_preparation(p_game_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g public.games%rowtype; reg uuid; s text; recent_games uuid[];
 one jsonb; recent jsonb; candidates jsonb; coaches jsonb; jerseys jsonb; saved_regs jsonb; result jsonb;
begin
 if not private.has_panel_read_access() then raise sqlstate 'PT403' using message='admin_required'; end if;
 select * into g from public.games where id=p_game_id;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 select coalesce(jsonb_object_agg(e.person_id::text,a.federation_registration),'{}'::jsonb)
 into saved_regs
 from public.game_sheet_entries e
 join private.athletes a on a.person_id=e.person_id
 where e.game_id=g.id and nullif(a.federation_registration,'') is not null;
 result:=jsonb_build_object('gameId',g.id,'gameVersion',g.version,'sides','{}'::jsonb,'federationRegistrations',saved_regs);
 foreach s in array array['home','away'] loop
  reg:=case when s='home' then g.home_registration_id else g.away_registration_id end;
  if (select count(*) from public.roster_entries where registration_id=reg and ended_at is null)>2000 or
     (select count(*) from public.staff_entries where registration_id=reg and ended_at is null)>200 then
   raise sqlstate 'PT413' using message='preparation_context_limit';end if;
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,
   'registrationId',r.registration_id,
   'personId',r.person_id,
   'jersey',r.jersey,
   'federationRegistration',a.federation_registration,
   'person',jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname)
  ) order by r.jersey::integer nulls last,length(r.jersey),p.name,r.id),'[]'::jsonb)
  into candidates
  from public.roster_entries r
  join public.persons p on p.id=r.person_id
  left join private.athletes a on a.person_id=p.id
  where r.registration_id=reg and r.dispute_id=g.dispute_id and r.ended_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',se.id,'personId',se.person_id,'role',se.role,
   'person',jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname)) order by se.role,p.name,se.id),'[]'::jsonb)
  into coaches from public.staff_entries se join public.persons p on p.id=se.person_id where se.registration_id=reg and se.dispute_id=g.dispute_id and se.ended_at is null;
  recent_games:=array(select past.id
  from public.games past
  join public.game_sheets sh on sh.game_id=past.id
  where past.id<>g.id
   and past.dispute_id=g.dispute_id
   and reg in(past.home_registration_id,past.away_registration_id)
   and exists(select 1 from public.game_sheet_entries e where e.game_id=past.id and e.registration_id=reg)
  order by
   case when g.scheduled_date is not null and past.scheduled_date is not null then 0 else 1 end,
   case when g.scheduled_date is not null and past.scheduled_date is not null then abs(past.scheduled_date-g.scheduled_date) end asc nulls last,
   case
    when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date<g.scheduled_date then 0
    when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date=g.scheduled_date and (g.scheduled_time is null or past.scheduled_time is null or past.scheduled_time<=g.scheduled_time) then 0
    else 1
   end,
   case when g.scheduled_date is not null and past.scheduled_date=g.scheduled_date and g.scheduled_time is not null and past.scheduled_time is not null then abs(extract(epoch from (past.scheduled_time-g.scheduled_time))) end asc nulls last,
   case when g.scheduled_date is null then past.scheduled_date end desc nulls last,
   case when g.scheduled_date is null then past.scheduled_time end desc nulls last,
   sh.saved_at desc,
   past.id
  limit 40);
  select coalesce(jsonb_agg(jsonb_build_object('gameId',past.id,'version',sh.version,'date',past.scheduled_date,'time',to_char(past.scheduled_time,'HH24:MI'),'savedAt',sh.saved_at,
    'players',coalesce((select jsonb_agg(jsonb_build_object('personId',e.person_id,'jersey',e.jersey,'starter',(p->>'starter')::boolean) order by e.ordinal)
      from public.game_sheet_entries e cross join lateral jsonb_array_elements(sh.document->'participants') p
      where e.game_id=past.id and e.registration_id=reg and p->>'rosterEntryId'=e.roster_entry_id::text),'[]'::jsonb),
    'captainPersonId',(select e.person_id from public.game_sheet_entries e where e.game_id=past.id and e.registration_id=reg and e.roster_entry_id::text=st.staff->>'captainRosterEntryId'),
    'coachPersonId',(select se.person_id from public.staff_entries se where se.registration_id=reg and se.id::text=st.staff->>'coachStaffEntryId'),
    'assistantPersonId',(select se.person_id from public.staff_entries se where se.registration_id=reg and se.id::text=st.staff->>'assistantStaffEntryId')) order by ids.position),'[]'::jsonb)
  into recent
  from unnest(recent_games) with ordinality ids(id,position)
  join public.games past on past.id=ids.id
  join public.game_sheets sh on sh.game_id=past.id
  cross join lateral (select sh.document->'staff'->(case when past.home_registration_id=reg then 'home' else 'away' end) staff) st;
  with last as(
   select distinct on(e.person_id) e.person_id,e.jersey
   from public.game_sheet_entries e
   join public.games past on past.id=e.game_id
   join public.game_sheets sh on sh.game_id=past.id
   where e.registration_id=reg
    and past.dispute_id=g.dispute_id
    and past.id<>g.id
   order by
    e.person_id,
    case when g.scheduled_date is not null and past.scheduled_date is not null then 0 else 1 end,
    case when g.scheduled_date is not null and past.scheduled_date is not null then abs(past.scheduled_date-g.scheduled_date) end asc nulls last,
    case
     when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date<g.scheduled_date then 0
     when g.scheduled_date is not null and past.scheduled_date is not null and past.scheduled_date=g.scheduled_date and (g.scheduled_time is null or past.scheduled_time is null or past.scheduled_time<=g.scheduled_time) then 0
     else 1
    end,
    case when g.scheduled_date is not null and past.scheduled_date=g.scheduled_date and g.scheduled_time is not null and past.scheduled_time is not null then abs(extract(epoch from (past.scheduled_time-g.scheduled_time))) end asc nulls last,
    case when g.scheduled_date is null then past.scheduled_date end desc nulls last,
    case when g.scheduled_date is null then past.scheduled_time end desc nulls last,
    sh.saved_at desc,
    past.id
  ) select coalesce(jsonb_object_agg(r.id::text,last.jersey),'{}'::jsonb) into jerseys
   from public.roster_entries r join last on last.person_id=r.person_id where r.registration_id=reg and r.ended_at is null;
  one:=jsonb_build_object('registrationId',reg,'roster',candidates,'staff',coaches,'previous',recent->0,'recent',recent,'lastJerseys',jerseys);
  result:=jsonb_set(result,array['sides',s],one);
 end loop;
 if octet_length(result::text)>4194304 then raise sqlstate 'PT413' using message='preparation_context_limit';end if;
 return result;
end$function$
;

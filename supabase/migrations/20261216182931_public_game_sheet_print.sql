-- Public printable scoresheet (PDF) for published games.
-- The payload is shared with the administrative function; the public one only
-- answers for games visible on the public site whose published version came
-- from the current scoresheet, so the PDF never shows unpublished edits.
create function private.game_sheet_print_payload(gid uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare sheet jsonb;
begin
 sheet:=public.get_game_sheet(gid);
 if sheet is null then return null; end if;
 return (
  select jsonb_build_object(
   'gameId',g.id,
   'organizer',case when o.id is null or o.kind='system' then null
     else jsonb_build_object('name',o.name,'abbreviation',o.abbreviation) end,
   'championship',c.name,
   'seasonYear',s.year,
   'dispute',jsonb_build_object('gender',d.gender,'category',d.category,'division',d.division),
   'game',jsonb_build_object(
     'date',g.scheduled_date,
     'time',to_char(g.scheduled_time,'HH24:MI'),
     'venue',g.venue,
     'number',g.game_number,
     'startedAt',to_char(g.started_at,'YYYY-MM-DD"T"HH24:MI'),
     'endedAt',to_char(g.ended_at,'YYYY-MM-DD"T"HH24:MI')),
   'home',jsonb_build_object('name',coalesce(nullif(hr.name,''),ht.name)),
   'away',jsonb_build_object('name',coalesce(nullif(ar.name,''),at.name)),
   'sheet',sheet,
   'federationRegistrations',coalesce((
     select jsonb_object_agg(e.person_id,a.federation_registration)
     from public.game_sheet_entries e
     join private.athletes a on a.person_id=e.person_id
     where e.game_id=g.id and nullif(a.federation_registration,'') is not null),'{}'::jsonb),
   'officials',coalesce((
     select jsonb_object_agg(case when x.role='crewchief' then 'referee' else x.role end,x.name_snapshot)
     from private.game_official_assignments x
     where x.game_id=g.id and x.role in ('referee','crewchief','umpire1','umpire2','scorer','timer','shotClock')),'{}'::jsonb))
  from public.games g
  join public.disputes d on d.id=g.dispute_id
  join public.seasons s on s.id=d.season_id
  join public.championships c on c.id=s.championship_id
  left join private.competition_organizers o on o.id=c.organizer_id
  join public.registrations hr on hr.id=g.home_registration_id
  join public.teams ht on ht.id=hr.team_id
  join public.registrations ar on ar.id=g.away_registration_id
  join public.teams at on at.id=ar.team_id
  where g.id=gid
 );
end$$;
revoke all on function private.game_sheet_print_payload(uuid) from public,anon,authenticated,service_role;

create or replace function private.get_game_sheet_print(gid uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.admin_access where user_id=auth.uid() and enabled) then
  raise sqlstate 'PT403' using message='forbidden';
 end if;
 return private.game_sheet_print_payload(gid);
end$$;

create function private.get_public_game_sheet_print(gid uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare published integer; current_version integer;
begin
 if public.get_public_game_detail(gid) is null then return null; end if;
 select case when v.source_kind='sheet' then v.source_version else (
   select s.source_version from private.game_publication_secondary_sources s
   where s.game_id=v.game_id and s.version=v.version and s.source_kind='sheet') end
 into published
 from public.published_games p
 join private.game_publication_versions v on v.game_id=p.game_id and v.version=p.version
 where p.game_id=gid;
 select version into current_version from public.game_sheets where game_id=gid;
 if published is null or current_version is distinct from published then return null; end if;
 return private.game_sheet_print_payload(gid);
end$$;
create function public.get_public_game_sheet_print(p_game_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select private.get_public_game_sheet_print(p_game_id)$$;
revoke all on function private.get_public_game_sheet_print(uuid),public.get_public_game_sheet_print(uuid) from public,anon,authenticated,service_role;
grant execute on function private.get_public_game_sheet_print(uuid),public.get_public_game_sheet_print(uuid) to anon,authenticated;

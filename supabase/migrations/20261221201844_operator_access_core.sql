-- Scoped panel operators (`game_operator`), separate from full `admin_access`.
-- Keeps `admin_access` fail-closed for all admin-only operations while allowing
-- `game_operator` to read competition data, create new athletes/roster links
-- (without editing existing ones), create/edit open games (preserving teams and
-- round/stage on pre-existing games while allowing home/away swap), launch and
-- publish scoresheets or W.O., and correct games they published themselves
-- within 24 hours of first publication/decision.

create table public.operator_access (
  user_id uuid primary key references auth.users (id) on delete restrict,
  role text not null default 'game_operator' check (role in ('game_operator')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.operator_access enable row level security;
revoke all on public.operator_access from public, anon, authenticated, service_role;
grant select (user_id, role, enabled) on public.operator_access to authenticated;

create policy operator_reads_own_enabled_access
on public.operator_access for select to authenticated
using (enabled and user_id = (select auth.uid()));

comment on table public.operator_access is
  'Scoped panel operators, separate from full admin_access. Managed via trusted operational SQL only.';

create table private.entity_creators (
  kind text not null check (kind in ('person', 'game')),
  entity_id uuid not null,
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, entity_id)
);

alter table private.entity_creators enable row level security;
revoke all on private.entity_creators from public, anon, authenticated, service_role;

create policy deny_direct_access
on private.entity_creators as restrictive for all to public
using (false) with check (false);

create or replace function private.has_panel_read_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_access a
    where a.user_id = (select auth.uid()) and a.enabled
  ) or exists (
    select 1 from public.operator_access o
    where o.user_id = (select auth.uid()) and o.role = 'game_operator' and o.enabled
  );
$$;

create or replace function private.require_panel_actor_role(p_actor uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_actor is null then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;
  perform 1 from public.admin_access a where a.user_id = p_actor and a.enabled for share;
  if found then
    return 'admin';
  end if;
  perform 1 from public.operator_access o
  where o.user_id = p_actor and o.role = 'game_operator' and o.enabled
  for share;
  if found then
    return 'game_operator';
  end if;
  raise sqlstate 'PT403' using message = 'forbidden';
end;
$$;

create or replace function private.game_operator_access(p_game_id uuid, p_actor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g public.games%rowtype;
  created_by_actor boolean;
  pub_count integer;
  pub_other_author boolean;
  first_pub_at timestamptz;
  occ_other_author boolean;
  occ_has_admin_decision boolean;
  first_wo_at timestamptz;
  head_effect jsonb;
  first_at timestamptz;
  deadline timestamptz;
begin
  if p_actor is null then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;
  if exists (select 1 from public.admin_access a where a.user_id = p_actor and a.enabled) then
    return jsonb_build_object(
      'canEdit', true,
      'canEditMatchup', true,
      'lockedReason', null,
      'editableUntil', null
    );
  end if;
  if not exists (
    select 1 from public.operator_access o
    where o.user_id = p_actor and o.role = 'game_operator' and o.enabled
  ) then
    raise sqlstate 'PT403' using message = 'forbidden';
  end if;

  select * into g from public.games where id = p_game_id;
  if not found then
    raise sqlstate 'PT404' using message = 'game_not_found';
  end if;

  select exists (
    select 1 from private.entity_creators ec
    where ec.kind = 'game' and ec.entity_id = p_game_id and ec.actor_id = p_actor
  ) into created_by_actor;

  select
    count(*)::integer,
    coalesce(bool_or(v.published_by is distinct from p_actor), false),
    min(v.published_at)
  into pub_count, pub_other_author, first_pub_at
  from private.game_publication_versions v
  where v.game_id = p_game_id;

  select v.effect into head_effect
  from private.game_occurrence_records r
  join private.game_occurrence_heads h on h.id = r.id
  join private.game_occurrence_versions v on v.id = h.id and v.version = h.version
  where r.game_id = p_game_id;

  select
    coalesce(bool_or(v.saved_by is distinct from p_actor), false),
    coalesce(bool_or(v.effect is not null and v.effect ->> 'kind' is distinct from 'wo'), false),
    min(v.saved_at) filter (where v.effect is not null)
  into occ_other_author, occ_has_admin_decision, first_wo_at
  from private.game_occurrence_versions v
  where v.game_id = p_game_id;

  if g.state = 'scheduled' and coalesce(pub_count, 0) = 0 and head_effect is null then
    return jsonb_build_object(
      'canEdit', true,
      'canEditMatchup', created_by_actor,
      'lockedReason', null,
      'editableUntil', null
    );
  end if;

  if occ_has_admin_decision then
    return jsonb_build_object(
      'canEdit', false,
      'canEditMatchup', false,
      'lockedReason', 'admin_decision',
      'editableUntil', null
    );
  end if;

  if pub_other_author or (head_effect is not null and occ_other_author)
     or (coalesce(pub_count, 0) = 0 and head_effect is null) then
    return jsonb_build_object(
      'canEdit', false,
      'canEditMatchup', false,
      'lockedReason', 'other_author',
      'editableUntil', null
    );
  end if;

  first_at := least(first_pub_at, case when head_effect is not null then first_wo_at else null end);
  if first_at is null then
    return jsonb_build_object(
      'canEdit', false,
      'canEditMatchup', false,
      'lockedReason', 'other_author',
      'editableUntil', null
    );
  end if;

  deadline := first_at + interval '24 hours';
  if clock_timestamp() <= deadline then
    return jsonb_build_object(
      'canEdit', true,
      'canEditMatchup', false,
      'lockedReason', null,
      'editableUntil', deadline
    );
  end if;

  return jsonb_build_object(
    'canEdit', false,
    'canEditMatchup', false,
    'lockedReason', 'window_expired',
    'editableUntil', deadline
  );
end;
$$;

create or replace function public.get_game_edit_access(p_game_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.game_operator_access(p_game_id, auth.uid());
$$;

revoke all on function
  private.has_panel_read_access(),
  private.require_panel_actor_role(uuid),
  private.game_operator_access(uuid, uuid),
  public.get_game_edit_access(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  private.has_panel_read_access(),
  private.game_operator_access(uuid, uuid),
  public.get_game_edit_access(uuid)
to authenticated;

-- Update SELECT RLS policies on operational tables (PDF and text_reviews remain admin-only).
drop policy admin_reads_championships on public.championships;
create policy admin_reads_championships on public.championships
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_seasons on public.seasons;
create policy admin_reads_seasons on public.seasons
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_disputes on public.disputes;
create policy admin_reads_disputes on public.disputes
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_teams on public.teams;
create policy admin_reads_teams on public.teams
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_registrations on public.registrations;
create policy admin_reads_registrations on public.registrations
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_persons on public.persons;
create policy admin_reads_persons on public.persons
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_athletes on private.athletes;
create policy admin_reads_athletes on private.athletes
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_coaches on public.coaches;
create policy admin_reads_coaches on public.coaches
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_roster on public.roster_entries;
create policy admin_reads_roster on public.roster_entries
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_staff on public.staff_entries;
create policy admin_reads_staff on public.staff_entries
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_games on public.games;
create policy admin_reads_games on public.games
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_game_sheets on public.game_sheets;
create policy admin_reads_game_sheets on public.game_sheets
for select to authenticated using ((select private.has_panel_read_access()));

drop policy admin_reads_game_sheet_entries on public.game_sheet_entries;
create policy admin_reads_game_sheet_entries on public.game_sheet_entries
for select to authenticated using ((select private.has_panel_read_access()));

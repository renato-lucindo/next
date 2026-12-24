-- Public list of the championships of one organizer that have at least one visible dispute.
-- Lets a federation site (e.g. FECABA) show its new championships without a hard-coded list.
-- Exposes only championship ids; the organizer id is the one the caller already knows.
create function private.list_public_organizer_championships(oid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('championshipId', c.id) order by c.id), '[]'::jsonb)
  from public.championships c
  where c.organizer_id = oid
    and exists (
      select from public.seasons s join public.disputes d on d.season_id = s.id
      where s.championship_id = c.id and private.dispute_is_visible(d.id)
    )
$$;
revoke all on function private.list_public_organizer_championships(uuid) from public, anon, authenticated, service_role;

create function public.list_public_organizer_championships(p_organizer_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select private.list_public_organizer_championships(p_organizer_id)
$$;
revoke all on function public.list_public_organizer_championships(uuid) from public;
grant execute on function public.list_public_organizer_championships(uuid) to anon, authenticated;

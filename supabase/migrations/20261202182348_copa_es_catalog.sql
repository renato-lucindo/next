-- Additive reference catalogue, separate from pending team operations.
create table public.es_catalog (
 owner_id uuid primary key references auth.users(id),
 data jsonb not null,
 updated_at timestamptz not null default now()
);
alter table public.es_catalog enable row level security;
create policy es_catalog_owner on public.es_catalog for all to authenticated
 using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
revoke all on public.es_catalog from anon;
grant select,insert,update,delete on public.es_catalog to authenticated;

insert into public.es_catalog(owner_id,data)
 select a.user_id,jsonb_build_object(
  'categories',(select jsonb_agg(jsonb_build_object('id',d.id,'competitionId',c.id,'competitionName',c.name,'seasonId',s.id,'year',s.year,'name',d.category,'gender',d.gender,'division',d.division) order by s.year desc,d.category,d.gender,d.division)
    from public.championships c join public.seasons s on s.championship_id=c.id join public.disputes d on d.season_id=s.id where c.id='72b53379-5f71-44b3-aeaf-0757dfe202d9'),
  'teamNames',(select jsonb_object_agg(t.id::text,t.name) from public.teams t where exists(select 1 from public.registrations r join public.disputes d on d.id=r.dispute_id join public.seasons s on s.id=d.season_id where r.team_id=t.id and s.championship_id='72b53379-5f71-44b3-aeaf-0757dfe202d9'))
 ) from public.admin_access a where a.enabled
 on conflict(owner_id) do update set data=excluded.data,updated_at=now();

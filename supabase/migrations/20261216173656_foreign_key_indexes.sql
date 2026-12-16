-- Cobertura das chaves estrangeiras apontadas pelo advisor de desempenho.
-- As duas FKs compostas de public.published_games ficam sem índice próprio:
-- game_id é a chave primária e já resolve as buscas pelo lado referenciado.
create index competition_administration_audit_actor on private.competition_administration_audit(actor_id);
create index competition_administration_audit_dispute on private.competition_administration_audit(dispute_id);
create index competition_administration_commands_actor on private.competition_administration_commands(actor_id);
create index competition_commands_actor on private.competition_commands(actor_id);
create index person_commands_actor on private.person_commands(actor_id);
create index public_standings_heads_dispute_version on private.public_standings_heads(dispute_id,version);
create index roster_commands_actor on private.roster_commands(actor_id);
create index staff_commands_actor on private.staff_commands(actor_id);
create index statistics_phase_commands_dispute on private.statistics_phase_commands(dispute_id);
create index team_commands_actor on private.team_commands(actor_id);
create index roster_entries_registration_dispute on public.roster_entries(registration_id,dispute_id);
create index staff_entries_person on public.staff_entries(person_id);
create index staff_entries_registration_dispute on public.staff_entries(registration_id,dispute_id);
-- e-súmula: as FKs compostas (pai, dono) substituem os índices só de pai.
create index es_event_revisions_match_owner on public.es_event_revisions(match_id,owner_id);
create index es_events_match_owner on public.es_events(match_id,owner_id);
create index es_match_teams_match_owner on public.es_match_teams(match_id,owner_id);
create index es_participants_match_owner on public.es_participants(match_id,owner_id);
create index es_periods_match_owner on public.es_periods(match_id,owner_id);
create index es_players_team_owner on public.es_players(team_id,owner_id);
create index es_staff_team_owner on public.es_staff(team_id,owner_id);

-- Tabelas privadas com RLS ativo e nenhuma política: o efeito já era negar
-- tudo. Política explícita uniformiza com as demais tabelas privadas.
do $deny$
declare t text;
begin
 foreach t in array array['competition_administration_audit','competition_administration_commands',
  'competition_organizers','dispute_activity','dispute_administration','game_official_assignments',
  'game_officials','game_officiating_commands','game_venues'] loop
  execute format('create policy deny_direct_access on private.%I for all using (false) with check (false)',t);
 end loop;
end $deny$;

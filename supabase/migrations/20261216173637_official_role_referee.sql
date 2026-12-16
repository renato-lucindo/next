-- O CHECK de papel da arbitragem foi trocado no banco fora das migrations
-- ('referee' -> 'crewchief'), mas contrato TS, editor e funções continuam
-- usando 'referee'. Restaura o valor canônico e normaliza os registros.
alter table private.game_official_assignments drop constraint game_official_assignments_role_check;
update private.game_official_assignments set role='referee' where role='crewchief';
alter table private.game_official_assignments add constraint game_official_assignments_role_check
 check(role in('referee','umpire1','umpire2','scorer','timer','shotClock'));

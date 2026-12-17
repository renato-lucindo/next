-- Representante da partida (commissioner) como função opcional da arbitragem.
-- Compatível com clientes que ainda enviam/esperam só as seis funções antigas:
-- * o comando pode omitir "commissioner"; nesse caso o representante já gravado
--   é preservado (só as funções enviadas são substituídas);
-- * o snapshot do editor só inclui "commissioner" quando há representante.
-- A súmula impressa (admin e pública) passa a levar "commissioner" em officials.
-- A chave só aparece quando há representante, o que só o editor novo consegue
-- gravar; o PDF antigo (contrato .strict() sem a chave) não é afetado antes disso.
alter table private.game_official_assignments drop constraint game_official_assignments_role_check;
alter table private.game_official_assignments add constraint game_official_assignments_role_check
 check(role in('referee','umpire1','umpire2','scorer','timer','shotClock','commissioner'));

create or replace function private.valid_game_officiating(slots jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare role text;item jsonb;ids uuid[]:='{}';oid uuid;label text;
begin
 if not(private.context_keys(slots,array['referee','umpire1','umpire2','scorer','timer','shotClock'])
  or private.context_keys(slots,array['referee','umpire1','umpire2','scorer','timer','shotClock','commissioner'])) then return false;end if;
 foreach role in array array['referee','umpire1','umpire2','scorer','timer','shotClock','commissioner'] loop
  item:=slots->role;if item is null or item='null'::jsonb then continue;end if;
  if jsonb_typeof(item) is distinct from 'object' or not private.regulation_uuid(item->'id') then return false;end if;
  oid:=(item->>'id')::uuid;if oid=any(ids) then return false;end if;ids:=array_append(ids,oid);
  if item->>'kind'='existing' then
   if not private.context_keys(item,array['kind','id']) then return false;end if;
  elsif item->>'kind'='new' then
   if not private.context_keys(item,array['kind','id','name','confirmHomonym']) or jsonb_typeof(item->'name') is distinct from 'string' or jsonb_typeof(item->'confirmHomonym') is distinct from 'boolean' then return false;end if;
   label:=item->>'name';
   if length(label)>160 or label~'[[:cntrl:]]' or length(private.official_label(label))=0 then return false;end if;
  else return false;end if;
 end loop;
 return not((slots->'umpire1'<>'null'::jsonb and slots->'referee'='null'::jsonb) or(slots->'umpire2'<>'null'::jsonb and slots->'umpire1'='null'::jsonb) or(slots->'timer'<>'null'::jsonb and slots->'scorer'='null'::jsonb) or(slots->'shotClock'<>'null'::jsonb and slots->'timer'='null'::jsonb));
exception when invalid_text_representation or numeric_value_out_of_range then return false;
end$$;

-- Seis funções históricas sempre presentes; o representante só quando existe.
create function private.game_editor_officiating(gid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select private.game_officiating_snapshot(gid)||coalesce((
  select jsonb_build_object('commissioner',jsonb_build_object('id',official_id,'name',name_snapshot))
  from private.game_official_assignments where game_id=gid and role='commissioner'),'{}'::jsonb)
$$;
revoke all on function private.game_editor_officiating(uuid) from public,anon,authenticated,service_role;
create or replace function private.get_game_editor(gid uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb;
begin
 if not exists(select 1 from public.admin_access where user_id=auth.uid() and enabled) then raise sqlstate 'PT403' using message='forbidden';end if;
 g:=public.get_game(gid);if g is null then return null;end if;
 return jsonb_build_object('game',g,'officiating',private.game_editor_officiating(gid));
end$$;

create or replace function private.save_game_editor(c jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=auth.uid();cmd uuid;gid uuid;fn text;item jsonb;oid uuid;label text;key text;result jsonb;receipt private.game_officiating_commands%rowtype;
 sent text[];
begin
 perform 1 from public.admin_access where user_id=actor and enabled for share;
 if not found then raise sqlstate 'PT403' using message='forbidden';end if;
 if not private.context_keys(c,array['commandId','expectedVersion','game','officiating']) or octet_length(c::text)>8192 or not private.regulation_uuid(c->'commandId') or not private.valid_game_officiating(c->'officiating') then raise sqlstate 'PT400' using message='invalid_officiating';end if;
 cmd:=(c->>'commandId')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('game-command:'||cmd::text,0));
 select * into receipt from private.game_officiating_commands where command_id=cmd;
 if found then
  if receipt.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if receipt.payload<>c then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
  return receipt.result;
 end if;
 if exists(select 1 from private.game_commands where command_id=cmd) then raise sqlstate 'PT409' using message='idempotency_conflict';end if;
 -- Preserve the authoritative writer's command -> competition -> game lock order and all guards.
 result:=private.save_game(c-'officiating');gid:=(result->>'id')::uuid;
 -- Order all identities before names; cross-game UUID collisions cannot invert row insertion order.
 for oid in select (v->>'id')::uuid from jsonb_each(c->'officiating') e(k,v) where v<>'null'::jsonb order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended('official-identity:'||oid::text,0));
 end loop;
 -- Names are not identities. Ordered locks only serialize explicit homonym confirmation.
 for key in select distinct private.official_name_key(v->>'name') from jsonb_each(c->'officiating') e(k,v) where v->>'kind'='new' order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended('official-name:'||key,0));
 end loop;
 select array_agg(k) into sent from jsonb_object_keys(c->'officiating') k;
 foreach fn in array sent loop
  item:=c->'officiating'->fn;if item='null'::jsonb then continue;end if;
  oid:=(item->>'id')::uuid;
  if item->>'kind'='new' then
   label:=private.official_label(item->>'name');key:=private.official_name_key(label);
   if exists(select 1 from private.game_officials where id=oid) then raise sqlstate 'PT409' using message='official_identity_conflict';end if;
   if exists(select 1 from private.game_officials where name_key=key) and not(item->>'confirmHomonym')::boolean then raise sqlstate 'PT409' using message='official_homonym_confirmation_required';end if;
   insert into private.game_officials(id,name,name_key) values(oid,label,key);
  elsif not exists(select 1 from private.game_officials where id=oid) then raise sqlstate 'PT400' using message='invalid_official';end if;
 end loop;
 -- Only the roles present in the command are replaced; an older client that omits
 -- "commissioner" keeps the stored representative.
 delete from private.game_official_assignments where game_id=gid and role=any(sent);
 foreach fn in array sent loop
  item:=c->'officiating'->fn;if item='null'::jsonb then continue;end if;
  oid:=(item->>'id')::uuid;
  insert into private.game_official_assignments(game_id,role,official_id,name_snapshot)
  select gid,fn,id,name from private.game_officials where id=oid;
 end loop;
 insert into private.game_officiating_commands(command_id,actor_id,game_id,payload,result,officiating_snapshot)
 values(cmd,actor,gid,c,result,private.game_editor_officiating(gid));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_officiating';
end$$;

-- Súmula impressa: inclui o representante entre os oficiais.
create or replace function private.game_sheet_print_payload(gid uuid) returns jsonb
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
     where x.game_id=g.id and x.role in ('referee','crewchief','umpire1','umpire2','scorer','timer','shotClock','commissioner')),'{}'::jsonb))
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

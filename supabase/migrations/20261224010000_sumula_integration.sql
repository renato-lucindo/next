-- Official games received from the electronic scoresheet ("súmula"), a separate project.
-- It sends finished facts; this database never recomputes or edits them.
create table private.sumula_keys (
 hash text primary key check(hash~'^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),revoked_at timestamptz
);
create table private.sumula_games (
 game_id uuid primary key references public.games(id) on delete restrict,
 external_id uuid not null unique,version integer not null check(version>0),
 received_at timestamptz not null default clock_timestamp()
);
alter table private.sumula_keys enable row level security;
alter table private.sumula_games enable row level security;
revoke all on private.sumula_keys,private.sumula_games from public,anon,authenticated,service_role;
create policy deny_sumula_keys on private.sumula_keys as restrictive for all to public using(false) with check(false);
create policy deny_sumula_games on private.sumula_games as restrictive for all to public using(false) with check(false);

-- A third typed origin beside the manual sheet and the PDF. It has no panel author.
alter table private.publication_sources add column sumula_game_id uuid references private.sumula_games(game_id) on delete restrict;
create index publication_sources_sumula on private.publication_sources(sumula_game_id) where sumula_game_id is not null;
alter table private.publication_sources drop constraint publication_sources_kind_check;
alter table private.publication_sources drop constraint publication_sources_check;
alter table private.publication_sources add constraint publication_sources_kind_check check(kind in('sheet','pdf','sumula'));
alter table private.publication_sources add constraint publication_sources_check check(
 (kind='sheet' and id=sheet_game_id and sheet_game_id=bound_game_id and sheet_game_id is not null and pdf_source_id is null and sumula_game_id is null)
 or (kind='pdf' and id=pdf_source_id and pdf_source_id is not null and sheet_game_id is null and sumula_game_id is null)
 or (kind='sumula' and id=sumula_game_id and sumula_game_id=bound_game_id and sumula_game_id is not null and sheet_game_id is null and pdf_source_id is null));
alter table private.game_publication_versions drop constraint publication_version_source_kind;
alter table private.game_publication_versions add constraint publication_version_source_kind check(source_kind in('sheet','pdf','sumula'));
alter table private.game_publication_versions alter column published_by drop not null;
alter table private.game_publication_versions add constraint publication_version_author check(published_by is not null or source_kind='sumula');

create or replace function private.register_publication_source() returns trigger language plpgsql security invoker set search_path='' as $$
declare bound uuid;
begin
 insert into private.publication_sources(kind,id,bound_game_id,sheet_game_id,pdf_source_id,sumula_game_id)
 values(new.source_kind,new.source_id,new.game_id,
  case when new.source_kind='sheet' then new.source_id end,
  case when new.source_kind='pdf' then new.source_id end,
  case when new.source_kind='sumula' then new.source_id end) on conflict(kind,id) do nothing;
 select bound_game_id into bound from private.publication_sources where kind=new.source_kind and id=new.source_id;
 if bound is distinct from new.game_id then raise sqlstate 'PT409' using message='publication_source_game_locked';end if;
 return new;
end$$;

-- The panel cannot rewrite a game owned by the scoresheet; corrections arrive from there.
create function private.guard_sumula_game() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.sumula_games where game_id=new.game_id) then
  raise sqlstate 'PT409' using message='sumula_game_locked';end if;
 return new;
end$$;
create trigger sumula_game_sheet before insert or update on public.game_sheets for each row execute function private.guard_sumula_game();
create trigger sumula_game_publication before insert on private.game_publication_versions
 for each row when(new.source_kind<>'sumula') execute function private.guard_sumula_game();
revoke all on function private.register_publication_source(),private.guard_sumula_game() from public,anon,authenticated,service_role;

create function private.require_sumula(p_key text) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if p_key is null or not exists(select 1 from private.sumula_keys
  where hash=encode(sha256(convert_to(p_key,'UTF8')),'hex') and revoked_at is null) then
  raise sqlstate 'PT403' using message='forbidden';end if;
end$$;

create function private.sumula_staff(p jsonb,p_registration uuid) returns jsonb language sql stable security definer set search_path='' as $$
 -- An unknown coach keeps the name written on the sheet, without a person.
 select case when p is null or p='null'::jsonb then 'null'::jsonb else coalesce((
  select jsonb_build_object('id',q.id,'name',q.name,'nickname',q.nickname) from public.staff_entries s join public.persons q on q.id=s.person_id
  where s.registration_id=p_registration and (q.id::text=p->>'personId' or q.name_key=private.person_name_key(p->>'name'))
  order by q.id::text=p->>'personId' desc nulls last,s.ended_at is null desc,s.id limit 1),
  jsonb_build_object('id',null,'name',p->>'name','nickname',null)) end
$$;

create function private.receive_sumula_game(p jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 ext uuid:=(p->>'id')::uuid;ver integer:=(p->>'version')::integer;did uuid:=(p->>'disputeId')::uuid;
 hid uuid:=(p->>'homeRegistrationId')::uuid;aid uuid:=(p->>'awayRegistrationId')::uuid;
 gid uuid;root uuid;athlete_sex text;pv integer;now_at timestamptz;reg uuid;rid uuid;pid uuid;person jsonb;one jsonb;s text;
 g public.games%rowtype;known private.sumula_games%rowtype;people jsonb:='[]';staff jsonb:='{}';entries jsonb:='[]';payload jsonb;
begin
 select x.championship_id,case when d.gender='feminino' then 'female' else 'male' end into root,athlete_sex
 from public.disputes d join public.seasons x on x.id=d.season_id where d.id=did;
 if root is null or (select count(*) from public.registrations where dispute_id=did and id in(hid,aid))<>2 then
  raise sqlstate 'PT400' using message='sumula_context';end if;
 perform pg_advisory_xact_lock(hashtextextended('sumula-game:'||ext::text,0));
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 select * into known from private.sumula_games where external_id=ext for update;
 -- Resending the same version, or one that arrives late, changes nothing.
 if known.version>=ver then
  return jsonb_build_object('gameId',known.game_id,'version',known.version,'repeated',true);end if;
 gid:=coalesce(known.game_id,(p->>'baseGameId')::uuid,ext);
 perform pg_advisory_xact_lock(hashtextextended('game:'||gid::text,0));
 select * into g from public.games where id=gid for update;
 if (g.id is null and p->>'baseGameId' is not null) or g.dispute_id<>did then
  raise sqlstate 'PT400' using message='sumula_context';end if;
 select coalesce(max(version),0) into pv from public.published_games where game_id=gid;
 if known.game_id is null and pv>0 then raise sqlstate 'PT409' using message='sumula_already_published';end if;
 if exists(select 1 from private.game_occurrence_records r join private.game_occurrence_heads h on h.id=r.id
   join private.game_occurrence_versions v on v.id=h.id and v.version=h.version where r.game_id=gid and v.effect is not null) then
  raise sqlstate 'PT409' using message='sumula_decided';end if;
 now_at:=clock_timestamp();
 if g.id is null then
  insert into public.games(id,dispute_id,home_registration_id,away_registration_id,scheduled_date,scheduled_time,venue,game_number,stage_kind,round_number,knockout_stage)
  values(gid,did,hid,aid,(p->>'date')::date,(p->>'time')::time,p->>'venue',p->>'number',p->>'stageKind',(p->>'round')::integer,p->>'knockoutStage') returning * into g;
 else
  update public.games set home_registration_id=hid,away_registration_id=aid,scheduled_date=(p->>'date')::date,scheduled_time=(p->>'time')::time,
   venue=p->>'venue',game_number=p->>'number',version=g.version+1,saved_at=now_at where id=gid returning * into g;
 end if;

 for one in select value from jsonb_array_elements(p->'players') loop
  pid:=(one->>'personId')::uuid;reg:=case when one->>'side'='home' then hid else aid end;rid:=null;
  select jsonb_build_object('id',q.id,'name',q.name,'nickname',q.nickname) into person
  from public.persons q join private.athletes a on a.person_id=q.id where q.id=pid and a.sex=athlete_sex;
  if person is null then raise sqlstate 'PT400' using message='sumula_athlete_unknown',detail=one->>'jersey';end if;
  select id into rid from public.roster_entries where registration_id=reg and person_id=pid order by ended_at is null desc,started_at desc limit 1;
  if rid is null then
   -- Registrations are decided in the scoresheet: a new athlete enters the roster with the game.
   if exists(select 1 from public.roster_entries where dispute_id=did and person_id=pid) then
    raise sqlstate 'PT409' using message='sumula_athlete_other_team',detail=person->>'name';end if;
   if exists(select 1 from public.roster_entries where registration_id=reg and jersey=one->>'jersey' and ended_at is null) then
    raise sqlstate 'PT409' using message='sumula_jersey_taken',detail=person->>'name';end if;
   insert into public.roster_entries(id,registration_id,dispute_id,person_id,jersey) values(gen_random_uuid(),reg,did,pid,one->>'jersey') returning id into rid;
  end if;
  entries:=entries||jsonb_build_object('person',pid,'entry',rid,'registration',reg,'side',one->'side','jersey',one->'jersey');
  people:=people||(one-'personId'||jsonb_build_object('person',person,'registrationId',reg));
 end loop;
 foreach s in array array['home','away'] loop
  reg:=case when s='home' then hid else aid end;
  select value->'person' into person from jsonb_array_elements(people) where value->>'side'=s and (value->>'captain')::boolean;
  staff:=staff||jsonb_build_object(s,jsonb_build_object('captain',person,'captainIsCoach',p->'staff'->s->'coach'='null'::jsonb,
   'coach',case when p->'staff'->s->'coach'='null'::jsonb then person else private.sumula_staff(p->'staff'->s->'coach',reg) end,
   'assistant',private.sumula_staff(p->'staff'->s->'assistant',reg)));
 end loop;

 select jsonb_build_object('id',gid,'disputeId',did,'version',pv+1,'publishedAt',now_at,'gameVersion',g.version,'sheetUrl',p->'url',
 'context',jsonb_build_object('championshipId',c.id,'name',c.name,'seasonId',se.id,'year',se.year,'gender',di.gender,'category',di.category,'division',di.division),
 'game',jsonb_build_object('date',g.scheduled_date,'time',to_char(g.scheduled_time,'HH24:MI'),'timeZone','America/Sao_Paulo','venue',g.venue,'number',g.game_number,
 'home',jsonb_build_object('registrationId',rh.id,'name',rh.name,'team',jsonb_build_object('id',th.id,'name',th.name,'abbreviation',th.abbreviation)),
 'away',jsonb_build_object('registrationId',ra.id,'name',ra.name,'team',jsonb_build_object('id',ta.id,'name',ta.name,'abbreviation',ta.abbreviation))),
 'source',jsonb_build_object('kind','sheet','version',ver,'rulesVersion','FIBA_2026'),'staff',staff,
 'facts',jsonb_build_object('rulesVersion','FIBA_2026','periods',p->'periods','teams',p->'teams','players',people)) into payload
 from public.disputes di join public.seasons se on se.id=di.season_id join public.championships c on c.id=se.championship_id
 join public.registrations rh on rh.id=hid join public.teams th on th.id=rh.team_id
 join public.registrations ra on ra.id=aid join public.teams ta on ta.id=ra.team_id where di.id=did;

 insert into private.sumula_games(game_id,external_id,version) values(gid,ext,ver)
  on conflict(game_id) do update set version=excluded.version,received_at=clock_timestamp();
 insert into private.game_publication_versions(game_id,version,source_kind,source_id,source_version,snapshot,document,reason,published_by,published_at)
  values(gid,pv+1,'sumula',gid,ver,payload,p,p->>'reason',null,now_at);
 insert into private.game_publication_entries(game_id,version,person_id,roster_entry_id,registration_id,side,jersey)
  select gid,pv+1,(e->>'person')::uuid,(e->>'entry')::uuid,(e->>'registration')::uuid,e->>'side',e->>'jersey' from jsonb_array_elements(entries) e;
 insert into public.published_games(game_id,dispute_id,version,snapshot,published_at) values(gid,did,pv+1,payload,now_at)
  on conflict(game_id) do update set version=excluded.version,snapshot=excluded.snapshot,published_at=excluded.published_at;
 update public.games set state='finished' where id=gid;
 update public.championships set saved_at=now_at where id=root;
 return jsonb_build_object('gameId',gid,'version',ver,'repeated',false);
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then
 raise sqlstate 'PT400' using message='sumula_invalid';
end$$;

-- What a federation needs to recognise someone: name, year and teams. Never the full birth date.
create function private.sumula_person(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p.id,'name',p.name,'nickname',p.nickname,'sex',a.sex,
  'birthYear',coalesce(p.public_birth_year,a.birth_year,extract(year from a.birth_date)::integer),
  'teams',coalesce((select jsonb_agg(distinct r.name) from public.roster_entries e join public.registrations r on r.id=e.registration_id where e.person_id=p.id),'[]'))
 from public.persons p join private.athletes a on a.person_id=p.id where p.id=pid
$$;
create function private.search_sumula_athletes(p_query text,p_sex text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare words text[]:=string_to_array(private.person_name_key(left(p_query,120)),' ');
begin
 if length(array_to_string(words,''))<3 then return '[]'::jsonb;end if;
 return coalesce((select jsonb_agg(private.sumula_person(id) order by name_key,id) from (
  select p.id,p.name_key from public.persons p join private.athletes a on a.person_id=p.id
  where a.sex=p_sex and not exists(select 1 from unnest(words) w where strpos(p.name_key,w)=0)
  order by p.name_key,p.id limit 20) found),'[]'::jsonb);
end$$;
create function private.register_sumula_athlete(p jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare pid uuid:=(p->>'id')::uuid;title text:=regexp_replace(btrim(p->>'name'),'[[:space:]]+',' ','g');similar_people jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('person-name:'||private.person_name_key(title),0));
 perform pg_advisory_xact_lock(hashtextextended('person:'||pid::text,0));
 if exists(select 1 from private.athletes where person_id=pid) then return jsonb_build_object('id',pid,'similar','[]'::jsonb);end if;
 if not (p->>'confirmed')::boolean then
  select coalesce(jsonb_agg(private.sumula_person(id) order by score desc,id),'[]') into similar_people from (
   select q.id,private.import_name_similarity(q.name,title) score from public.persons q join private.athletes a on a.person_id=q.id
   where a.sex=p->>'sex' and private.import_name_similarity(q.name,title)>=0.78 order by score desc,q.id limit 6) x;
  if similar_people<>'[]'::jsonb then return jsonb_build_object('id',null,'similar',similar_people);end if;
 end if;
 insert into public.persons(id,name,nickname) values(pid,title,nullif(btrim(p->>'nickname'),''));
 insert into private.athletes(person_id,sex,birth_year) values(pid,p->>'sex',(p->>'birthYear')::integer);
 return jsonb_build_object('id',pid,'similar','[]'::jsonb);
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation then
 raise sqlstate 'PT400' using message='sumula_invalid';
end$$;

-- Reached only through the admin Worker, which holds the key.
create function public.sumula_receive_game(p_key text,p_game jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin perform private.require_sumula(p_key);return private.receive_sumula_game(p_game);end$$;
create function public.sumula_search_athletes(p_key text,p_query text,p_sex text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform private.require_sumula(p_key);return private.search_sumula_athletes(p_query,p_sex);end$$;
create function public.sumula_register_athlete(p_key text,p_athlete jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin perform private.require_sumula(p_key);return private.register_sumula_athlete(p_athlete);end$$;
revoke all on function private.require_sumula(text),private.sumula_staff(jsonb,uuid),private.receive_sumula_game(jsonb),private.sumula_person(uuid),
 private.search_sumula_athletes(text,text),private.register_sumula_athlete(jsonb),public.sumula_receive_game(text,jsonb),
 public.sumula_search_athletes(text,text,text),public.sumula_register_athlete(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.sumula_receive_game(text,jsonb),public.sumula_search_athletes(text,text,text),public.sumula_register_athlete(text,jsonb) to anon;

-- Period details of these games arrive ready with the document.
alter function private.public_game_period_detail(jsonb,jsonb) rename to public_sheet_period_detail;
create function private.public_game_period_detail(payload jsonb,d jsonb) returns jsonb language sql immutable security invoker set search_path='' as $$
 select case when payload#>>'{source,rulesVersion}'='FIBA_2026' then payload||jsonb_build_object('details',d->'details')
  else private.public_sheet_period_detail(payload,d) end
$$;
revoke all on function private.public_sheet_period_detail(jsonb,jsonb),private.public_game_period_detail(jsonb,jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.es_sync_operation(operation jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 uid uuid:=auth.uid(); payload jsonb:=operation->'payload';
 op_id uuid:=(operation->>'id')::uuid; entity_id uuid:=(payload->>'id')::uuid;
 rev integer:=(payload->>'revision')::integer; current_row record;
 item jsonb; child_table text; array_key text;
begin
 if uid is null or operation->>'ownerId' is distinct from uid::text or payload->>'ownerId' is distinct from uid::text then
  raise exception using errcode='42501', message='Not authenticated as operation owner';
 end if;
 if exists(select 1 from public.es_sync_receipts where id=op_id and owner_id=uid) then return jsonb_build_object('duplicate',true); end if;
 -- Serialize one entity, including concurrent first writes and lost-response retries.
 perform pg_advisory_xact_lock(hashtextextended(entity_id::text,0));
 if operation->>'entity'='TEAM' then
  select * into current_row from public.es_teams where id=entity_id for update;
  if found and (current_row.revision>rev or (current_row.revision=rev and current_row.data<>payload)) then
   raise exception using errcode='P0001',message='Revision conflict; local data preserved';
  end if;
  insert into public.es_teams(id,owner_id,revision,data) values(entity_id,uid,rev,payload)
   on conflict(id) do update set revision=excluded.revision,data=excluded.data,updated_at=now() where public.es_teams.owner_id=uid;
  for item in select value from jsonb_array_elements(coalesce(payload->'players','[]')) loop
   insert into public.es_players(id,owner_id,team_id,revision,data) values((item->>'id')::uuid,uid,entity_id,rev,item)
    on conflict(id) do update set revision=excluded.revision,data=excluded.data where public.es_players.owner_id=uid;
  end loop;
  foreach array_key in array array['coach','assistant'] loop
   item:=jsonb_build_object('name',payload->>array_key,'role',array_key);
   insert into public.es_staff(id,owner_id,team_id,revision,data) values(md5(entity_id::text||array_key)::uuid,uid,entity_id,rev,item)
    on conflict(id) do update set revision=excluded.revision,data=excluded.data where public.es_staff.owner_id=uid;
  end loop;
 elsif operation->>'entity'='MATCH_BUNDLE' then
  select * into current_row from public.es_matches where id=entity_id for update;
  if coalesce((payload->>'modelVersion')::integer,1)>2 then raise exception using errcode='P0001',message='Atualize o aplicativo: modelo ainda não suportado'; end if;
  if (coalesce((payload->>'modelVersion')::integer,1)>=2 or coalesce((current_row.data->>'modelVersion')::integer,1)>=2) and coalesce((operation->>'protocolVersion')::integer,1)<2 then raise exception using errcode='P0001',message='Atualize o aplicativo para registrar nesta partida'; end if;
  if coalesce((current_row.data->>'modelVersion')::integer,1)>=2 and coalesce((payload->>'modelVersion')::integer,1)<2 then raise exception using errcode='P0001',message='Downgrade de modelo não permitido'; end if;
  if found and current_row.device_id is distinct from payload->>'deviceId' then raise exception using errcode='42501',message='Match belongs to another operation device'; end if;
  if found and (current_row.revision>rev or (current_row.revision=rev and current_row.data<>payload)) then raise exception using errcode='P0001',message='Revision conflict; local data preserved'; end if;
  insert into public.es_matches(id,owner_id,device_id,revision,data) values(entity_id,uid,payload->>'deviceId',rev,payload)
   on conflict(id) do update set revision=excluded.revision,data=excluded.data,updated_at=now() where public.es_matches.owner_id=uid;
  for child_table,array_key in select * from (values('match_teams','teams'),('participants','participants'),('periods','periods'),('event_revisions','revisions')) as mapping(t,k) loop
   for item in select value from jsonb_array_elements(coalesce(payload->array_key,'[]')) loop
    if child_table<>'event_revisions' and item->>'matchId' is distinct from entity_id::text then raise exception 'Invalid child match'; end if;
    execute format('insert into public.es_%I(id,owner_id,match_id,revision,data) values($1,$2,$3,$4,$5) on conflict(id) do update set revision=excluded.revision,data=excluded.data where public.es_%I.owner_id=$2',child_table,child_table)
     using (item->>'id')::uuid,uid,entity_id,rev,item;
   end loop;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(payload->'events','[]')) loop
   if item->>'matchId' is distinct from entity_id::text then raise exception 'Invalid event match'; end if;
   insert into public.es_events(id,owner_id,match_id,seq,revision,data) values((item->>'id')::uuid,uid,entity_id,(item->>'seq')::integer,(item->>'revision')::integer,item)
    on conflict(id) do update set revision=excluded.revision,data=excluded.data where public.es_events.owner_id=uid and public.es_events.match_id=entity_id;
  end loop;
 else raise exception 'Unknown entity';
 end if;
 insert into public.es_sync_receipts(id,owner_id,entity_id,revision) values(op_id,uid,entity_id,rev);
 return jsonb_build_object('saved',true,'revision',rev);
end $function$
;

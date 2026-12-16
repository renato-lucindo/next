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
  if coalesce((payload->>'modelVersion')::integer,1)>3 then raise exception using errcode='P0001',message='Atualize o aplicativo: modelo ainda não suportado'; end if;
  if (coalesce((payload->>'modelVersion')::integer,1)>=3 or coalesce((current_row.data->>'modelVersion')::integer,1)>=3) and (coalesce((operation->>'protocolVersion')::integer,1)<3 or coalesce((payload->>'modelVersion')::integer,1)<3) then raise exception using errcode='P0001',message='Atualize o aplicativo para registrar nesta partida v3'; end if;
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
end $function$;

-- Compare snapshots independently of IndexedDB's array iteration order.
create or replace function public.es_normalize_snapshot(snapshot jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare k text; items jsonb;
begin
 foreach k in array array['teams','participants','periods','events','revisions'] loop
  if jsonb_typeof(snapshot->k) is distinct from 'array' then raise exception 'Invalid snapshot array'; end if;
  select coalesce(jsonb_agg(value order by value->>'id'),'[]'::jsonb) into items from jsonb_array_elements(snapshot->k);
  snapshot:=jsonb_set(snapshot,array[k],items);
 end loop;
 return snapshot;
end $$;

create or replace function public.es_transfer_match(
 p_backup jsonb, p_new_device_id text, p_expected_revision integer, p_expected_device_id text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); mid uuid:=(p_backup->>'id')::uuid; old public.es_matches%rowtype;
 incoming jsonb; next_revision integer; found_old boolean;
begin
 if uid is null or p_backup->>'ownerId' is distinct from uid::text then raise exception using errcode='42501',message='Not authenticated as operation owner'; end if;
 if coalesce(length(p_new_device_id),0)=0 or length(p_new_device_id)>128 then raise exception 'Invalid device'; end if;
 if coalesce((p_backup->>'modelVersion')::integer,1)>3 or coalesce((p_backup->>'revision')::integer,0)<1 then raise exception 'Unsupported backup'; end if;
 perform public.es_normalize_snapshot(p_backup);
 perform pg_advisory_xact_lock(hashtextextended(mid::text,0));
 select * into old from public.es_matches where id=mid for update;
 found_old:=found;
 if found_old then
  if old.owner_id<>uid then raise exception using errcode='42501',message='Not operation owner'; end if;
  if old.revision is distinct from p_expected_revision or old.device_id is distinct from p_expected_device_id then raise exception using errcode='P0001',message='Transfer conflict: remote state changed'; end if;
  if old.device_id is distinct from p_backup->>'deviceId' then raise exception using errcode='P0001',message='Backup belongs to an earlier operation device'; end if;
  if old.revision>(p_backup->>'revision')::integer then raise exception using errcode='P0001',message='Backup is older than cloud; use the latest cloud snapshot'; end if;
  if old.revision=(p_backup->>'revision')::integer and public.es_normalize_snapshot(old.data)<>public.es_normalize_snapshot(p_backup) then raise exception using errcode='P0001',message='Backup and cloud diverge at the same revision'; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(old.data->'events','[]')) x where not exists(select 1 from jsonb_array_elements(p_backup->'events') y where y->>'id'=x->>'id')) then raise exception using errcode='P0001',message='Backup omits existing cloud history'; end if;
 else
  if p_expected_revision is not null or p_expected_device_id is not null then raise exception using errcode='P0001',message='Transfer conflict: remote match not found'; end if;
 end if;
 next_revision:=greatest(coalesce(old.revision,0),(p_backup->>'revision')::integer)+1;
 incoming:=p_backup||jsonb_build_object('deviceId',p_new_device_id,'revision',next_revision,'modelVersion',3);
 -- Transaction-local change only. Any failed child write rolls this back too.
 if found_old then update public.es_matches set device_id=p_new_device_id where id=mid and owner_id=uid; end if;
 perform public.es_sync_operation(jsonb_build_object('id',gen_random_uuid(),'entity','MATCH_BUNDLE','ownerId',uid::text,'protocolVersion',3,'payload',incoming));
 select * into old from public.es_matches where id=mid;
 if old.owner_id is distinct from uid or old.device_id is distinct from p_new_device_id or old.revision is distinct from next_revision then raise exception using errcode='42501',message='Transfer was not applied'; end if;
 return old.data;
end $$;
revoke all on function public.es_transfer_match(jsonb,text,integer,text) from public,anon;
grant execute on function public.es_transfer_match(jsonb,text,integer,text) to authenticated;

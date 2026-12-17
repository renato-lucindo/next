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
 if found_old then update public.es_matches set device_id=p_new_device_id,data=jsonb_set(data,'{deviceId}',to_jsonb(p_new_device_id)) where id=mid and owner_id=uid; end if;
 perform public.es_sync_operation(jsonb_build_object('id',gen_random_uuid(),'entity','MATCH_BUNDLE','ownerId',uid::text,'protocolVersion',3,'payload',incoming));
 select * into old from public.es_matches where id=mid;
 if old.owner_id is distinct from uid or old.device_id is distinct from p_new_device_id or old.revision is distinct from next_revision then raise exception using errcode='42501',message='Transfer was not applied'; end if;
 return old.data;
end $$;
revoke all on function public.es_transfer_match(jsonb,text,integer,text) from public,anon;
grant execute on function public.es_transfer_match(jsonb,text,integer,text) to authenticated;

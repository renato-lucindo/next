-- W.O. em disputas configuradas pela configuração flexível de competição.
-- A regra de W.O. dessas disputas fica em private.competition_setups
-- (occurrenceRules.wo), não em um regulamento publicado; sem esta alteração
-- o registro do W.O. era recusado com wo_rule_required. Somente a busca da
-- regra muda: o regulamento publicado continua tendo prioridade.
create or replace function private.save_game_occurrence(p_command jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=auth.uid();cmd uuid;did uuid;gid uuid;oid uuid;root uuid;g public.games%rowtype;prior private.game_occurrence_commands%rowtype;old_id uuid;old_version integer;rv integer;pv integer;ctx jsonb;fp text;e jsonb;d jsonb;wo jsonb;winner uuid;msg text;now_at timestamptz;result jsonb;next_version integer;begin
 perform 1 from public.admin_access a where a.user_id=actor and a.enabled for share;
 if not found then raise sqlstate 'PT403' using message='forbidden';end if;
 if octet_length(p_command::text)>65536 or not private.context_keys(p_command,array['commandId','disputeId','gameId','occurrenceId','expectedVersion','expectedGameVersion','expectedPublicationVersion','expectedRegulationVersion','expectedContextFingerprint','effect','reason','acknowledgeImpact']) or not private.regulation_uuid(p_command->'commandId') or not private.regulation_uuid(p_command->'disputeId') or not private.regulation_uuid(p_command->'gameId') or not private.regulation_uuid(p_command->'occurrenceId') or not private.regulation_integer(p_command->'expectedVersion',0,2147483646) or not private.regulation_integer(p_command->'expectedGameVersion',1,2147483647) or not private.regulation_integer(p_command->'expectedPublicationVersion',0,2147483647) or not private.regulation_integer(p_command->'expectedRegulationVersion',0,2147483647) or jsonb_typeof(p_command->'expectedContextFingerprint') is distinct from 'string' or p_command->>'expectedContextFingerprint'!~'^[a-f0-9]{64}$' or jsonb_typeof(p_command->'acknowledgeImpact') is distinct from 'boolean' or not private.valid_game_occurrence_effect(p_command->'effect') then raise sqlstate 'PT400' using message='invalid_occurrence';end if;
 msg:=private.occurrence_reason(p_command->'reason');if msg is null then raise sqlstate 'PT400' using message='invalid_occurrence';end if;
 cmd:=(p_command->>'commandId')::uuid;did:=(p_command->>'disputeId')::uuid;gid:=(p_command->>'gameId')::uuid;oid:=(p_command->>'occurrenceId')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('occurrence-command:'||cmd::text,0));
 select * into prior from private.game_occurrence_commands where command_id=cmd;
 if found then
  if prior.actor_id<>actor then raise sqlstate 'PT403' using message='forbidden';end if;
  if prior.payload<>p_command then raise sqlstate 'PT409' using message='idempotency_conflict';end if;return prior.result;
 end if;
 select s.championship_id into root from public.games game join public.disputes dispute on dispute.id=game.dispute_id join public.seasons s on s.id=dispute.season_id where game.id=gid;
 if root is null then raise sqlstate 'PT404' using message='game_not_found';end if;
 perform pg_advisory_xact_lock(hashtextextended('competition:'||root::text,0));
 select * into g from public.games where id=gid;
 if not found then raise sqlstate 'PT404' using message='game_not_found';end if;
 if g.dispute_id<>did then raise sqlstate 'PT400' using message='invalid_occurrence_context';end if;
 select version into pv from public.published_games where game_id=gid;
 select version into rv from private.regulation_heads where dispute_id=did;
 select o.id,h.version into old_id,old_version from private.game_occurrence_records o join private.game_occurrence_heads h on h.id=o.id where o.game_id=gid;
 if coalesce(old_version,0)<>(p_command->>'expectedVersion')::integer or (old_id is not null and old_id<>oid) then raise sqlstate 'PT409' using message='version_conflict';end if;
 if g.version<>(p_command->>'expectedGameVersion')::integer or coalesce(pv,0)<>(p_command->>'expectedPublicationVersion')::integer or coalesce(rv,0)<>(p_command->>'expectedRegulationVersion')::integer then raise sqlstate 'PT409' using message='context_conflict';end if;
 ctx:=private.regulation_context(did);fp:=encode(sha256(convert_to(ctx::text,'UTF8')),'hex');
 if fp<>p_command->>'expectedContextFingerprint' then raise sqlstate 'PT409' using message='context_conflict';end if;
 if coalesce(pv,0)>0 and p_command->'acknowledgeImpact'<>'true'::jsonb then raise sqlstate 'PT400' using message='occurrence_impact_required';end if;
 e:=nullif(p_command->'effect','null'::jsonb);
 if e is null and old_id is null then raise sqlstate 'PT400' using message='occurrence_not_active';end if;
 if e->>'kind'='wo' then
  select definition#>'{occurrenceRules,wo}' into wo from private.regulation_versions where dispute_id=did and version=rv;
  -- Competitions configured in the flexible setup keep their W.O. rule there.
  if wo is null or wo='null'::jsonb then select document#>'{occurrenceRules,wo}' into wo from private.competition_setups where dispute_id=did;end if;
  if wo is null or wo='null'::jsonb then raise sqlstate 'PT400' using message='wo_rule_required';end if;
  winner:=(e->>'winnerRegistrationId')::uuid;
 elsif e->>'kind'='administrative' and e#>>'{decision,kind}'='award' then
  d:=e->'decision';winner:=(d->>'winnerRegistrationId')::uuid;
  if d->'score'<>'null'::jsonb and ((winner=g.home_registration_id) is distinct from ((d#>>'{score,homePoints}')::integer>(d#>>'{score,awayPoints}')::integer)) then raise sqlstate 'PT400' using message='invalid_administrative_score';end if;
 end if;
 if winner is not null and winner not in(g.home_registration_id,g.away_registration_id) then raise sqlstate 'PT400' using message='invalid_occurrence_winner';end if;
 if old_id is null then insert into private.game_occurrence_records(id,game_id,dispute_id) values(oid,gid,did);end if;
 next_version:=coalesce(old_version,0)+1;now_at:=clock_timestamp();
 insert into private.game_occurrence_versions(id,version,game_id,dispute_id,game_version,publication_version,regulation_version,home_registration_id,away_registration_id,effect,reason,context_fingerprint,saved_by,saved_at) values(oid,next_version,gid,did,g.version,pv,rv,g.home_registration_id,g.away_registration_id,e,msg,fp,actor,now_at);
 insert into private.game_occurrence_heads(id,version) values(oid,next_version) on conflict(id) do update set version=excluded.version;
 update public.championships set saved_at=now_at where id=root;
 result:=jsonb_build_object('commandId',cmd,'disputeId',did,'gameId',gid,'occurrenceId',oid,'version',next_version,'savedAt',now_at,'contextFingerprint',fp);
 insert into private.game_occurrence_commands(command_id,actor_id,payload,result) values(cmd,actor,p_command,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation or check_violation or unique_violation or foreign_key_violation then raise sqlstate 'PT400' using message='invalid_occurrence';
end$$;


-- Desistência em disputas da configuração flexível: um W.O. decidido pela
-- regra da configuração (private.competition_setups) também é resultado
-- anterior da inscrição, como o W.O. de um regulamento publicado. Só muda a
-- origem da regra; o regulamento publicado continua tendo prioridade.
create or replace function private.withdrawal_prior_games(rid uuid,did uuid) returns uuid[] language sql stable security invoker set search_path='' as $$
 select coalesce(array_agg(g.id order by g.id),'{}'::uuid[]) from public.games g
 left join public.published_games p on p.game_id=g.id
 left join private.game_occurrence_records o on o.game_id=g.id
 left join private.game_occurrence_heads h on h.id=o.id
 left join private.game_occurrence_versions v on v.id=h.id and v.version=h.version
 left join private.regulation_heads rh on rh.dispute_id=g.dispute_id
 left join private.regulation_versions rv on rv.dispute_id=rh.dispute_id and rv.version=rh.version
 left join private.competition_setups cs on cs.dispute_id=g.dispute_id
 where g.dispute_id=did and rid in(g.home_registration_id,g.away_registration_id) and
 (p.game_id is not null or (v.game_version=g.version and coalesce(v.publication_version,0)=coalesce(p.version,0) and
 ((v.effect->>'kind'='administrative' and v.effect#>>'{decision,kind}'='award') or (v.effect->>'kind'='wo' and coalesce(nullif(rv.definition#>'{occurrenceRules,wo}','null'::jsonb),cs.document#>'{occurrenceRules,wo}','null'::jsonb)<>'null'::jsonb))))
$$;

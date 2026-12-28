# D. Catálogo de funções RPC e contratos de escrita

Fonte: `pg_proc` do DEV em 16/12/2026 (134 funções em `public`, 208 em `private`), migrations do repositório e providers em `src/`. Uso no código: busca pelo nome da RPC em `src/**/*.ts` (exceto testes e `database.types.ts`).

## 1. Como as funções estão organizadas

```text
Browser ──HTTP──▶ Worker (src/server/worker.ts, providers em src/<módulo>/provider.ts)
                    │  valida com Zod, injeta o JWT do usuário (sem service_role)
                    ▼
        PostgREST /rest/v1/rpc/<função>   (só o schema public é exposto)
                    │
     public.<função>  ── wrapper SECURITY INVOKER, LANGUAGE sql, search_path ''
                    │      grant EXECUTE só para authenticated (ou anon nas leituras públicas)
                    ▼
     private.<função> ── SECURITY DEFINER, search_path '', tabelas qualificadas
                           1. confere auth.uid() + admin_access habilitado (PT403)
                           2. valida o comando (PT400)
                           3. locks (comando → raiz do campeonato → jogo/pessoa)
                           4. recibo idempotente, versão esperada (PT409)
                           5. grava tudo ou nada e devolve ACK fechado
```

Três formas de função pública coexistem:

1. **Wrapper → `private` DEFINER**: quase todas as escritas e as leituras administrativas que precisam de tabelas `private`. Exceção de escrita: `es_sync_operation`/`es_transfer_match` são invoker sobre as tabelas `es_*` com RLS do dono. (`save_competition_administration` e `save_dispute_administration` eram DEFINER direto em `public` até 16/12; agora seguem o padrão wrapper.)
2. **Invoker puro sobre tabelas `public`**: leituras administrativas simples (`get_game`, `get_game_sheet`, `list_teams`, `list_roster`…). Dependem da RLS "admin lê"; um usuário autenticado sem admin recebe vazio/nulo ou `PT403`, conforme a função.
3. **DEFINER público**: leituras anônimas que precisam cruzar visibilidade (`get_public_game_detail`, `get_public_standings`, `search_public_entities*`, `list_public_disputes`, `get_live_competition_source`…) e algumas administrativas (`get_dispute_administration`, `list_admin_*`, `save_*_administration`).

Funções `private.*` executáveis por `authenticated` existem (para que o wrapper invoker possa chamá-las), mas **não são acessíveis pela Data API** porque o schema `private` não é exposto. Nunca exponha o schema `private` nem crie uma rota que execute SQL arbitrário.

## 2. Envelope dos comandos de escrita

Quase toda escrita recebe um único `p_command jsonb`, validado no Worker (Zod `.strict()`) **e** de novo no SQL (`private.valid_*`). Campos recorrentes:

| campo                                                                                             | significado                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commandId` ou `requestId`                                                                        | UUID gerado pelo cliente por intenção de escrita. Repetir com o mesmo conteúdo é seguro (retry); devolve o ACK original. Reusar com conteúdo diferente ⇒ `PT409 idempotency_conflict`.         |
| `expectedVersion` / `baseVersion` / `gameVersion` / `basePublicationVersion` / `baseSheetVersion` | Concorrência otimista. `0` significa "criar". Divergência ⇒ `PT409 version_conflict` (ou específico). Nunca "atualize a versão e tente de novo" automaticamente: o usuário precisa recarregar. |
| `fingerprint` / `contextFingerprint`                                                              | SHA-256 do contexto exibido na prévia (regulamento, conquistas, classificação, transferência). Mudou ⇒ `PT409`.                                                                                |
| `reason`                                                                                          | Motivo de revisão (ex. 10–500 caracteres para republicar; 3–2000 pontos Unicode em transferências/ocorrências).                                                                                |
| entidade (`game`, `document`, `officiating`, …)                                                   | Agregado completo, não um patch. O banco recusa troca de pai e omissão de filhos.                                                                                                              |

ACK típico: `{ id, version, … }` ou `{ requestId, version, confirmed }`. O provider confere o ACK (ex. `officiating-provider.ts` exige `result.version === expectedVersion + 1`).

Exemplo real de `save_game_editor` (forma do comando, valores ilustrativos):

```json
{
  "commandId": "6f1c…",
  "expectedVersion": 3,
  "game": {
    "id": "…",
    "disputeId": "…",
    "homeRegistrationId": "…",
    "awayRegistrationId": "…",
    "date": "2026-11-20",
    "time": "19:30",
    "venue": "Ginásio …",
    "number": "12",
    "stageKind": "round_robin",
    "round": 3
  },
  "officiating": {
    "referee": { "kind": "existing", "id": "…" },
    "umpire1": {
      "kind": "new",
      "id": "<uuid novo>",
      "name": "Fulano de Tal",
      "confirmHomonym": false
    },
    "umpire2": null,
    "scorer": null,
    "timer": null,
    "shotClock": null
  }
}
```

Regras do Worker (`officiatingSchema`): funções preenchidas em sequência (umpire1 exige referee, umpire2 exige umpire1, timer exige scorer, shotClock exige timer) e a mesma pessoa não aparece duas vezes no jogo (o banco também garante com `UNIQUE (game_id, official_id)`). Campos opcionais do jogo: `startAt`/`endAt` (horários reais), `knockoutStage`.

(Os campos exatos de `game` e de `kind: "new"` estão em `src/games/contract.ts` e `src/games/officiating-contract.ts`.)

## 3. Idempotência, locks e concorrência

- `pg_advisory_xact_lock(hashtextextended(<commandId>::text,0))` serializa o mesmo comando; o recibo é lido sob esse lock.
- `guard_dispute_operation` (trigger em quase todas as tabelas de disputa) toma `pg_advisory_xact_lock(hashtextextended('competition:'||championship_id,0))`: **todas as escritas de um campeonato são serializadas** pela raiz. Também recusa escrita em disputa `completed`/`cancelled` (`PT409 dispute_closed`) e grava `lock_reason`.
- `private.lock_dispute_root(did)` faz o mesmo lock explicitamente nas funções.
- Ordem documentada (ADR 014/015): comando → atleta/pessoa (compartilhado) → raiz do campeonato → vínculos/jogo. Não inverta a ordem em funções novas (risco de deadlock).
- `require_competition_admin()` lê `admin_access … for share`: revogar o admin espera as gravações em andamento.
- Erros de conflito usam `PT409` (e não `40001`), para o PostgREST não repetir automaticamente (ADR 005).

## 4. Códigos de erro

PostgREST converte `SQLSTATE PTxyz` no status HTTP `xyz`. A `message` é um código estável (snake_case). Contagem de ocorrências nas migrations do repositório:

| SQLSTATE | HTTP    | sentido                                                                                        | mensagens mais comuns                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PT400`  | 400     | comando/dados inválidos                                                                        | `invalid_sheet` (54), `invalid_person` (45), `invalid_game` (44), `invalid_pdf_source` (29), `invalid_context`, `invalid_import_target`, `invalid_match`, `invalid_sheet_timeout`, `invalid_sheet_successor`, `sex_context_conflict`, `transfer_not_allowed`, `tied_final_score`… (~150 códigos)                                                                                         |
| `PT403`  | 403     | sem autorização                                                                                | `forbidden` (160), `admin_required`, `immutable_officiating_receipt`, `immutable_registration_removal`                                                                                                                                                                                                                                                                                   |
| `PT404`  | 404     | não encontrado                                                                                 | `game_not_found`, `registration_not_found`, `context_not_found`, `statistics_context_not_found`, `player_profile_not_found`…                                                                                                                                                                                                                                                             |
| `PT409`  | 409     | conflito de versão, idempotência ou estado                                                     | `version_conflict` (60), `idempotency_conflict` (59), `context_conflict`, `source_upload_incomplete`, `dispute_closed`, `game_locked`, `game_sheet_context_locked`, `published_game_context_locked`, `registration_in_use`, `confirmed_roster_locked`, `statistics_version_conflict`, `identity_confirmation_required`, `official_homonym_confirmation_required`, `regulation_required`… |
| `PT413`  | 413     | limite de processamento                                                                        | `statistics_source_too_large`, `player_career_source_too_large`, `public_search_too_large`, `regulation_context_too_large`, `transfer_context_too_large`, `reuse_context_too_large`, `preparation_context_limit`…                                                                                                                                                                        |
| `42501`  | 401/403 | sem privilégio de EXECUTE (ex. anon chamando RPC administrativa) ou `es_*` com dono divergente |                                                                                                                                                                                                                                                                                                                                                                                          |
| `23xxx`  | 409/400 | violação de constraint que escapou da validação (ex. papel de arbitragem fora da lista)        |                                                                                                                                                                                                                                                                                                                                                                                          |
| `P0001`  | 400     | `es_sync_operation`/`es_transfer_match`: conflito de revisão, modelo/protocolo desatualizado   |                                                                                                                                                                                                                                                                                                                                                                                          |

Tratamento no Worker: cada provider converte o status em `HttpError` (ex. `src/games/provider.ts`: 401 ⇒ sessão inválida, 403 ⇒ `forbidden()`, 404 ⇒ `game_not_found`, 409 ⇒ conflito com mensagem para recarregar, 400 ⇒ dados inválidos; demais ⇒ `unavailable()`). O corpo do erro do banco não é ecoado ao browser.

## 5. Contratos que merecem atenção

### `get_game_sheet_print(p_game_id)` — impressão da súmula

- Wrapper invoker → `private.get_game_sheet_print` DEFINER; exige admin (`PT403`). Devolve `null` se a partida não tem súmula.
- Criada pela migration `20261216035251_game_sheet_print`; `20261216182931_public_game_sheet_print` passou o corpo para `private.game_sheet_print_payload`. As migrations estão na `main` desde 17/12/2026, idênticas às registradas no banco. O código que gera o PDF e a tipagem em `database.types.ts` estão na PR #92.
- Versão pública: `get_public_game_sheet_print(p_game_id)`, DEFINER executável por `anon`. Devolve o mesmo payload, inclusive `federationRegistrations` (intencional, ver [G4](07-seguranca.md#g4-o-que-nunca-sai-para-o-público)), só para jogo visível no público cuja versão publicada veio da súmula atual; caso contrário, `null`.
- Retorno:

```text
{ gameId,
  organizer: {name, abbreviation} | null   (null se organizadora 'system'),
  championship, seasonYear,
  dispute: {gender, category, division},
  game: {date, time 'HH24:MI', venue, number, startedAt, endedAt},
  home: {name}, away: {name}                (nome da inscrição; se vazio, nome da equipe),
  sheet: <retorno de public.get_game_sheet>,
  federationRegistrations: { <person_id>: '<6 dígitos>' },   (via game_sheet_entries.person_id → private.athletes)
  officials: { referee|umpire1|umpire2|scorer|timer|shotClock: name_snapshot }  ('crewchief' vira 'referee') }
```

### `save_game_sheet` / `save_flexible_game_sheet`

Comando (`src/games/sheet-contract.ts`): `{ requestId, gameId, gameVersion, baseVersion, document, confirm: false, reason }`. `confirm` é sempre `false`: salvar **não** confirma nem publica. A confirmação acontece em `publish_sheet_game`/`finalize_sheet_game`. O SQL revalida o documento (`validate_sheet_document`, `compute_sheet_facts`), confere que cada `rosterEntryId` é vínculo da inscrição mandante/visitante, reescreve `game_sheet_entries` e grava `staff_snapshot` com nomes vindos do banco (nunca do browser).

### `publish_sheet_game` / `finalize_sheet_game`

Comando: `{ requestId, gameId, gameVersion, basePublicationVersion, source: { kind: 'sheet', baseSheetVersion, document, teamReview? }, reason, fallback }`. Republicar (`basePublicationVersion > 0`) ou usar fallback exige `reason` de 10–500 caracteres. Uma transação: confirma a súmula (`confirmed = true`), cria `game_publication_versions` + `game_publication_entries`, atualiza `published_games` (que dispara estatísticas e partidas por atleta), marca `games.state = 'finished'` e grava o recibo. `finalize_sheet_game`/`finalize_pdf_game` (campeonato flexível, ADR 022) apenas tornam o motivo opcional: se `reason` tiver menos de 10 caracteres, gravam `"Finalização/correção automática. Comentário: …"` e chamam `private.publish_sheet_game`/`publish_pdf_game`.

### `get_game_editor` / `save_game_editor` / `save_flexible_game_editor`

Leitura devolve `{ game…, officiating: {referee, umpire1, umpire2, scorer, timer, shotClock} }` com `{id, name}` ou `null`. A escrita aplica a mesma lógica de `save_game` e substitui as designações (`private.game_official_assignments`), criando oficiais novos quando `kind = 'new'`. Jogo finalizado aceita só arbitragem e horários reais (ADR 011). **Ver alerta `referee`/`crewchief` no capítulo C2.**

### `get_public_game_detail(p_id)` e demais leituras públicas

DEFINER; devolve `null` (não erro) se a partida não está publicada, se a disputa não está visível ou se a partida está em `draft`. Nunca devolve documento original, nascimento, sexo, registro, autor ou motivo (ADR 011).

### `es_sync_operation(operation)` / `es_transfer_match(...)`

Invoker, sem admin: só exige `auth.uid()` igual a `ownerId`. `operation = { id, entity: 'TEAM' | 'MATCH_BUNDLE', ownerId, protocolVersion, payload: { id, ownerId, revision, deviceId?, modelVersion?, … } }`. Recibo em `es_sync_receipts` (retry devolve `{duplicate: true}`), lock por entidade, revisão monotônica (`P0001 Revision conflict`), dispositivo único por partida (`42501`), `modelVersion` ≤ 3 e proibição de downgrade. `es_transfer_match` move a partida para outro dispositivo a partir de um backup completo.

## 6. Catálogo das funções públicas

"authenticated + admin" significa que a função exige `admin_access` habilitado (diretamente ou via RLS). Funções com sobrecarga `(…, p_age_warnings boolean)` acrescentam avisos de idade ao resultado; a versão sem o parâmetro remove os avisos (`private.strip_roster_age_warnings`).

### Súmula eletrônica isolada (es_*)

| função                  | parâmetros                                                                           | retorno          | quem executa                    | implementação           | usada em (`src/…`)    | criada em    |
| ----------------------- | ------------------------------------------------------------------------------------ | ---------------- | ------------------------------- | ----------------------- | --------------------- | ------------ |
| `es_normalize_snapshot` | snapshot jsonb                                                                       | jsonb, immutable | authenticated (dono, sem admin) | invoker; RLS `es_owner` | **não usada em src/** | fora do repo |
| `es_sync_operation`     | operation jsonb                                                                      | jsonb, volatile  | authenticated (dono, sem admin) | invoker; RLS `es_owner` | **não usada em src/** | fora do repo |
| `es_transfer_match`     | backup jsonb, new_device_id text, expected_revision integer, expected_device_id text | jsonb, volatile  | authenticated (dono, sem admin) | invoker; RLS `es_owner` | **não usada em src/** | fora do repo |

### Leitura e busca públicas (anon)

| função                           | parâmetros                                          | retorno         | quem executa         | implementação                  | usada em (`src/…`)           | criada em      |
| -------------------------------- | --------------------------------------------------- | --------------- | -------------------- | ------------------------------ | ---------------------------- | -------------- |
| `get_confirmed_player_age`       | person_id uuid, version integer                     | integer, stable | anon + authenticated | próprio DEFINER                | **não usada em src/**        | 20261113201054 |
| `get_live_competition_source`    | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | próprio DEFINER                | `regulation/setup-provider`  | 20261107213937 |
| `get_player_career_source`       | person_id uuid                                      | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `player-profile/provider`    | 20261025221911 |
| `get_player_career_with_age`     | person_id uuid                                      | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `player-profile/provider`    | 20261113201054 |
| `get_public_achievements`        | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `achievements/provider`      | 20261025115754 |
| `get_public_dispute_context`     | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | próprio DEFINER                | **não usada em src/**        | 20261117161151 |
| `get_public_dispute_status`      | dispute_id uuid                                     | text, stable    | anon + authenticated | próprio DEFINER                | `server/public-read`         | 20261117161151 |
| `get_public_game`                | id uuid                                             | jsonb, stable   | anon + authenticated | próprio DEFINER                | **não usada em src/**        | 20261024044610 |
| `get_public_game_detail`         | id uuid                                             | jsonb, stable   | anon + authenticated | próprio DEFINER                | `publication/provider`       | 20261110130218 |
| `get_public_game_sheet_print`    | game_id uuid                                        | jsonb, stable   | anon + authenticated | DEFINER → `private` (DEFINER)  | **não usada em src/**        | 20261216182931 |
| `get_public_player_profile`      | person_id uuid                                      | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | **não usada em src/**        | 20261025215954 |
| `get_public_standings`           | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | próprio DEFINER                | `regulation/public-provider` | 20261103102443 |
| `get_public_statistics_head`     | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `statistics/source-provider` | 20261026082747 |
| `get_public_statistics_page`     | dispute_id uuid, version integer, after uuid        | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `statistics/source-provider` | 20261026082747 |
| `get_public_player_identities`   | dispute_id uuid, version integer                    | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `statistics/source-provider` | 20261221165529 |
| `get_public_statistics_source`   | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | **não usada em src/**        | 20261025170111 |
| `list_live_competition_disputes` | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | próprio DEFINER                | `regulation/setup-provider`  | 20261107213937 |
| `list_public_catalog_games`      | dispute_id uuid, after uuid                         | jsonb, stable   | anon + authenticated | invoker; RLS das `published_*` | `public-ui/catalog-provider` | 20261117161151 |
| `list_public_disputes`           | dispute_id uuid                                     | jsonb, stable   | anon + authenticated | próprio DEFINER                | `regulation/public-provider` | 20261103102443 |
| `search_public_entities`         | query text, type text, page integer, entity_id uuid | jsonb, stable   | anon + authenticated | próprio DEFINER                | `public-ui/search-provider`  | 20261104171445 |
| `search_public_entities_full`    | query text, type text, page integer, entity_id uuid | jsonb, stable   | anon + authenticated | próprio DEFINER                | `public-ui/search-provider`  | 20261113115916 |

### Competição, disputas e administração

| função                                | parâmetros                          | retorno         | quem executa          | implementação                                                | usada em (`src/…`)          | criada em      |
| ------------------------------------- | ----------------------------------- | --------------- | --------------------- | ------------------------------------------------------------ | --------------------------- | -------------- |
| `get_competition`                     | id uuid                             | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                               | `competition/provider`      | 20261023112423 |
| `get_competition_setup`               | dispute_id uuid                     | jsonb, stable   | authenticated + admin | wrapper → `private.get_competition_setup` (DEFINER)          | `regulation/setup-provider` | 20261107213937 |
| `get_competition_with_organizer`      | id uuid                             | jsonb, stable   | authenticated + admin | wrapper → `private.get_competition_with_organizer` (DEFINER) | `competition/provider`      | 20261118212656 |
| `get_dispute_administration`          | competition_id uuid                 | jsonb, stable   | authenticated + admin | próprio DEFINER                                              | `competition/provider`      | 20261117160828 |
| `list_admin_dispute_activity_catalog` | query jsonb                         | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                               | **não usada em src/**       | 20261118021801 |
| `list_admin_dispute_catalog`          | query jsonb                         | jsonb, stable   | authenticated + admin | próprio DEFINER                                              | **não usada em src/**       | 20261117214457 |
| `list_admin_disputes`                 | query jsonb                         | jsonb, stable   | authenticated + admin | próprio DEFINER                                              | **não usada em src/**       | 20261117204021 |
| `list_admin_disputes_with_organizers` | query jsonb                         | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                               | `competition/provider`      | 20261118212656 |
| `list_competition_organizers`         | query text                          | jsonb, stable   | authenticated + admin | wrapper → `private.list_competition_organizers` (DEFINER)    | `competition/provider`      | 20261118212656 |
| `list_competitions`                   | query text, offset integer          | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                               | `competition/provider`      | 20261023112423 |
| `read_test_dispute`                   | id uuid, operation text, args jsonb | jsonb, volatile | authenticated + admin | invoker; RLS admin das tabelas                               | `competition/provider`      | 20261117161151 |
| `save_competition`                    | command jsonb                       | jsonb, volatile | authenticated + admin | wrapper → `private.save_legacy_competition` (DEFINER)        | `competition/provider`      | 20261023112423 |
| `save_competition_administration`     | command jsonb                       | jsonb, volatile | authenticated + admin | próprio DEFINER                                              | `competition/provider`      | 20261117160828 |
| `save_competition_setup`              | command jsonb                       | jsonb, volatile | authenticated + admin | wrapper → `private.save_competition_setup` (DEFINER)         | `regulation/setup-provider` | 20261107213937 |
| `save_dispute_administration`         | command jsonb                       | jsonb, volatile | authenticated + admin | próprio DEFINER                                              | `competition/provider`      | 20261117160828 |
| `get_dispute_completion_source`       | dispute_id uuid                     | jsonb           | authenticated + admin | wrapper → DEFINER                                            | `achievements/provider`     | 20261227171500 |
| `complete_dispute_with_achievements`  | command jsonb                       | jsonb, volatile | authenticated + admin | wrapper → DEFINER                                            | `competition/provider`      | 20261227171500 |

### Importação de elenco por texto

| função                             | parâmetros                                               | retorno         | quem executa          | implementação                                                  | usada em (`src/…`)             | criada em      |
| ---------------------------------- | -------------------------------------------------------- | --------------- | --------------------- | -------------------------------------------------------------- | ------------------------------ | -------------- |
| `confirm_text_row`                 | command jsonb, age_warnings boolean                      | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_text_row` (DEFINER)                 | `text-import/provider`         | 20261023175310 |
| `confirm_text_row`                 | command jsonb                                            | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_text_row` (DEFINER)                 | `text-import/provider`         | 20261023175310 |
| `get_achievement_context`          | dispute_id uuid                                          | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_context` (DEFINER)          | `achievements/provider`        | 20261025074640 |
| `get_import_person`                | id uuid, dispute_id uuid, registration_id uuid           | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023174315 |
| `get_registration_removal_context` | registration_id uuid, dispute_id uuid                    | jsonb, stable   | authenticated + admin | wrapper → `private.get_registration_removal_context` (DEFINER) | `teams/provider`               | 20261026135708 |
| `get_roster_reuse_context`         | source_registration_id uuid, target_registration_id uuid | jsonb, volatile | authenticated + admin | wrapper → `private.get_roster_reuse_context` (DEFINER)         | `people/roster-reuse-provider` | 20261029221031 |
| `get_text_review`                  | id uuid, age_warnings boolean                            | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023174315 |
| `get_text_review`                  | id uuid                                                  | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023174315 |
| `get_transfer_context`             | source_entry_id uuid, destination_registration_id uuid   | jsonb, volatile | authenticated + admin | wrapper → `private.get_transfer_context` (DEFINER)             | `people/transfer-provider`     | 20261025023543 |
| `list_text_reviews`                | dispute_id uuid, offset integer                          | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023174315 |
| `match_import_players`             | dispute_id uuid, registration_id uuid, players jsonb     | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023174315 |
| `match_import_players_new_target`  | dispute_id uuid, players jsonb                           | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                 | `text-import/provider`         | 20261023175828 |
| `prepare_text_target`              | command jsonb                                            | jsonb, volatile | authenticated + admin | wrapper → `private.prepare_text_target` (DEFINER)              | `text-import/provider`         | 20261023175310 |
| `save_text_review`                 | command jsonb                                            | jsonb, volatile | authenticated + admin | wrapper → `private.save_text_review` (DEFINER)                 | `text-import/provider`         | 20261023174315 |

### Equipes, inscrições e remoção

| função                         | parâmetros                                  | retorno         | quem executa          | implementação                                              | usada em (`src/…`)     | criada em      |
| ------------------------------ | ------------------------------------------- | --------------- | --------------------- | ---------------------------------------------------------- | ---------------------- | -------------- |
| `get_registration`             | id uuid                                     | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `teams/provider`       | 20261023120105 |
| `get_team`                     | id uuid                                     | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `teams/provider`       | 20261023120105 |
| `list_registrations`           | dispute_id uuid, query text, offset integer | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `teams/provider`       | 20261023120105 |
| `list_teams`                   | query text, offset integer                  | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `teams/provider`       | 20261023120105 |
| `remove_registration`          | command jsonb                               | jsonb, volatile | authenticated + admin | wrapper → `private.remove_registration` (DEFINER)          | `teams/provider`       | 20261026135708 |
| `revise_sheet_team_statistics` | command jsonb                               | jsonb, volatile | authenticated + admin | wrapper → `private.revise_sheet_team_statistics` (DEFINER) | `publication/provider` | 20261106114943 |
| `save_registration`            | command jsonb                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_registration` (DEFINER)            | `teams/provider`       | 20261023120105 |
| `save_team`                    | command jsonb                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_team` (DEFINER)                    | `teams/provider`       | 20261023120105 |

### Pessoas, elenco, comissão, transferência e reaproveitamento

| função                      | parâmetros                                                | retorno         | quem executa          | implementação                                           | usada em (`src/…`)             | criada em      |
| --------------------------- | --------------------------------------------------------- | --------------- | --------------------- | ------------------------------------------------------- | ------------------------------ | -------------- |
| `apply_roster_reuse`        | command jsonb                                             | jsonb, volatile | authenticated + admin | wrapper → `private.apply_roster_reuse` (DEFINER)        | `people/roster-reuse-provider` | 20261029221048 |
| `apply_roster_reuse`        | command jsonb, age_warnings boolean                       | jsonb, volatile | authenticated + admin | wrapper → `private.apply_roster_reuse` (DEFINER)        | `people/roster-reuse-provider` | 20261029221048 |
| `get_person`                | id uuid                                                   | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023122129 |
| `get_roster_entry`          | id uuid                                                   | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023122809 |
| `get_staff_entry`           | id uuid                                                   | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023161538 |
| `list_persons`              | query text, kind text, offset integer                     | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023122129 |
| `list_roster`               | registration_id uuid, active_only boolean, offset integer | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023122809 |
| `list_roster_reuse_sources` | target_registration_id uuid, offset integer               | jsonb, volatile | authenticated + admin | wrapper → `private.list_roster_reuse_sources` (DEFINER) | `people/roster-reuse-provider` | 20261029221031 |
| `list_staff`                | registration_id uuid, active_only boolean, offset integer | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                          | `people/provider`              | 20261023161538 |
| `save_person`               | command jsonb                                             | jsonb, volatile | authenticated + admin | wrapper → `private.save_person` (DEFINER)               | `people/provider`              | 20261023122129 |
| `save_roster_entry`         | command jsonb, age_warnings boolean                       | jsonb, volatile | authenticated + admin | wrapper → `private.save_roster_entry` (DEFINER)         | `people/provider`              | 20261023122809 |
| `save_roster_entry`         | command jsonb                                             | jsonb, volatile | authenticated + admin | wrapper → `private.save_roster_entry` (DEFINER)         | `people/provider`              | 20261023122809 |
| `save_staff_entry`          | command jsonb                                             | jsonb, volatile | authenticated + admin | wrapper → `private.save_staff_entry` (DEFINER)          | `people/provider`              | 20261023161538 |
| `transfer_roster_entry`     | command jsonb                                             | jsonb, volatile | authenticated + admin | wrapper → `private.transfer_roster_entry` (DEFINER)     | `people/transfer-provider`     | 20261025064940 |
| `transfer_roster_entry`     | command jsonb, age_warnings boolean                       | jsonb, volatile | authenticated + admin | wrapper → `private.transfer_roster_entry` (DEFINER)     | `people/transfer-provider`     | 20261025064940 |

### Súmula

| função                       | parâmetros    | retorno         | quem executa          | implementação                                            | usada em (`src/…`)    | criada em      |
| ---------------------------- | ------------- | --------------- | --------------------- | -------------------------------------------------------- | --------------------- | -------------- |
| `get_game_sheet`             | game_id uuid  | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                           | `games/provider`      | 20261023225837 |
| `get_game_sheet_preparation` | game_id uuid  | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_sheet_preparation` (DEFINER) | `games/provider`      | 20261026200550 |
| `get_game_sheet_print`       | game_id uuid  | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_sheet_print` (DEFINER)       | **não usada em src/** | 20261216035251 |
| `save_flexible_game_sheet`   | command jsonb | jsonb, volatile | authenticated + admin | wrapper → `private.save_flexible_game_sheet` (DEFINER)   | `games/provider`      | 20261107213937 |
| `save_game_sheet`            | command jsonb | jsonb, volatile | authenticated + admin | wrapper → `private.save_game_sheet` (DEFINER)            | `games/provider`      | 20261023225837 |

### PDF (box score)

| função               | parâmetros                      | retorno         | quem executa          | implementação                                                                                             | usada em (`src/…`)  | criada em      |
| -------------------- | ------------------------------- | --------------- | --------------------- | --------------------------------------------------------------------------------------------------------- | ------------------- | -------------- |
| `finish_pdf_source`  | command jsonb                   | jsonb, volatile | authenticated + admin | wrapper → `private.finish_pdf_source` (DEFINER)                                                           | `boxscore/provider` | 20261023233646 |
| `get_pdf_review`     | source_id uuid                  | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                                                            | `boxscore/provider` | 20261023234404 |
| `get_pdf_source`     | id uuid                         | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                                                            | `boxscore/provider` | 20261023233646 |
| `get_pdf_setup`      | source_id uuid, dispute_id uuid | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                                                            | `boxscore/provider` | 20261227193000 |
| `list_pdf_sources`   | dispute_id uuid, offset integer | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                                                                            | `boxscore/provider` | 20261023233646 |
| `prepare_pdf_source` | command jsonb                   | jsonb, volatile | authenticated + admin | wrapper → `private.prepare_pdf_source` (DEFINER)                                                          | `boxscore/provider` | 20261023233646 |
| `setup_pdf_review`   | command jsonb                   | jsonb, volatile | authenticated + admin | wrapper → `private.setup_pdf_review` (DEFINER)                                                            | `boxscore/provider` | 20261227193000 |
| `confirm_pdf_game`   | command `{setup, publication}`  | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_pdf_game` (DEFINER): `setup_pdf_review` + `finalize_pdf_game` em uma transação | `boxscore/provider` | 20261228160000 |
| `save_pdf_review`    | command jsonb                   | jsonb, volatile | authenticated + admin | wrapper → `private.save_pdf_review` (DEFINER)                                                             | `boxscore/provider` | 20261023234404 |

### Publicação de partidas

| função                                | parâmetros                       | retorno         | quem executa          | implementação                                                     | usada em (`src/…`)      | criada em      |
| ------------------------------------- | -------------------------------- | --------------- | --------------------- | ----------------------------------------------------------------- | ----------------------- | -------------- |
| `confirm_game_stages`                 | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_game_stages` (DEFINER)                 | `publication/provider`  | 20261105220937 |
| `finalize_pdf_game`                   | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.finalize_pdf_game` (DEFINER)                   | `publication/provider`  | 20261107213937 |
| `finalize_sheet_game`                 | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.finalize_sheet_game` (DEFINER)                 | `publication/provider`  | 20261107213937 |
| `get_achievement_publication_state`   | dispute_id uuid, offset integer  | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_publication_state` (DEFINER)   | **não usada em src/**   | 20261025115754 |
| `get_achievement_publication_version` | dispute_id uuid, version integer | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_publication_version` (DEFINER) | `achievements/provider` | 20261025115754 |
| `get_game_publication_state`          | game_id uuid, offset integer     | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_publication_state` (DEFINER)          | `publication/provider`  | 20261024044610 |
| `get_game_publication_version`        | game_id uuid, version integer    | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_publication_version` (DEFINER)        | `publication/provider`  | 20261024044610 |
| `get_pdf_publication_preparation`     | source_id uuid                   | jsonb, stable   | authenticated + admin | wrapper → `private.get_pdf_publication_preparation` (DEFINER)     | `publication/provider`  | 20261024135915 |
| `publish_pdf_game`                    | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.publish_pdf_game` (DEFINER)                    | `publication/provider`  | 20261024092328 |
| `publish_sheet_game`                  | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.publish_sheet_game` (DEFINER)                  | `publication/provider`  | 20261024044610 |
| `save_pdf_publication_preparation`    | command jsonb                    | jsonb, volatile | authenticated + admin | wrapper → `private.save_pdf_publication_preparation` (DEFINER)    | `publication/provider`  | 20261024135915 |

### Regulamento, ocorrências, desistências e classificação

| função                                | parâmetros                            | retorno         | quem executa          | implementação                                                     | usada em (`src/…`)             | criada em      |
| ------------------------------------- | ------------------------------------- | --------------- | --------------------- | ----------------------------------------------------------------- | ------------------------------ | -------------- |
| `confirm_public_standings`            | command jsonb                         | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_public_standings` (DEFINER)            | `regulation/public-provider`   | 20261103102443 |
| `get_game_occurrence_state`           | game_id uuid, offset integer          | jsonb, volatile | authenticated + admin | wrapper → `private.get_game_occurrence_state` (DEFINER)           | `regulation/decision-provider` | 20261025001835 |
| `get_game_occurrence_version`         | game_id uuid, version integer         | jsonb, volatile | authenticated + admin | wrapper → `private.get_game_occurrence_version` (DEFINER)         | `regulation/decision-provider` | 20261025001835 |
| `get_registration_withdrawal_state`   | registration_id uuid, offset integer  | jsonb, volatile | authenticated + admin | wrapper → `private.get_registration_withdrawal_state` (DEFINER)   | `regulation/decision-provider` | 20261025003234 |
| `get_registration_withdrawal_version` | registration_id uuid, version integer | jsonb, volatile | authenticated + admin | wrapper → `private.get_registration_withdrawal_version` (DEFINER) | `regulation/decision-provider` | 20261025003234 |
| `get_regulation_draft`                | dispute_id uuid                       | jsonb, volatile | authenticated + admin | wrapper → `private.get_regulation_draft` (DEFINER)                | `regulation/provider`          | 20261107055642 |
| `get_regulation_state`                | dispute_id uuid, offset integer       | jsonb, volatile | authenticated + admin | wrapper → `private.get_regulation_state` (DEFINER)                | `regulation/provider`          | 20261024193855 |
| `get_regulation_version`              | dispute_id uuid, version integer      | jsonb, volatile | authenticated + admin | wrapper → `private.get_regulation_version` (DEFINER)              | `regulation/provider`          | 20261024193855 |
| `preview_public_standings`            | dispute_id uuid                       | jsonb, volatile | authenticated + admin | wrapper → `private.preview_public_standings` (DEFINER)            | `regulation/public-provider`   | 20261103102443 |
| `save_game_occurrence`                | command jsonb                         | jsonb, volatile | authenticated + admin | wrapper → `private.save_game_occurrence` (DEFINER)                | `regulation/decision-provider` | 20261025001835 |
| `save_registration_withdrawal`        | command jsonb                         | jsonb, volatile | authenticated + admin | wrapper → `private.save_registration_withdrawal` (DEFINER)        | `regulation/decision-provider` | 20261025003234 |
| `save_regulation`                     | command jsonb                         | jsonb, volatile | authenticated + admin | wrapper → `private.save_regulation` (DEFINER)                     | `regulation/provider`          | 20261024193855 |
| `save_regulation_draft`               | command jsonb                         | jsonb, volatile | authenticated + admin | wrapper → `private.save_regulation_draft` (DEFINER)               | `regulation/provider`          | 20261107055642 |

### Conquistas

| função                          | parâmetros                                                        | retorno         | quem executa          | implementação                                               | usada em (`src/…`)      | criada em      |
| ------------------------------- | ----------------------------------------------------------------- | --------------- | --------------------- | ----------------------------------------------------------- | ----------------------- | -------------- |
| `confirm_achievements`          | command jsonb                                                     | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_achievements` (DEFINER)          | `achievements/provider` | 20261025115754 |
| `get_achievement_draft_state`   | dispute_id uuid, offset integer                                   | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_draft_state` (DEFINER)   | **não usada em src/**   | 20261025114819 |
| `get_achievement_draft_version` | dispute_id uuid, version integer                                  | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_draft_version` (DEFINER) | `achievements/provider` | 20261025114819 |
| `get_achievement_workspace`     | dispute_id uuid, draft_offset integer, publication_offset integer | jsonb, volatile | authenticated + admin | wrapper → `private.get_achievement_workspace` (DEFINER)     | `achievements/provider` | 20261025120438 |
| `list_achievement_athletes`     | dispute_id uuid, query text, offset integer                       | jsonb, volatile | authenticated + admin | wrapper → `private.list_achievement_athletes` (DEFINER)     | `achievements/provider` | 20261025074640 |
| `save_achievement_draft`        | command jsonb                                                     | jsonb, volatile | authenticated + admin | wrapper → `private.save_achievement_draft` (DEFINER)        | `achievements/provider` | 20261025114819 |

### Perfis e carreira de atletas

| função                        | parâmetros                      | retorno         | quem executa          | implementação                                             | usada em (`src/…`)        | criada em      |
| ----------------------------- | ------------------------------- | --------------- | --------------------- | --------------------------------------------------------- | ------------------------- | -------------- |
| `confirm_player_profile`      | command jsonb                   | jsonb, volatile | authenticated + admin | wrapper → `private.confirm_player_profile` (DEFINER)      | `player-profile/provider` | 20261025215954 |
| `get_player_profile_proposal` | person_id uuid                  | jsonb, volatile | authenticated + admin | wrapper → `private.get_player_profile_proposal` (DEFINER) | `player-profile/provider` | 20261025215954 |
| `get_player_profile_state`    | person_id uuid, offset integer  | jsonb, volatile | authenticated + admin | wrapper → `private.get_player_profile_state` (DEFINER)    | `player-profile/provider` | 20261025215954 |
| `get_player_profile_version`  | person_id uuid, version integer | jsonb, volatile | authenticated + admin | wrapper → `private.get_player_profile_version` (DEFINER)  | `player-profile/provider` | 20261025215954 |
| `list_initial_player_cards`   | after uuid                      | jsonb, stable   | authenticated + admin | wrapper → `private.list_initial_player_cards` (DEFINER)   | `player-profile/provider` | 20261114002816 |

### Partidas, agenda, arbitragem e visibilidade

| função                         | parâmetros                                                                                                  | retorno         | quem executa          | implementação                                              | usada em (`src/…`)           | criada em      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | --------------- | --------------------- | ---------------------------------------------------------- | ---------------------------- | -------------- |
| `get_game`                     | id uuid                                                                                                     | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `games/provider`             | 20261023192926 |
| `get_game_editor`              | id uuid                                                                                                     | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_editor` (DEFINER)              | `games/officiating-provider` | 20261028163429 |
| `get_game_visibility`          | game_id uuid                                                                                                | jsonb, stable   | authenticated + admin | wrapper → `private.get_game_visibility` (DEFINER)          | `games/provider`             | 20261109163216 |
| `list_admin_games_filtered`    | dispute_id uuid, query text, offset integer, sort text, direction text, team_id uuid, state text, date date | jsonb, stable   | authenticated + admin | wrapper → `private.list_admin_games_filtered` (DEFINER)    | `games/provider`             | 20261119171932 |
| `list_admin_games_with_scores` | dispute_id uuid, query text, offset integer, sort text, direction text                                      | jsonb, stable   | authenticated + admin | wrapper → `private.list_admin_games_with_scores` (DEFINER) | `games/provider`             | 20261119164818 |
| `list_game_officials`          | query text, offset integer                                                                                  | jsonb, stable   | authenticated + admin | wrapper → `private.list_game_officials` (DEFINER)          | `games/officiating-provider` | 20261028163429 |
| `list_game_rounds`             | dispute_id uuid, query text, offset integer                                                                 | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `games/provider`             | 20261103174303 |
| `list_game_venues`             | query text, offset integer                                                                                  | jsonb, stable   | authenticated + admin | wrapper → `private.list_game_venues` (DEFINER)             | `games/provider`             | 20261027001504 |
| `list_games`                   | dispute_id uuid, query text, offset integer                                                                 | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | `games/provider`             | 20261023192926 |
| `list_games_ordered`           | dispute_id uuid, query text, offset integer, sort text, direction text                                      | jsonb, stable   | authenticated + admin | invoker; RLS admin das tabelas                             | **não usada em src/**        | 20261104185633 |
| `save_flexible_game_editor`    | command jsonb                                                                                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_flexible_game_editor` (DEFINER)    | `games/officiating-provider` | 20261107213937 |
| `save_game`                    | command jsonb                                                                                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_game` (DEFINER)                    | `games/provider`             | 20261023192926 |
| `save_game_editor`             | command jsonb                                                                                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_game_editor` (DEFINER)             | `games/officiating-provider` | 20261028163429 |
| `save_game_visibility`         | command jsonb                                                                                               | jsonb, volatile | authenticated + admin | wrapper → `private.save_game_visibility` (DEFINER)         | `games/provider`             | 20261109163216 |

### Funções públicas sem uso em `src/`

`get_achievement_draft_state`, `get_achievement_publication_state` (o app usa `get_achievement_workspace`), `get_confirmed_player_age`, `get_public_dispute_context`, `get_public_game` (substituída por `get_public_game_detail`), `get_public_player_profile`, `get_public_statistics_source` (legado mantido para leitores antigos, ADR 019), `list_admin_dispute_activity_catalog`, `list_admin_dispute_catalog`, `list_admin_disputes` (o app usa `list_admin_disputes_with_organizers`), `list_games_ordered`, `get_game_sheet_print` e `get_public_game_sheet_print` (usadas pelo código da PR #92) e as três `es_*` (usadas por outro aplicativo, fora deste repositório). Não remova sem conferir Workers antigos e o app da súmula eletrônica.

### Divergência com os tipos gerados

`src/server/database.types.ts` não contém: `es_normalize_snapshot`, `es_sync_operation`, `es_transfer_match`, `get_confirmed_player_age`, `get_game_sheet_print`, `get_game_visibility`, `save_game_visibility`, `get_public_dispute_context`, `get_public_dispute_status`, `list_public_catalog_games`. As tabelas `es_*` também não estão tipadas. `get_game_visibility`, `save_game_visibility`, `get_public_dispute_status` e `list_public_catalog_games` são chamadas pelo código sem tipo gerado. Regenerar os tipos é seguro, mas inclui as `es_*` e deve ser feito contra o ambiente que será usado.

## 7. Funções `private` por papel

- **Autorização e contexto**: `require_competition_admin`, `require_test_dispute`, `lock_dispute_root`, `preview_dispute_id` (lê `current_setting('bdb.preview_dispute')`, usado pela prévia de disputa de teste), `dispute_current_context`, `regulation_context`, `transfer_context`, `roster_reuse_context`, `person_contexts`.
- **Visibilidade pública**: `dispute_is_visible`, `game_is_public`, `dispute_has_game_drafts`, `preview_player_is_visible`, `dispute_listed_explicitly`, `public_visible_definition`, `has_public_player_evidence`.
- **Súmula**: `validate_sheet_document`, `compute_sheet_facts` (roteia v1/v2), `compute_sheet_facts_v1`, `compute_sheet_facts_v2`, `final_sheet_facts`, `final_sheet_facts_base`, `confirmed_sheet_guard`, `enrich_sheet_team_statistics*`, `public_game_period_detail`.
- **PDF**: `validate_pdf_parsed`, `pdf_publication_facts`, `pdf_number`, `pdf_text`.
- **Publicação/estatística**: `register_publication_source`, `on_confirmed_game_statistics`, `on_confirmed_player_games`, `refresh_confirmed_statistics`, `refresh_player_game`, `normalize_player_publication`, `publication_person`, `publish_sheet_game_before_collective_guard`, `replace_public_game_context`, `start_dispute_on_result`.
- **Classificação/regulamento**: `public_standings_candidate`, `valid_regulation_definition`, `valid_regulation_draft`, `valid_regulation_extras`, `regulation_integer`, `regulation_uuid`, `regulation_ids`, `regulation_reference`, `dispute_game_decision`, `dispute_pending_games`, `withdrawal_prior_games`.
- **Validadores de comando** (`valid_*`), **normalizadores** (`person_name_key`, `official_name_key`, `venue_key`, `public_search_key`, `classify_dispute_category`, `official_label`, `occurrence_reason`, `transfer_reason`, `achievement_*`, `profile_*`), **guardas de trigger** (`guard_*`, `*_immutable`, `record_dispute_activity`, `capture_game_venue`, `initialize_dispute_administration`, `registration_id_never_reused`).

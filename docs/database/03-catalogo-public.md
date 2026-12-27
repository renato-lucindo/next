# C1. Catálogo de tabelas — schema `public`

Fonte: catálogo do PostgreSQL do DEV (`nizmasjddyrhmevvfviz`) lido em 16/12/2026. Contagens são estimativas (`pg_class.reltuples`). Todas as tabelas têm RLS habilitado. "Admin" nas políticas significa `EXISTS (select 1 from public.admin_access a where a.user_id = auth.uid() and a.enabled)`.

Convenções do schema:

- Textos têm CHECK de tamanho, `btrim` e ausência de caracteres de controle.
- `version integer > 0` é o contador de concorrência otimista do registro; `saved_at` usa `clock_timestamp()`.
- Quase toda FK é `ON DELETE RESTRICT`: o banco não faz cascata de exclusão. Remoções passam por RPC.
- `authenticated` tem `SELECT` nas tabelas operacionais, mas a política só libera para admin. `anon` só lê as tabelas `published_*`. Observação: a lista de grants acima considera grants de tabela; há grants por coluna em `admin_access`. Nenhuma tabela operacional tem grant de escrita para `anon`/`authenticated` (exceto `es_*`, ver abaixo): toda escrita é por RPC `SECURITY DEFINER`.
- Os triggers `dispute_operation` (`private.guard_dispute_operation`) bloqueiam escrita quando a disputa está em estado que não admite operação (ver `dispute_administration`); `record_dispute_activity` alimenta `private.dispute_activity` (ordenação do catálogo admin).

---

## Controle de acesso

### `public.admin_access` (~1)

| coluna     | tipo        | null | default |
| ---------- | ----------- | ---- | ------- |
| singleton  | boolean     | não  | true    |
| user_id    | uuid        | não  |         |
| enabled    | boolean     | não  | true    |
| created_at | timestamptz | não  | now()   |

- PK `(singleton)` com `CHECK (singleton)`: **só pode existir uma linha**, ou seja, um único administrador. `UNIQUE (user_id)`, FK `user_id → auth.users(id)`.
- RLS: `admin_reads_own_enabled_access` — authenticated lê a própria linha se `enabled`.
- Grant **por coluna**: `authenticated` pode ler só `user_id` e `enabled` (o Worker consulta `/rest/v1/admin_access?select=user_id,enabled&user_id=eq.<uid>` em `src/access/provider.ts` para autorizar a sessão). Dentro do banco, as funções conferem `exists(select from public.admin_access where user_id = auth.uid() and enabled)` diretamente ou via `private.require_competition_admin()` (que também faz `for share` para serializar com uma revogação).

---

## Competição e estrutura

### `public.championships` (~3)

| coluna       | tipo        | null | default           |
| ------------ | ----------- | ---- | ----------------- |
| id           | uuid        | não  |                   |
| name         | text        | não  |                   |
| version      | integer     | não  | 1                 |
| saved_at     | timestamptz | não  | clock_timestamp() |
| organizer_id | uuid        | sim  |                   |

- PK `id`; FK `organizer_id → private.competition_organizers(id)`.
- Índices: `(organizer_id)`, `(saved_at desc, id)`.
- RLS: admin lê. Triggers: `audit_championship_name` (grava em `private.competition_administration_audit`), `guard_championship_organizer`, `record_dispute_activity` (2x).
- O organizador é a "marca" (federação/liga) usada em impressão e área pública.

### `public.seasons` (~2)

| coluna          | tipo    | null          |
| --------------- | ------- | ------------- |
| id              | uuid    | não           |
| championship_id | uuid    | não           |
| year            | integer | não (1..9999) |

- `UNIQUE (championship_id, year)`; FK → `championships`. Sem `version`: a temporada é imutável na prática; trigger `protect_season_year` (`private.guard_season_year`) trava o ano quando a primeira disputa da temporada passa a ter uso (ADR 023; erro `PT409 season_year_locked`).

### `public.disputes` (~11)

| coluna        | tipo     | null | default                                                        |
| ------------- | -------- | ---- | -------------------------------------------------------------- |
| id            | uuid     | não  |                                                                |
| season_id     | uuid     | não  |                                                                |
| gender        | text     | não  | `masculino` \| `feminino`                                      |
| category      | text     | não  |                                                                |
| division      | text     | sim  |                                                                |
| category_kind | text     | sim  | gerada: `private.classify_dispute_category(category)->>'kind'` |
| category_age  | smallint | sim  | gerada: `...->>'age'`                                          |

- Índice único `dispute_context_unique (season_id, gender, lower(category), coalesce(lower(division),''))`: não existem duas disputas com o mesmo contexto na temporada.
- Triggers: `initialize_dispute_administration` (cria a linha em `private.dispute_administration`), `normalize_dispute_category`, `protect_dispute_identity` (`guard_dispute_identity`): naipe/categoria/divisão são editáveis só até a primeira inscrição, jogo, fonte, regulamento, configuração ou conquista (ADR 023; `PT409 dispute_identity_locked`), `record_dispute_activity`.
- Não tem `version` própria: a versão administrativa fica em `private.dispute_administration.version`; a configuração de formato em `private.competition_setups`.

### `public.teams` (~4)

| coluna       | tipo        | null        | default           |
| ------------ | ----------- | ----------- | ----------------- |
| id           | uuid        | não         |                   |
| name         | text        | não         |                   |
| abbreviation | text        | sim (1..12) |                   |
| version      | integer     | não         | 1                 |
| saved_at     | timestamptz | não         | clock_timestamp() |

- Cadastro global da equipe (independente de competição). Índice `(lower(name), id)`.

### `public.registrations` (~2 no estimador; contar antes de usar)

| coluna     | tipo        | null | default           |
| ---------- | ----------- | ---- | ----------------- |
| id         | uuid        | não  |                   |
| dispute_id | uuid        | não  |                   |
| team_id    | uuid        | não  |                   |
| name       | text        | não  |                   |
| version    | integer     | não  | 1                 |
| saved_at   | timestamptz | não  | clock_timestamp() |

- Inscrição de uma equipe numa disputa. `name` é o nome **naquela disputa** (pode diferir de `teams.name`).
- `UNIQUE (id, dispute_id)` existe para FKs compostas: `games`, `roster_entries`, `staff_entries` referenciam `(registration_id, dispute_id)`, o que garante no banco que a inscrição pertence à mesma disputa.
- Trigger `registration_id_never_reused`: um id removido (em `private.registration_removals`) nunca volta a ser usado.

---

## Pessoas e vínculos

### `public.persons` (~247)

| coluna                    | tipo        | null | default                                                                     |
| ------------------------- | ----------- | ---- | --------------------------------------------------------------------------- |
| id                        | uuid        | não  |                                                                             |
| name                      | text        | não  |                                                                             |
| name_key                  | text        | sim  | `private.person_name_key(name)` (chave normalizada para busca/deduplicação) |
| nickname                  | text        | sim  |                                                                             |
| public_birth_year         | integer     | sim  |                                                                             |
| height_cm, weight_kg      | numeric     | sim  |                                                                             |
| position                  | text        | sim  |                                                                             |
| dominant_hand             | text        | sim  | `left`/`right`/`both`                                                       |
| origin_city, origin_state | text        | sim  |                                                                             |
| biography                 | text        | sim  | até 4000                                                                    |
| version                   | integer     | não  | 1                                                                           |
| saved_at                  | timestamptz | não  | clock_timestamp()                                                           |

- Identidade global. Não tem sexo, nascimento nem registro federativo (ficam em `private.athletes`). Índice `(name_key, id)`.
- `public_birth_year` é o ano que pode ser exibido; a data exata fica privada.

### `public.coaches` (~0)

- `person_id` (PK, FK → `persons`) e `removed_at` (timestamptz, nulo enquanto o papel vale). Marca a pessoa como apta a compor comissão técnica; `staff_entries.person_id` referencia esta tabela.

### `public.roster_entries` (~355)

| coluna          | tipo        | null | default           |
| --------------- | ----------- | ---- | ----------------- |
| id              | uuid        | não  |                   |
| registration_id | uuid        | não  |                   |
| dispute_id      | uuid        | não  |                   |
| person_id       | uuid        | não  |                   |
| jersey          | text        | sim  |                   |
| started_at      | timestamptz | não  | clock_timestamp() |
| ended_at        | timestamptz | sim  |                   |
| version         | integer     | não  | 1                 |
| saved_at        | timestamptz | não  | clock_timestamp() |

- FK `person_id → private.athletes(person_id)` (só atletas entram em elenco); FK composta `(registration_id, dispute_id) → registrations`.
- `jersey ~ '^(00|0|[1-9][0-9]?)$'` (texto: "00" ≠ "0").
- Únicos parciais: `one_active_registration_per_dispute (person_id, dispute_id) where ended_at is null` — **um atleta tem no máximo um vínculo ativo por disputa**; `one_active_jersey_per_registration (registration_id, jersey) where ended_at is null`.
- Trigger `roster_transfer_required` (`guard_roster_transfer_insert`): inserir um vínculo para quem já teve vínculo na disputa exige o fluxo de transferência.
- Vínculo encerrado (`ended_at`) é histórico; nunca é apagado se já foi usado em súmula.

### `public.staff_entries` (~0 no estimador)

| coluna          | tipo        | null | default               |
| --------------- | ----------- | ---- | --------------------- |
| id              | uuid        | não  |                       |
| registration_id | uuid        | não  |                       |
| dispute_id      | uuid        | não  |                       |
| person_id       | uuid        | não  |                       |
| role            | text        | não  | `head` \| `assistant` |
| started_at      | timestamptz | não  | clock_timestamp()     |
| ended_at        | timestamptz | sim  |                       |
| version         | integer     | não  | 1                     |
| saved_at        | timestamptz | não  | clock_timestamp()     |

- FK `person_id → coaches`; FK composta para `registrations`. Único parcial `(registration_id, person_id) where ended_at is null`. Desde `20261031001748` a inscrição pode ter mais de um membro por papel.

---

## Partidas e súmulas

### `public.games` (~73)

| coluna                                     | tipo                   | null                           | default                                         |
| ------------------------------------------ | ---------------------- | ------------------------------ | ----------------------------------------------- |
| id                                         | uuid                   | não                            |                                                 |
| dispute_id                                 | uuid                   | não                            |                                                 |
| home_registration_id, away_registration_id | uuid                   | não                            |                                                 |
| scheduled_date                             | date                   | sim                            |                                                 |
| scheduled_time                             | time                   | sim (exige data; segundos = 0) |                                                 |
| venue                                      | text                   | sim (1..160)                   |                                                 |
| game_number                                | text                   | sim (1..40)                    |                                                 |
| state                                      | text                   | não                            | `scheduled` \| `finished`                       |
| version                                    | integer                | não                            | 1                                               |
| saved_at                                   | timestamptz            | não                            | clock_timestamp()                               |
| started_at, ended_at                       | timestamp **sem fuso** | sim                            | horários reais; `ended_at > started_at` e ≤ 24h |
| stage_kind                                 | text                   | não                            | `round_robin` \| `knockout`                     |
| round_number                               | integer                | sim (>0)                       |                                                 |
| knockout_stage                             | text                   | sim (só se `knockout`)         |                                                 |

- `UNIQUE (id, dispute_id)`; FKs compostas `(home|away_registration_id, dispute_id) → registrations(id, dispute_id)`; `home <> away`.
- Índices: `(dispute_id, scheduled_date, scheduled_time, id)`, `(dispute_id, round_number)` parcial, e por inscrição.
- Triggers: `capture_game_venue` (alimenta `private.game_venues` para autocompletar), `dispute_operation`, `game_sheet_context` / `pdf_review_game_context` / `published_game_context` (impedem mudar mandante/visitante/disputa de uma partida que já tem súmula, revisão de PDF ou publicação), `regulation_group_opponents` (respeita grupos do regulamento), `record_dispute_activity`.
- Placar **não** é coluna: vem da súmula (`compute_sheet_facts`) ou da publicação (`published_games.snapshot`).

### `public.game_sheets` (~38; 40 jogos com súmula em 16/12)

| coluna         | tipo        | null                 | default           |
| -------------- | ----------- | -------------------- | ----------------- |
| game_id        | uuid        | não (PK, FK → games) |                   |
| document       | jsonb       | não                  |                   |
| staff_snapshot | jsonb       | não                  |                   |
| version        | integer     | não                  | 1                 |
| confirmed      | boolean     | não                  | false             |
| saved_at       | timestamptz | não                  | clock_timestamp() |

- Uma súmula por partida. `document` é a súmula completa (ver capítulo de súmula). `staff_snapshot` guarda nomes/ids de técnico, assistente e capitão no momento da gravação. `confirmed` marca súmula final (pré-requisito para publicar por súmula).
- Triggers: `dispute_operation`, `record_dispute_activity`, `sheet_jersey_authorship` (`guard_sheet_jersey_authorship`, protege números editados na súmula).

### `public.game_sheet_entries` (~885)

| coluna          | tipo    | null                                                   |
| --------------- | ------- | ------------------------------------------------------ |
| game_id         | uuid    | não                                                    |
| roster_entry_id | uuid    | não                                                    |
| registration_id | uuid    | não — **inscrição da equipe**, não registro federativo |
| person_id       | uuid    | não                                                    |
| side            | text    | não (`home`/`away`)                                    |
| jersey          | text    | não                                                    |
| ordinal         | integer | não (1..24)                                            |
| person_snapshot | jsonb   | não                                                    |

- PK `(game_id, roster_entry_id)`; únicos `(game_id, ordinal)`, `(game_id, person_id)`, `(game_id, side, jersey)`.
- Projeção relacional dos participantes de `document.participants`, mantida pela RPC de gravação. **Não tem `starter` nem `played`**: esses ficam no JSON.

---

## PDFs

### `public.pdf_sources` (~0 no DEV)

Colunas: `id`, `dispute_id`, `filename` (termina em `.pdf`, 5..160), `sha256` (único, hex 64), `byte_size` (5..10 MiB), `page_count` (1..4), `parsed jsonb` (extração), `storage_path` (default `sources/<id>.pdf`, único), `ready bool`, `version` (CHECK: `1` se não pronto, `2` se pronto), `created_by → auth.users`, `saved_at`.

- `version` aqui é estado do upload em duas fases (1 = registrado, 2 = arquivo confirmado no bucket), não contador livre.

### `public.pdf_reviews` (~0)

Colunas: `source_id` (PK, FK → pdf_sources), `dispute_id`, `game_id?` (FK composta → games), `document jsonb` (revisão humana dos dados extraídos), `version`, `saved_at`, `saved_by → auth.users`.

---

## Projeções publicadas (leitura pública)

Todas têm `SELECT` para `anon` e `authenticated`, filtrado por política. São **projeções** escritas por RPCs/triggers; nunca escreva nelas.

| tabela                             | PK                      | conteúdo                                                                                                                                  | política de leitura                                                          |
| ---------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `published_games` (~25)            | `game_id`               | versão vigente publicada: `version`, `snapshot`, `published_at`. FK `(game_id, version) → private.game_publication_versions` (deferrable) | `private.game_is_public(game_id)`                                            |
| `published_statistics` (~3)        | `dispute_id`            | cabeçalho da versão de estatística confirmada (`kind = confirmed-statistics-head-v1`, `gameCount`, `minimumSeconds`, `confirmedAt`)       | `private.dispute_is_visible(dispute_id)`                                     |
| `published_statistics_games` (~25) | `(game_id, dispute_id)` | quais publicações de partida entram na estatística e em que fase                                                                          | `game_is_public(game_id)`                                                    |
| `published_player_games` (~893)    | `(person_id, game_id)`  | linha de estatística por atleta/partida (`kind = confirmed-player-game-v1`), com `publication_version` e `statistics_version`             | `game_is_public(game_id)`                                                    |
| `published_player_profiles` (~53)  | `person_id`             | cartão público do atleta; CHECK proíbe `dominantHand`, `biography`, `birthDate`, `federationRegistration` no snapshot                     | `private.preview_player_is_visible(person_id)`                               |
| `published_achievements` (~0)      | `dispute_id`            | conquistas confirmadas da disputa                                                                                                         | `dispute_is_visible(dispute_id) and not dispute_has_game_drafts(dispute_id)` |

Triggers relevantes em `published_games`: `confirmed_game_statistics` e `confirmed_player_games` (propagam para as tabelas de estatística quando a publicação muda), `first_dispute_result` (`start_dispute_on_result`: o primeiro resultado publicado move a disputa para "em andamento").

**Classificação pública** não tem tabela `public.*` própria: a versão confirmada fica em `private.public_standings_versions/heads` e é lida por RPC.

---

## Subsistema `es_*` (súmula eletrônica isolada)

Criado pelas migrations `esumula_isolated_schema`, `copa_es_catalog`, `operation_protocol`, `refinement_v3*` e `transfer_constraints`. Até 16/12/2026 elas existiam só no banco; desde a PR #94 estão em `supabase/migrations`. O aplicativo cliente da súmula eletrônica continua fora deste repositório.

| tabela                                                                  | PK         | chaves                                 | observação                                              |
| ----------------------------------------------------------------------- | ---------- | -------------------------------------- | ------------------------------------------------------- |
| `es_catalog`                                                            | `owner_id` | FK → auth.users                        | catálogo (ex.: Copa ES) do usuário, `data jsonb`        |
| `es_teams` (~36)                                                        | `id`       | `UNIQUE (id, owner_id)`                | CHECK `data->>'ownerId' = owner_id`                     |
| `es_players` (~425), `es_staff` (~32)                                   | `id`       | FK `(team_id, owner_id) → es_teams`    |                                                         |
| `es_matches` (~2)                                                       | `id`       | `UNIQUE (id, owner_id)`; `device_id`   | CHECK `data->>'ownerId'`, `data->>'deviceId'` coerentes |
| `es_match_teams`, `es_participants`, `es_periods`, `es_event_revisions` | `id`       | FK `(match_id, owner_id) → es_matches` |                                                         |
| `es_events` (~184)                                                      | `id`       | `UNIQUE (match_id, seq)`, `seq > 0`    | eventos ordenados                                       |
| `es_sync_receipts` (~156)                                               | `id`       | `entity_id`, `revision`                | recibos de sincronização (idempotência do dispositivo)  |

- Todas têm `revision integer` e `data jsonb`. RLS `es_owner`: `authenticated` faz **ALL** onde `auth.uid() = owner_id`. São as **únicas** tabelas com grant de escrita direta para `authenticated`.
- Não há FK para `games`, `registrations` ou `persons`: é um modelo separado (ver capítulo de fluxos).

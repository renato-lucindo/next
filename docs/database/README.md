# Arquitetura do banco — Base do Basquete

Auditoria de **somente leitura** feita em 16/12/2026 no Supabase de desenvolvimento (`nizmasjddyrhmevvfviz`, PostgreSQL 17.12), cruzada com as 86 migrations da `main` (`5c9605b`), as ADRs em `docs/decisoes/` e o código em `src/`. Nenhum dado, schema, função, política ou permissão foi alterado. Este é o **único banco em uso**: o projeto `yjnbemfeyjhxhomprlnm` está abandonado (confirmado pelo responsável em 16/12/2026) e não foi auditado.

> **Atualização 16/12/2026 (PR #94, aplicada no banco):** papel do árbitro normalizado para `referee`, migrations do repo reconciliadas com o banco (versões e `es_*`), políticas explícitas nas tabelas privadas sem política, índices de FK e `save_*_administration` no padrão wrapper → `private`. Os trechos abaixo já refletem isso. A e-súmula atual (`es_*`) será descontinuada.

| capítulo                                                  | arquivo                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| A. Visão geral, I. Guia, J. Lacunas, resumo de riscos     | este arquivo                                                 |
| B. Diagramas Mermaid                                      | [01-diagramas.md](01-diagramas.md)                           |
| C1. Catálogo de tabelas `public`                          | [03-catalogo-public.md](03-catalogo-public.md)               |
| C2. Catálogo de tabelas `private`                         | [04-catalogo-private.md](04-catalogo-private.md)             |
| D. Funções RPC, envelope de comandos, erros               | [05-funcoes-rpc.md](05-funcoes-rpc.md)                       |
| E/F. Fluxos operacionais, súmula, contratos e regras      | [06-fluxos-e-regras.md](06-fluxos-e-regras.md)               |
| G. Segurança                                              | [07-seguranca.md](07-seguranca.md)                           |
| H. Ambientes, repositório × DEV, histórico das migrations | [08-ambientes-e-migrations.md](08-ambientes-e-migrations.md) |

Este é um retrato de uma data. Ao mudar o banco, atualize o capítulo afetado ou registre que ele ficou desatualizado.

---

## A. Visão geral

### Schemas

| schema                                                               | papel                                                                                                                                                                                                                                                                  | acesso                                         |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `public` (32 tabelas, 134 funções)                                   | entidades operacionais (competição, pessoas, elenco, partidas, súmulas, PDFs), projeções publicadas (`published_*`), controle de acesso (`admin_access`), subsistema `es_*` e **todas as RPCs**                                                                        | exposto pela Data API; RLS em todas as tabelas |
| `private` (69 tabelas, 208 funções)                                  | dados sensíveis de atleta, cadastros auxiliares (organizadoras, oficiais, locais), recibos de comando, versões imutáveis, publicações, regulamento, ocorrências, estatísticas, conquistas, perfis, administração da disputa; implementação `SECURITY DEFINER` das RPCs | **não exposto**; só via funções                |
| `auth`, `storage`                                                    | infraestrutura Supabase (usuários; bucket `boxscore-sources`)                                                                                                                                                                                                          | não modificar diretamente                      |
| `extensions`, `vault`, `realtime`, `graphql*`, `supabase_migrations` | gerenciados                                                                                                                                                                                                                                                            | —                                              |

Não há views nos schemas `public`/`private`.

### Princípios de arquitetura (ADR 005 e seguintes)

1. **Escrita só por comando**: cada operação é uma RPC `public.<ação>(p_command jsonb)`; quase todas delegam para `private.<ação>` `SECURITY DEFINER` (exceção: as `es_*`, invoker com RLS do dono). Ela autoriza (admin fresco), valida, trava, confere versão, grava recibo idempotente e aplica tudo numa transação.
2. **Leitura administrativa** por RPC ou RLS "admin lê"; **leitura pública** só de projeções explicitamente publicadas (`published_*`) ou de RPCs públicas que filtram por visibilidade.
3. **Histórico imutável**: publicações, regulamentos, ocorrências, desistências, conquistas, perfis, estatísticas e recibos nunca são editados; criam nova versão e movem um _head_.
4. **Snapshots da ocasião**: nomes, camisas e participantes ficam congelados em cada súmula/publicação; o cadastro atual não reescreve o passado.
5. **Regras no banco**: validação da súmula, fatos (placar, faltas, exclusões), elegibilidade, travas de contexto e visibilidade estão no PostgreSQL. O Worker revalida com Zod e o motor TS, mas o banco é a autoridade.
6. **Um administrador**: `admin_access` é singleton.

### Módulos

| módulo                      | tabelas principais                                                                                                                                        | RPCs de entrada                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Competição                  | `championships`, `seasons`, `disputes`, `private.dispute_administration`, `private.competition_setups`, `private.competition_organizers`                  | `save_competition`, `save_*_administration`, `save_competition_setup`                                                          |
| Equipes e inscrições        | `teams`, `registrations`, `private.registration_removals`                                                                                                 | `save_team`, `save_registration`, `remove_registration`                                                                        |
| Pessoas e elenco            | `persons`, `private.athletes`, `coaches`, `roster_entries`, `staff_entries`, `private.roster_transfers`, `private.roster_reuse_*`, `private.text_reviews` | `save_person`, `save_roster_entry`, `save_staff_entry`, `transfer_roster_entry`, `apply_roster_reuse`, `confirm_text_row`      |
| Partidas e arbitragem       | `games`, `private.game_officials`, `private.game_official_assignments`, `private.game_venues`, `private.game_visibility_*`                                | `save_game`, `save_game_editor`, `save_game_visibility`                                                                        |
| Súmula                      | `game_sheets`, `game_sheet_entries`                                                                                                                       | `save_game_sheet`, `get_game_sheet`, `get_game_sheet_print`                                                                    |
| PDF                         | `pdf_sources`, `pdf_reviews`, `private.pdf_publication_preparations`, bucket `boxscore-sources`                                                           | `prepare_pdf_source`, `finish_pdf_source`, `save_pdf_review`, `save_pdf_publication_preparation`                               |
| Publicação                  | `private.game_publication_*`, `private.publication_sources`, `published_games`                                                                            | `publish_sheet_game`, `publish_pdf_game`, `finalize_*`, `confirm_game_stages`                                                  |
| Estatísticas                | `private.statistics_publication_*`, `published_statistics*`, `published_player_games`                                                                     | (automático na publicação) `get_public_statistics_head/page`                                                                   |
| Regulamento e classificação | `private.regulation_*`, `private.game_occurrence_*`, `private.registration_withdrawal_*`, `private.public_standings_*`                                    | `save_regulation*`, `save_game_occurrence`, `save_registration_withdrawal`, `confirm_public_standings`, `get_public_standings` |
| Conquistas e perfis         | `private.achievement_*`, `published_achievements`, `private.player_profile_versions`, `published_player_profiles`                                         | `save_achievement_draft`, `confirm_achievements`, `confirm_player_profile`                                                     |
| Súmula eletrônica isolada   | `es_*`                                                                                                                                                    | `es_sync_operation`, `es_transfer_match`                                                                                       |

### Volume no DEV (16/12/2026)

Contagens diretas: 3 campeonatos, 11 disputas (1 pública `legacy` em andamento, 3 privadas em andamento, 7 privadas planejadas, nenhuma de teste), 15 equipes, 34 inscrições, 295 pessoas (280 atletas, 196 com registro federativo, 17 técnicos), 428 vínculos de elenco, 38 vínculos de comissão, 73 partidas, 40 súmulas (39 confirmadas) com 907 participantes, 39 partidas publicadas (84 versões, todas por súmula), 31 oficiais, 148 designações, 1 regulamento, 1 classificação pública confirmada, 5 configurações flexíveis, 0 PDFs, 0 conquistas, 66 perfis publicados. Os números `~N` nos catálogos C1/C2 são estimativas do PostgreSQL e podem estar abaixo do real.

---

## I. Guia para desenvolvedores e agentes

### Onde está cada informação

| preciso de…                                       | fonte oficial                                                                                                | como ler                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Nome/apelido da pessoa                            | `public.persons`                                                                                             | `get_person`, `list_persons` (admin)                                                         |
| Sexo, data de nascimento, **registro federativo** | `private.athletes` (por `person_id`)                                                                         | RPC admin específica; impressão: `get_game_sheet_print().federationRegistrations[person_id]` |
| Camisa do atleta na equipe                        | `roster_entries.jersey` (vínculo ativo)                                                                      | `list_roster`, `get_roster_entry`                                                            |
| Camisa no jogo                                    | `document.participants[].jersey` / `game_sheet_entries.jersey`; publicada: `game_publication_entries.jersey` | `get_game_sheet`, `get_game_publication_version`                                             |
| Titulares / quem jogou                            | `game_sheets.document.participants[].starter` / `.played`                                                    | `get_game_sheet`                                                                             |
| Capitão, técnico, assistente do jogo              | `document.staff.<lado>` (ids) + `game_sheets.staff_snapshot` (nomes)                                         | `get_game_sheet`                                                                             |
| Árbitros e mesa                                   | `private.game_official_assignments` (+ `game_officials`)                                                     | `get_game_editor`, `get_game_sheet_print().officials`                                        |
| Placar, parciais, faltas, exclusões               | calculado: `private.compute_sheet_facts(document)`; publicado: `published_games.snapshot`                    | `get_game_publication_state`, `list_admin_games_with_scores`, `get_public_game_detail`       |
| Equipe "dona" de um jogo                          | `games.home_registration_id` / `away_registration_id` → `registrations` (nome da inscrição) → `teams`        | `get_game`                                                                                   |
| Organizadora/federação                            | `private.competition_organizers` via `championships.organizer_id`                                            | `get_competition_with_organizer`                                                             |
| Status/visibilidade da disputa                    | `private.dispute_administration`                                                                             | `get_dispute_administration`                                                                 |
| Jogo é público?                                   | `private.game_is_public(game_id)`                                                                            | leituras públicas já aplicam                                                                 |
| Classificação                                     | calculada no Worker a partir de `private.public_standings_versions` + resultados publicados                  | `get_public_standings`, `preview_public_standings`                                           |
| Estatística de atleta                             | `published_player_games` (+ head `published_statistics`)                                                     | `get_public_statistics_head/page`                                                            |
| Local do jogo                                     | `games.venue` (texto); sugestões em `private.game_venues`                                                    | `list_game_venues`                                                                           |

### Antes de implementar

1. Procure a RPC existente no [catálogo D](05-funcoes-rpc.md#6-catálogo-das-funções-públicas) e o fluxo em [E](06-fluxos-e-regras.md). Para impressão de súmula, avalie `get_game_sheet_print` antes de criar outra consulta, mas ela só existe onde a migration `game_sheet_print` foi aplicada (hoje: DEV e branch `codex/sumula-pdf`, não a `main`); confira com `select to_regprocedure('public.get_game_sheet_print(uuid)')` no ambiente alvo.
2. Antes de dizer que um dado não existe, procure: colunas `public` **e** `private`, chaves dentro de `document`/`snapshot`/`payload` JSONB, `*_snapshot`, versões históricas e funções `private.*`.
3. Não confunda: pessoa (`persons`) × atleta (`athletes`) × inscrição (`registrations`) × vínculo (`roster_entries`) × participação no jogo (`participants`/`game_sheet_entries`) × participação publicada (`game_publication_entries`); comissão (`staff_entries`) × arbitragem (`game_official_assignments`); `registration_id` (UUID da inscrição) × registro federativo (6 dígitos) × camisa.
4. Escreva sempre pela RPC. Nunca faça `insert/update/delete` direto em tabela de domínio, nem com `service_role`.
5. Nova regra de cálculo da súmula: implemente no SQL (`compute_sheet_facts_v2` via migration nova) e no motor TS juntos, com testes de paridade; nunca só no TypeScript.
6. Não altere o formato de `document` sem nova `formatVersion` e compatibilidade com documentos antigos.
7. Mudança de schema = migration nova (nunca editar aplicada). Funções de leitura no DEV têm autorização permanente (CONTRIBUTING.md); qualquer outra DDL, dado ou deploy exige autorização explícita.
8. Novas RPCs: wrapper `public` invoker + `private` DEFINER com `search_path=''`, `revoke all … from public, anon, authenticated, service_role` e `grant execute` mínimo; `PT403` antes de qualquer leitura; `PT409` para conflito.
9. Ao ler dados para o público, passe por `game_is_public`/`dispute_is_visible` e nunca inclua campos da lista de [G4](07-seguranca.md#g4-o-que-nunca-sai-para-o-público).
10. Confirme o ambiente: o único banco em uso é `nizmasjddyrhmevvfviz`; o projeto `yjnbemfeyjhxhomprlnm` está abandonado.

### Exemplos de chamada (Worker → PostgREST)

```http
POST /rest/v1/rpc/get_game_sheet_print
Authorization: Bearer <JWT do admin>
apikey: <chave publicável>
Content-Type: application/json

{ "p_game_id": "<uuid da partida>" }
```

```http
POST /rest/v1/rpc/save_game_sheet
{ "p_command": { "requestId": "<uuid novo>", "gameId": "<uuid>", "gameVersion": 4, "baseVersion": 2,
                 "document": { "formatVersion": 2, "rulesVersion": "FIBA_2024", "periods": 4,
                               "participants": [ … ], "staff": { "home": { … }, "away": { … } }, "events": [ … ] },
                 "confirm": false, "reason": "" } }
→ 200 { "requestId": "…", "version": 3, "confirmed": false }
→ 409 { "code": "PT409", "message": "version_conflict" }   (recarregar e reaplicar a edição)
```

---

## J. Lacunas e pontos não esclarecidos

1. **Projeto `yjnbemfeyjhxhomprlnm` abandonado.** Não é usado e não foi auditado (a conexão também não tinha permissão). O único banco é `nizmasjddyrhmevvfviz`.
2. ~~`referee` × `crewchief`~~: **resolvido** em 16/12 (migration `20261216173637_official_role_referee`). Origem da carga com `crewchief` continua desconhecida; uma nova carga com esse valor será recusada pelo CHECK.
3. **Subsistema `es_*`**: será descontinuado (decisão do responsável, 16/12). As migrations agora estão no repositório; o aplicativo cliente não. Não há fluxo de transferência para `games`/`game_sheets` encontrado no banco; se existir, está fora do banco (outro app/Worker). `es_catalog` foi semeado uma vez a partir de um campeonato.
4. **`game_sheet_print`** só no DEV e na branch `codex/sumula-pdf`, com timestamp de arquivo diferente do registrado.
5. ~~Diferença de 5 caracteres em `game_occurrences`~~: era só fim de linha (CRLF); conteúdo idêntico.
6. Assinaturas exatas de payload/retorno de cada uma das 134 RPCs não foram transcritas: os contratos completos estão nos schemas Zod de `src/<módulo>/*contract.ts` e nas funções `private.valid_*`. Este documento detalha só os contratos críticos.
7. Algumas funções públicas não são usadas pelo app atual (lista em D); não se sabe se Workers antigos ainda dependem delas.
8. Semântica completa de `compute_sheet_facts_v1` × `_v2` (cada código de evento, regras de exclusão, cotas de tempo debitado) foi resumida a partir da estrutura de saída e das ADRs, não auditada linha a linha.
9. Nos catálogos, `~N` é estimativa (`reltuples`); as contagens da seção A são diretas.
10. Os números do briefing (32/69 tabelas, 92 políticas, 107 triggers, PostgreSQL 17.12, bucket) foram conferidos e batem no DEV.

---

## Resumo: descobertas, contratos sensíveis e riscos

**Descobertas principais**

- O banco é orientado a comandos: 134 RPCs públicas, quase todas wrappers de funções `private` `SECURITY DEFINER`; nenhuma escrita direta de cliente fora de `es_*`.
- Toda escrita de um campeonato é serializada por lock da raiz (`guard_dispute_operation`), com recibos idempotentes e `PT409` para conflito.
- Dados públicos vêm só de projeções publicadas e passam por três filtros: disputa visível, jogo não-draft, disputa não cancelada (salvo publicado/W.O.).
- A súmula vive em JSONB (`document`) com dois formatos coexistindo (legado sem `formatVersion` e v2), e os fatos são calculados no banco.
- Registro federativo e dados sensíveis de atleta ficam em `private.athletes`; nunca vão para projeções públicas.

**Contratos que merecem atenção**

- `save_game_sheet` nunca confirma (`confirm:false`); confirmar é publicar.
- `publish_sheet_game`/`publish_pdf_game`: uma transação que também gera estatísticas, partidas por atleta e muda o status da disputa.
- `save_game_editor`: agenda + arbitragem juntos; papéis com dependência de sequência.
- `get_game_sheet_print`: retorno consolidado para impressão, admin, só DEV.
- Leituras públicas devolvem `null` em vez de erro quando algo não é visível.

**Riscos para quem for desenvolver**

1. Usar o projeto abandonado `yjnbemfeyjhxhomprlnm` por engano: o único banco é `nizmasjddyrhmevvfviz`.
2. Gravar papéis de arbitragem fora de `referee`/`umpire1`/`umpire2`/`scorer`/`timer`/`shotClock`: o CHECK recusa.
3. Confundir `registration_id` com registro federativo, ou `played` com `starter`.
4. Recalcular placar/faltas em TS e divergir do banco.
5. Converter documentos de súmula legados para v2.
6. Escrever direto nas tabelas (quebra recibos, versões, locks, estatísticas e auditoria).
7. Expor o schema `private` ou usar `service_role` para "facilitar".
8. Rodar `supabase db push` sem reconciliar as 12 versões com timestamp diferente e as 7 migrations que só existem no DEV.
9. Misturar `es_matches` com `games`: são modelos independentes, sem FK.

# G. Segurança: RLS, privilégios e dados públicos

Estado do DEV em 16/12/2026. Decisões de origem: ADR 003, 004, 005, 011, 013, 017, 023.

## G1. Modelo

- **Um único administrador + operadores com escopo**: `public.admin_access` mantém PK `singleton = true` para o administrador pleno (fail-closed). Desde 21/12/2026, `public.operator_access` registra operadores com papel `game_operator` (`enabled = true`), também verificado **dentro de cada transação** (não cacheado no JWT), com leitura operacional e escritas restritas (novos atletas/vínculos ativos, jogos em aberto com trava de confronto em jogos preexistentes, súmula/publicação/W.O. e correção de jogos publicados pelo próprio operador dentro de 24h).
- **Sem `service_role` na aplicação**: o Worker chama o PostgREST com a chave publicável e o JWT do usuário (`src/access/provider.ts`). O browser não recebe JWT nem chave privilegiada; a sessão fica no Worker/Durable Object (ADR 004).
- **Sem escrita direta em tabela**: nenhum grant de `INSERT/UPDATE/DELETE` para `anon` ou `authenticated` nas tabelas de domínio. Exceção: tabelas `es_*` (dono escreve as próprias linhas).
- **Schema `private` não exposto** pela Data API (`config.toml`: `schemas = ["public"]`).
- Funções `SECURITY DEFINER` sempre com `search_path = ''` e nomes qualificados; não executam SQL dinâmico com dados do usuário (ADR 005). Exceções a conhecer: `es_sync_operation` usa `format('… es_%I …')` com nomes de tabela fixos de uma lista interna; `get_public_game_detail` usa `execute` com função fixa.

## G2. RLS por tabela

| grupo                                                                                                                                                                           | política                                                                        | quem lê                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------- |
| Tabelas operacionais `public` (championships, seasons, disputes, teams, registrations, persons, coaches, roster_entries, staff_entries, games, game_sheets, game_sheet_entries) | `admin_reads_*` via `private.has_panel_read_access()`                           | admin e `game_operator` |
| Tabelas de importação PDF (`pdf_sources`, `pdf_reviews`)                                                                                                                        | `admin_reads_*` (SELECT, authenticated, admin habilitado)                       | só admin                |
| `public.admin_access`                                                                                                                                                           | `admin_reads_own_enabled_access` + grant só nas colunas `user_id`, `enabled`    | o próprio admin         |
| `public.operator_access`                                                                                                                                                        | `operator_reads_own_enabled_access` + grant só em `user_id`, `role`, `enabled`  | o próprio operador      |
| `published_games`, `published_player_games`, `published_statistics_games`                                                                                                       | `private.game_is_public(game_id)`                                               | anon e authenticated    |
| `published_statistics`                                                                                                                                                          | `private.dispute_is_visible(dispute_id)`                                        | anon e authenticated    |
| `published_achievements`                                                                                                                                                        | `dispute_is_visible and not dispute_has_game_drafts`                            | anon e authenticated    |
| `published_player_profiles`                                                                                                                                                     | `private.preview_player_is_visible(person_id)` (fora da prévia de teste: todos) | anon e authenticated    |
| `es_*`                                                                                                                                                                          | `es_owner`: `auth.uid() = owner_id` (ALL)                                       | o dono                  |
| `private.athletes`                                                                                                                                                              | `admin_reads_athletes` (sem grant de tabela: só via funções)                    | —                       |
| `private.text_reviews`                                                                                                                                                          | `admin_reads_own_text_review`                                                   | —                       |
| Demais `private.*`                                                                                                                                                              | política `false` explícita ou nenhuma política                                  | ninguém diretamente     |

Total no DEV (conferido): 92 políticas e 107 triggers nos schemas `public` e `private`.

## G3. Funções por nível de acesso

- **anon + authenticated** (21): `get_confirmed_player_age`, `get_live_competition_source`, `get_player_career_source`, `get_player_career_with_age`, `get_public_achievements`, `get_public_dispute_context`, `get_public_dispute_status`, `get_public_game`, `get_public_game_detail`, `get_public_game_sheet_print`, `get_public_player_identities`, `get_public_player_profile`, `get_public_standings`, `get_public_statistics_head`, `get_public_statistics_page`, `get_public_statistics_source`, `list_live_competition_disputes`, `list_public_catalog_games`, `list_public_disputes`, `search_public_entities`, `search_public_entities_full` (+ helpers privados `dispute_is_visible`, `game_is_public`, `dispute_has_game_drafts`, `preview_player_is_visible`, `dispute_current_context`).
- **authenticated sem admin**: `es_normalize_snapshot`, `es_sync_operation`, `es_transfer_match` (exigem `ownerId = auth.uid()`).
- **authenticated + admin**: todas as demais (112). Verificação via `admin_access` dentro da função `private` ou via RLS das tabelas lidas.
- **SECURITY DEFINER em `public`** (15, conferido pelos advisors em 17/12/2026): `get_confirmed_player_age`, `get_dispute_administration`, `get_live_competition_source`, `get_public_dispute_context`, `get_public_dispute_status`, `get_public_game`, `get_public_game_detail`, `get_public_game_sheet_print`, `get_public_standings`, `list_admin_dispute_catalog`, `list_admin_disputes`, `list_live_competition_disputes`, `list_public_disputes`, `search_public_entities`, `search_public_entities_full`. As demais públicas são `INVOKER`. Desde a migration `20261216173658_administration_private_wrappers`, `save_competition_administration` e `save_dispute_administration` são wrappers invoker de funções `private` DEFINER.
- **SECURITY DEFINER em `private`**: todas as escritoras e leitoras administrativas (`save_*`, `get_*`, `publish_*`, `confirm_*`, `list_*` privados), os helpers de visibilidade e vários triggers.

## G4. O que nunca sai para o público

Do ADR 011/017 e das constraints: documento original da súmula, data completa de nascimento, sexo, registro federativo, mão dominante, biografia, notas e motivos internos, autor, ids de origem, caminhos de arquivo, comandos/recibos. `published_player_profiles` tem CHECK que proíbe `dominantHand`, `biography`, `birthDate`, `federationRegistration` no snapshot. **Exceção intencional (decisão do responsável em 17/12/2026):** a súmula impressa pública, `get_public_game_sheet_print` (anon), devolve `federationRegistrations`, o registro federativo dos atletas de jogos publicados cuja versão publicada veio da súmula atual, porque ele faz parte da súmula oficial. A versão administrativa `get_game_sheet_print` devolve o mesmo payload sem essas restrições de publicação. Nenhuma outra leitura pública expõe o registro federativo.

## G5. Pontos de atenção

- Uma função `private.*` com `EXECUTE` para `authenticated` não é chamável pela API hoje, mas passaria a ser se alguém expuser o schema `private`. Não faça isso.
- `admin_access` é singleton: adicionar um segundo administrador exige mudança de modelo (migration), não um `insert`.
- Advisors citados nos ADRs: proteção contra senha vazada indisponível no plano Free; RLS sem política em tabelas privadas era intencional (bloqueio total); desde 16/12 essas 9 tabelas têm política explícita `deny_direct_access`.
- Prévia de disputa de teste usa o GUC `bdb.preview_dispute` (`private.preview_dispute_id()`); quando definido, as leituras públicas passam a enxergar **só** aquela disputa de teste. Só deve ser definido pelo caminho autenticado `read_test_dispute`.

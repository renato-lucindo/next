# E/F. Fluxos operacionais, contratos e regras de negócio

Cada fluxo indica a RPC de leitura (prévia/contexto) e a de escrita. Todas as escritas exigem admin habilitado e passam pelo envelope de comando descrito em [05-funcoes-rpc.md](05-funcoes-rpc.md#2-envelope-dos-comandos-de-escrita). As decisões de produto citadas estão em `docs/decisoes/`.

## E1. Criação de competição (campeonato → temporada → disputa)

1. `list_competition_organizers` → escolher organizadora (federação etc.).
2. `save_competition` (implementação `private.save_legacy_competition`): grava o agregado campeonato + temporadas + disputas de uma vez (ADR 005). Recusa troca de pai e omissão de filhos. Limites: 32 edições, 64 disputas por edição.
3. Cada disputa nova recebe `private.dispute_administration` (`planned`, `private`) por trigger. `is_test` só é definido na criação.
4. `save_competition_administration` / `save_dispute_administration`: renomear campeonato (com motivo se alguma disputa já foi pública), mudar status (`completed`/`cancelled` exigem regras; reabrir restaura `previous_status`), visibilidade (`private`/`public`). Tudo auditado em `competition_administration_audit`.
5. Identidade da disputa (naipe/categoria/divisão) e o ano da temporada travam no primeiro uso (`guard_dispute_identity`, `guard_season_year`).
6. Configuração de formato (grupos, turnos, mata-mata): `get_competition_setup` / `save_competition_setup` (`private.competition_setups`).

## E2. Inscrição de equipes

1. `list_teams` / `save_team` (cadastro global).
2. `save_registration`: liga equipe à disputa com nome próprio (`registrations.name`). A mesma equipe global pode ter duas inscrições distintas na mesma disputa.
3. Remoção: `get_registration_removal_context` (lista bloqueios) → `remove_registration`. Só remove inscrição **sem dependências** (`registration_removal_blockers`: elenco, jogos, fontes, regulamento…); senão `PT409 registration_in_use`. A linha é apagada, um snapshot fica em `private.registration_removals` e o id nunca volta.
4. Desistência (equipe que deixa a disputa com jogos): **não é remoção**. Usa `save_registration_withdrawal` com `policy keep_results | exclude_results` e gera ocorrências nos jogos afetados (E9).

## E3. Cadastro de atletas e técnicos

- `save_person` grava `persons` e, conforme papéis, `private.athletes` (sexo, nascimento, registro federativo de 6 dígitos, único) e/ou `public.coaches`. Uma pessoa pode ser atleta e técnico (ADR 007).
- Retirar papel: o de técnico sai quando não há vínculo ativo de comissão (`PT400 coach_role_in_use`); a linha de `coaches` fica com `removed_at` para preservar vínculos encerrados e súmulas. O de atleta só sai se nunca foi usado (`PT400 athlete_role_in_use`). Marcar técnico de novo limpa `removed_at`.
- Homônimos não são fundidos: busca por `name_key` sugere, mas a escrita exige confirmação explícita de identidade (`PT409 identity_confirmation_required`).
- `list_persons(query, kind, offset)` e `get_person` leem o cadastro (admin).
- O sexo do atleta precisa ser compatível com o naipe das disputas em que tem vínculo ativo (`PT400 sex_context_conflict`).

## E4. Elenco e movimentação

| operação                                    | RPC                                                                                       | regra principal                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primeiro vínculo / editar camisa / inativar | `save_roster_entry`                                                                       | um vínculo ativo por atleta por disputa; camisa única entre vínculos ativos da inscrição; `0` ≠ `00`; vínculo usado em súmula não troca identidade (`immutable_membership`).                                                                                                                                                          |
| Transferência ou retorno                    | `get_transfer_context` → `transfer_roster_entry`                                          | exige permissão no regulamento (`transfers = allowed`; ausente = pendência, não autorização). Encerra origem e abre destino no mesmo instante do servidor; retorno cria **novo** id. Grava `private.roster_transfers`. Inserção direta de novo vínculo para quem já teve vínculo na disputa é bloqueada (`roster_transfer_required`). |
| Reaproveitar elenco de outra inscrição      | `list_roster_reuse_sources` → `get_roster_reuse_context` → `apply_roster_reuse`           | copia identidades existentes em lote para a inscrição destino; linhagem em `private.roster_reuse_items`.                                                                                                                                                                                                                              |
| Importar elenco por texto                   | `save_text_review` → `prepare_text_target` → `match_import_players*` → `confirm_text_row` | revisão privada retomável em `private.text_reviews`; cada linha aprovada cria/acha pessoa e vínculo.                                                                                                                                                                                                                                  |

Avisos de idade (`p_age_warnings`) são informativos e não bloqueiam.

## E5. Comissão técnica

`save_staff_entry` grava `staff_entries` (`role = head | assistant`), só para pessoas em `coaches` com `removed_at` nulo. Desde `20261031001748` uma inscrição pode ter vários técnicos e assistentes ativos, mas a mesma pessoa só tem um vínculo ativo por inscrição. Comissão técnica **não** é arbitragem.

## E6. Partidas

- Leitura: `list_games`, `list_admin_games_with_scores`, `list_admin_games_filtered` (filtros e ordenação antes da paginação; placar confirmado inclusive de jogos ocultos do público), `get_game`, `list_game_rounds`, `list_game_venues`.
- Escrita: `save_game` (agenda) ou `save_game_editor` / `save_flexible_game_editor` (agenda + arbitragem).
- `state`: `scheduled` → `finished` (só a publicação finaliza). Jogo finalizado aceita apenas arbitragem e horários reais (`game_locked` nos demais campos).
- Mandante/visitante/disputa ficam travados depois que existe súmula, revisão PDF ou publicação (`game_sheet_context_locked`, `pdf_review_context_locked`, `published_game_context_locked`).
- `started_at`/`ended_at` são `timestamp` **sem fuso**, hora local de `America/Sao_Paulo` (ADR/migration `game_actual_times`).
- Visibilidade individual: `get_game_visibility` / `save_game_visibility` (`draft` oculta o jogo de toda leitura pública).

## E7. Súmula

### Documento

`public.game_sheets.document` é a fonte da súmula. Estrutura persistida (validada por `src/games/sheet-contract.ts` e `private.validate_sheet_document`):

```text
document
├── formatVersion: 2            (ausente = formato legado "v1"; não existe valor 'legacy-v1' gravado)
├── rulesVersion: "FIBA_2024"
├── periods: 4..12              (quartos + prorrogações)
├── participants[] (≤ 24)       { rosterEntryId, side: home|away, jersey, played, starter }
├── staff.home / staff.away     { captainRosterEntryId, coachStaffEntryId, assistantStaffEntryId } (nullable)
└── events[] (≤ 2000)           { id, side, period 1..12, target, code, actorId?, successorId?, playerRosterEntryId?, penaltyCancelled? }
```

- `target`: camisa (`"0"`, `"00"`, `"1"`…`"99"`), `B` (banco/comissão), `C` (técnico), `TO` (tempo debitado; a interface mostra `TD`). O esquema do motor também aceita `AT`.
- `code` observados no DEV: `1`…`10` (pontos/lances), `P`, `P1`, `P2`, `P3` (faltas pessoais com lances), `T1`, `TC`, `U1`, `U2` (antidesportiva; o sufixo é lances livres, conta **uma** falta), `D2`, `B1`, `C1`. Período: 1–4 quartos, 5+ prorrogação.
- Briga (só v2; FIBA 2024, art. 39): `F` = saiu do banco (D), `F2` = participou (D2), `FC` = participou com penalidade compensada (DC). Valem para camisa, `C` e `AT`; quem brigou em quadra recebe `D2`/`DC`. O B2 do técnico **não é gravado como evento**: o motor o deriva, um só por equipe e período, e ele vira BC quando as duas equipes têm briga no mesmo período ou quando algum evento traz `penaltyCancelled: true`. `C` com F substitui o B2 por um único D2. A D do assistente e a D de atleta já excluído com 5 faltas também geram B2. Esses B2 contam para o limite de 3 técnicas (art. 40.5), mas não em `coachB` nem em T. Nada disso entra em `foulsByPeriod`. Quem não entrou no jogo pode receber F com `played: false`: fica com `status: "D"` e zero faltas.
- Capitão com 5 faltas (só v2; arts. 7.9 e 40.2): fica `excluded` como atleta, mas continua como técnico em exercício ou assume automaticamente quando técnico e assistente estão impedidos. D ou GD tiram também a função de técnico.
- `played` ≠ `starter`. Confirmar/publicar exige 5 titulares por equipe, capitão e fechamento (ADR 009). No DEV, 40 jogos têm súmula e todos têm titulares.
- Formatos no DEV (16/12): 20 súmulas v2 confirmadas, 1 v2 rascunho, 19 legadas confirmadas; todas `FIBA_2024`.
- v2 acrescenta autoria de ações da comissão (`actorId`), sucessores (`successorId`) e validação de tempos debitados. v1 conserva a autoria original das faltas B/C. **Não converter documentos antigos**: `compute_sheet_facts` escolhe o motor pela presença de `formatVersion`.
- Eventos novos guardam `playerRosterEntryId`; eventos antigos são associados por lado + camisa original (ADR 009). Corrigir camisa depois de ações é permitido com motivo e reescreve os alvos daquele vínculo.
- O motor TypeScript (`src/domain/scoresheet.ts`) trabalha com `roster` e ids numéricos locais; o adaptador converte para `participants` com UUIDs. Não confundir os dois formatos.

### Fatos derivados

`private.compute_sheet_facts(document)` devolve:

```text
{ rulesVersion, periods,
  teams: { home|away: { points, periods[], foulsByPeriod[], freeMade, freeTaken, freeConceded,
                        coachB, coachC, coachStatus } },
  players[]: { rosterEntryId, side, jersey, played, starter, captain, points, two, three, free,
               fouls, technical, unsportsmanlike, status },
  _staffDiscipline (v2) }
```

Placar, parciais, faltas, exclusões e situação disciplinar **vêm daqui** (ou do snapshot publicado). Não recalcule em TypeScript para exibir ou imprimir; se o PDF precisar desses números, use os fatos do banco ou a mesma função do motor com o mesmo formato.

### Ciclo

1. `get_game_sheet_preparation` (sugestões de relacionados) e `get_game_sheet` (documento + versão).
2. `save_game_sheet` / `save_flexible_game_sheet`: rascunho, `confirm: false`. Pode estar incompleto. Atualiza `game_sheet_entries` e `staff_snapshot`.
3. `publish_sheet_game` ou `finalize_sheet_game`: confirma e publica (E8).
4. `revise_sheet_team_statistics`: revisão coletiva (faltas técnicas, desqualificações, faltas recebidas) com motivo.
5. `get_game_sheet_print`: dados consolidados para impressão (admin). A versão pública `get_public_game_sheet_print` serve jogos publicados a partir da súmula atual.

## E8. Arbitragem e mesa

- Cadastro: `private.game_officials` (nome). Designação: `private.game_official_assignments` (`role`, `official_id`, `name_snapshot`).
- Papéis da API: `referee` (crew chief), `umpire1`, `umpire2`, `scorer` (apontador), `timer` (cronometrista), `shotClock` (24 s) e `commissioner` (representante, opcional e independente da sequência). O comando pode omitir `commissioner` (clientes antigos): nesse caso o representante gravado é mantido. O editor só devolve `commissioner` quando há representante. A súmula impressa (PDF, admin e pública) recebe `commissioner` em `officials` e preenche o campo Representante.
- Escrita só por `save_game_editor` / `save_flexible_game_editor`; leitura por `get_game_editor`; busca por `list_game_officials`.
- Histórico do caso `referee`/`crewchief` (resolvido em 16/12) em [04-catalogo-private.md](04-catalogo-private.md#cadastros-complementares).

## E9. Publicação de partidas

| origem       | leitura                                                      | escrita                                                                                  |
| ------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Súmula       | `get_game_publication_state`, `get_game_publication_version` | `publish_sheet_game`, `finalize_sheet_game`                                              |
| PDF          | `get_pdf_publication_preparation`                            | `save_pdf_publication_preparation` (intenção) → `publish_pdf_game` / `finalize_pdf_game` |
| Fase do jogo |                                                              | `confirm_game_stages` (fase `round_robin`/`knockout` pública)                            |

Regras: uma versão imutável por publicação; falha preserva a anterior; republicar exige `reason` 10–500; PDF + súmula combinados registram `game_publication_secondary_sources`; após a primeira publicação o PDF não pode ser movido para outro jogo. No DEV, 39 jogos publicados, 84 versões, todas de súmula.

Dado publicado ≠ dado salvo: alterar súmula, elenco ou cadastro depois **não** muda o público até nova publicação.

## E10. Importação de PDFs (box score)

1. `prepare_pdf_source`: registra intenção (`pdf_sources`, `ready = false`, `version = 1`), hash SHA-256 único, caminho `sources/<id>.pdf`.
2. Upload dos bytes para o bucket privado `boxscore-sources` (10 MiB, `application/pdf`). Políticas de storage: anon bloqueado; authenticated só com admin habilitado; INSERT só no `storage_path` de um `pdf_sources` ainda não pronto; SELECT só de caminhos registrados; UPDATE e DELETE bloqueados para todos (arquivo imutável).
3. Extração no Worker (Durable Object, `unpdf`), máximo 4 páginas.
4. `finish_pdf_source`: confere arquivo e grava `parsed` (`validate_pdf_parsed`), `ready = true`, `version = 2`. Sem arquivo ⇒ `PT409 source_upload_incomplete`.
5. `save_pdf_review`: revisão humana em `pdf_reviews.document`, associa inscrições, pessoas e (opcionalmente) a partida.
6. `save_pdf_publication_preparation`: decisões salvas (autoridade por domínio, fallback).
7. `publish_pdf_game` / `finalize_pdf_game`: publicação.

No admin, os passos 5 a 7 são uma chamada só: `confirm_pdf_game` cria o que falta (`setup_pdf_review`), salva a revisão e publica (`finalize_pdf_game`). Não há preparação salva. `coachUnknown` no `supplement.staff` registra técnico não informado.

PDF original, revisão e publicação são três coisas diferentes. No DEV não há PDFs (`pdf_sources` vazio).

## E11. Classificação pública

1. Regulamento privado: `get_regulation_draft` / `save_regulation_draft` → `save_regulation` (versão imutável com contexto e fingerprint). Leitura: `get_regulation_state`, `get_regulation_version`.
2. Ocorrências (W.O., decisão administrativa): `save_game_occurrence`; desistências: `save_registration_withdrawal`.
3. `preview_public_standings` mostra nominalmente o que ficará público → `confirm_public_standings` (fingerprint da prévia) grava `public_standings_versions/heads`.
4. Leitura pública: `get_public_standings` / `list_public_disputes` / `get_live_competition_source` (campeonato flexível). A classificação é **calculada na leitura** pelo Worker a partir do escopo confirmado + resultados publicados atuais (ADR 013). Pontuação FIBA 2026 em definições novas (`calculationPolicy: fiba-2026`); definições antigas mantêm o algoritmo sequencial (ADR 021).

## E12. Estatísticas

Não há comando de "publicar estatística": cada publicação de jogo gera, por trigger, nova `statistics_publication_versions` com `minimum_seconds` congelado, `statistics_publication_changes`, o head `published_statistics`, `published_statistics_games` e `published_player_games`. Leitura pública paginada: `get_public_statistics_head` + `get_public_statistics_page(dispute, version, after)` (100 jogos por página, conflito de versão ⇒ `PT409`, recomeçar). `get_public_statistics_source` é legado (limite 4 MiB, `PT413`). Fase do jogo só vira pública por `confirm_game_stages`.

Nome e apelido nas tabelas de estatística: cada jogo publicado congela `name`/`nickname` do atleta e esse snapshot nunca é reescrito. As tabelas (atletas e equipes) mostram a declaração pública mais recente de cada atleta: o jogo publicado mais recente da disputa ou o perfil confirmado (`confirm_player_profile`) depois dele, lido por `get_public_player_identities(dispute, version)`. Para corrigir um apelido em jogos já publicados, edite o cadastro e confirme o perfil. A súmula de cada jogo continua com o nome da publicação.

## E13. Conquistas e perfis

- Conquistas: `get_achievement_workspace` / `get_achievement_context` / `list_achievement_athletes` → `save_achievement_draft` (rascunho versionado, nunca publica) → `confirm_achievements` (snapshot público em `published_achievements`). Sugestão ≠ decisão; nada é premiado automaticamente (ADR 015). Leitura pública: `get_public_achievements`.
- Conclusão com conquistas: `get_dispute_completion_source` (líderes da fase regular) → `complete_dispute_with_achievements` (rascunho, confirmação e status `completed` na mesma transação; [ADR 025](../decisoes/025-conquistas-na-conclusao.md)).
- Perfis: `get_player_profile_proposal` → `confirm_player_profile` (versão em `player_profile_versions`, cartão em `published_player_profiles`). Editar o cadastro não republica. Público: nome, apelido, ano/idade, altura, peso, posição, cidade/UF; nunca sexo, data completa, registro, mão dominante, biografia (ADR 017). Leituras públicas: `get_player_career_source`, `get_player_career_with_age`, `list_initial_player_cards`.

## E14. Administração e visibilidade

| conceito                | onde                                | efeito                                                                                                                             |
| ----------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Status da disputa       | `dispute_administration.status`     | `planned` → `in_progress` automático no primeiro resultado; `completed`/`cancelled` travam escritas esportivas (`dispute_closed`). |
| Visibilidade da disputa | `dispute_administration.visibility` | `private` esconde tudo da disputa, inclusive links diretos e buscas; `public`/`legacy` liberam a identificação.                    |
| Disputa de teste        | `is_test`                           | sempre privada; prévia autenticada usa `bdb.preview_dispute` + `read_test_dispute`.                                                |
| Visibilidade da partida | `game_visibility_heads.visibility`  | `draft` esconde a partida mesmo em disputa pública e bloqueia conquistas públicas da disputa.                                      |
| Partida pública?        | `private.game_is_public(game_id)`   | disputa visível **e** partida não-draft **e** (disputa não cancelada **ou** jogo já publicado **ou** decisão W.O./award).          |

## F. Resumo dos contratos e regras

- **Fonte oficial** de cada dado: veja a tabela "Onde está cada informação" no [README](README.md#i-guia-para-desenvolvedores-e-agentes).
- **Estados**: jogo `scheduled|finished`; disputa `planned|in_progress|completed|cancelled`; visibilidade disputa `private|public|legacy`; visibilidade jogo `draft|published`; súmula `confirmed false|true`; PDF `ready false|true` (versão 1|2).
- **Versões**: `version` do registro = concorrência otimista; `formatVersion` = formato do documento da súmula; `rulesVersion` = regra esportiva (FIBA_2024); `game_publication_versions.version` = histórico de publicação; `regulation_versions.version`, `statistics_publication_versions.version`, `public_standings_versions.version`, `achievement_*_versions.version`, `player_profile_versions.version` = históricos próprios; `algorithm_version = organized-v1` = motor de classificação; `es_*.revision` = revisão do dispositivo.
- **Snapshots**: `game_sheet_entries.person_snapshot`, `game_sheets.staff_snapshot`, `game_official_assignments.name_snapshot`, `game_publication_versions.snapshot/document`, `published_*.snapshot`, `registration_removals.registration_snapshot`, `roster_transfers.source_snapshot`. Mostram o estado **da ocasião**; não use para o cadastro atual nem atualize para "corrigir" o passado.
- **Calculados**: placar/faltas/parciais (`compute_sheet_facts`), estatísticas (triggers de publicação), classificação (Worker, na leitura), sugestões de conquistas, `category_kind/category_age` (colunas geradas), `name_key`.

# Tabelas compactas, J/T e filtros unificados — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tabelas públicas de estatística com fonte menor, coluna única J/T, filtro Todos/Como titular/Saindo do banco e um painel "Filtrar" compartilhado pelas três telas.

**Architecture:** A titularidade e o filtro de papel entram na agregação do Worker (`src/statistics/aggregate.ts`), antes de qualquer métrica ser calculada, e viajam pela consulta em URL que já existe (`StatisticsQuery`, `TeamsListQuery`). O painel é um componente React controlado em `src/ui-system/`, com a lógica de contagem e de etiquetas num módulo puro testado no vitest. A fonte menor fica numa folha CSS própria, importada por último nas quatro entradas públicas.

**Tech Stack:** TypeScript, React 19, Vite, zod, vitest, Playwright + axe, Cloudflare Workers.

**Spec:** `docs/superpowers/specs/2026-12-21-tabelas-compactas-filtros-design.md`

## Global Constraints

- Trabalhar na branch `claude/project-thread-u9narw` (PR 107). **Não fazer merge** até liberação explícita.
- Sem migration, sem mudança de RPC e sem escrita no banco.
- Textos de interface: cabeçalho `J/T`; tooltip e legenda **"Jogos/Titular"**; papel "Todos", "Como titular", "Saindo do banco"; botão "Filtrar"; "Limpar todos"; `<details>` "Mais opções".
- Titularidade conhecida = o lado daquele jogo publicou exatamente 5 titulares (`knownStarterSides`). Desconhecido nunca vira 0 e nunca entra em titular nem em banco.
- O ranking de equipes continua com `J` (sem J/T) e não recebe o filtro de papel.
- Condições por métrica: no máximo 5, serializadas como `metric:op:valor` separadas por `;`. O mínimo de jogos é a condição `games:>=:N` e conta nesse limite, como hoje.
- Fonte: celular (≤ 600px) células 13px, cabeçalhos 12px, camisa e equipe da segunda linha 12px; desktop ~25% menor que hoje; padding horizontal das métricas cai na mesma proporção; identidade com ~14 caracteres visíveis no celular. Hoje as células têm 16px em todas as larguras. A ampliação de 50% a partir de 640px do plano de 06/11 está revogada e não deve ser reintroduzida; o restante da interface não muda nesta rodada.
- Toda expectativa de teste alterada leva um comentário curto com o motivo.
- Textos de docs, commits e PR em forma impessoal ("Foi solicitado"), sem nome de pessoa.
- Commits por caminho (`git add <arquivos>`), nunca `git add -A`. `pw-local.config.ts` e `.dev.vars` nunca vão para o commit.

## Review Focus

- Disputa com jogos de titularidade conhecida e desconhecida misturados: J/T mostra só `J` para o atleta com algum jogo desconhecido, e "Saindo do banco" ignora os jogos desconhecidos em vez de tratá-los como banco.
- Link antigo com `columns=…,gamesStarted,…` ou `sort=gamesStarted` (gerado pela PR 107): a página abre sem erro, sem coluna JT e ordenando por pontos.
- Filtro de papel + comparação de atletas: o resumo da comparação usa o mesmo recorte da tabela.
- Painel aberto no celular de 390px com fonte 200% (zoom do sistema): nada sai da tela e todos os controles continuam alcançáveis pelo teclado.
- Voltar do perfil de um atleta ou de uma equipe: o painel reabre fechado, mas todos os filtros ativos continuam aplicados (estado na URL).

---

## Mapa de arquivos

| Arquivo                                                                                              | Responsabilidade                                           |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `src/statistics/metrics.ts`                                                                          | `STATISTICS_COLUMN_KEYS` (métricas que podem virar coluna) |
| `src/statistics/query-contract.ts`                                                                   | `role` em `StatisticsQuery`; colunas sem `gamesStarted`    |
| `src/statistics/aggregate.ts`                                                                        | filtro de papel antes de agregar                           |
| `src/statistics/query.ts`, `page-contract.ts`                                                        | desempate J→T; `hasKnownStarters` na resposta              |
| `src/statistics/reference/scoresheet-statistics-table.tsx`                                           | célula `9/7`, cabeçalho J/T                                |
| `src/team-statistics/list-query.ts`, `list-domain.ts`, `routes.ts`                                   | condições por métrica no ranking de equipes                |
| `src/ui-system/filter-panel-model.ts` (novo)                                                         | contagem, etiquetas e edição de condições, puros           |
| `src/ui-system/filter-panel.tsx` + `filter-panel.css` (novos)                                        | painel "Filtrar" e etiquetas ativas                        |
| `src/statistics/public-page.tsx`, `src/team-statistics/list-page.tsx`, `src/team-profile/panels.tsx` | ligação do painel em cada tela                             |
| `src/ui-system/compact-tables.css` (novo)                                                            | escala de fonte e padding das tabelas públicas             |

---

### Task 1: J/T numa coluna só

**Files:**

- Modify: `src/statistics/metrics.ts`, `src/statistics/query-contract.ts`, `src/statistics/query.ts`, `src/statistics/reference/scoresheet-statistics-table.tsx`, `src/statistics/public-page.tsx`, `src/team-profile/panels.tsx`
- Test: `src/statistics/query.test.ts`, `src/statistics/page-contract.test.ts`, `tests/player-statistics-refinement.spec.ts`, `tests/team-profile.spec.ts` e demais specs da PR 107 que contam colunas

**Interfaces:**

- Produces: `STATISTICS_COLUMN_KEYS: StatisticsMetric[]` (todas as chaves de `STATISTICS_METRICS` menos `gamesStarted`), exportado de `src/statistics/metrics.ts`. `referenceMetric("games")` retorna `{ ...STATISTICS_METRICS.games, label: "J/T", name: "Jogos/Titular" }`. `formatGamesCell(games: MetricCell, started: MetricCell): string` exportado da tabela.

- [ ] **Step 1: Testes que falham** em `src/statistics/query.test.ts`:
  - `"colunas ignoram gamesStarted vindo de links antigos"`: `parseStatisticsQuery(new URLSearchParams("preset=custom&columns=games,gamesStarted,points"))` → `columns` igual a `["games","points"]`; `parseStatisticsQuery(new URLSearchParams("sort=gamesStarted")).sort` igual a `"points"`; `STATISTICS_COLUMN_PRESETS.essentials` e `.all` não contêm `"gamesStarted"`.
  - `"ordenar por J desempata por titularidades e deixa T desconhecido por último"`: três atletas com 3 jogos, T = 3, T = 1 e T desconhecido; `sort: "games", direction: "desc"` → ordem `[T3, T1, desconhecido]`.
  - Em um teste de componente existente ou novo em vitest: `formatGamesCell(available(9), available(7)) === "9/7"`, `formatGamesCell(available(9), unavailable()) === "9"`.
- [ ] **Step 2:** `npx vitest run src/statistics/query.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
  - `STATISTICS_COLUMN_KEYS` substitui `metricKeys` em: preset `all`, filtro de `columns` e de `sort` no parser (`isColumn` em vez de `isMetric`; `gamesStarted` continua válido só dentro de `filters`), opções do seletor de colunas, "Ordenar por" e "Personalizar colunas" em `public-page.tsx`, e lista `available` em `team-profile/panels.tsx`.
  - Remover `"gamesStarted"` de `SCORESHEET_PLAYER_COLUMNS`. A métrica continua em `STATISTICS_METRICS` e nas linhas (dado da célula J/T).
  - Comparador de `buildStatisticsPage`: quando `query.sort === "games"` e J empata, comparar `metrics.gamesStarted` (null depois de valor, na direção pedida) antes do desempate por nome.
  - Célula de `games` usa `formatGamesCell` nas duas tabelas de atletas; `referenceMetric` ganha o caso `games`. O ranking de equipes e o perfil do atleta não usam `referenceMetric` para J e continuam com `J`.
- [ ] **Step 4:** testes unitários passam; atualizar specs Playwright da PR 107 (contagem de colunas volta ao número anterior à JT; nome acessível do botão de ordenar fica `/Ordenar por J\/T \(Jogos\/Titular\)/i`), cada mudança com comentário. Rodar só os specs alterados com a configuração local.
- [ ] **Step 5: Commit** `feat(publico): J/T numa coluna só (Jogos/Titular)`.

### Task 2: Filtro de papel no Worker

**Files:**

- Modify: `src/statistics/query-contract.ts`, `src/statistics/aggregate.ts`, `src/statistics/query.ts`, `src/statistics/page-contract.ts`
- Test: `src/statistics/aggregate.test.ts`, `src/statistics/query.test.ts`, `src/statistics/comparison.test.ts`

**Interfaces:**

- Consumes: `knownStarterSides(rows)` (já existe).
- Produces: `type PlayerRole = "all" | "starter" | "bench"`; `StatisticsQuery.role: PlayerRole` (parâmetro de URL `role`, omitido quando `all`; valor inválido vira `all`); `AggregationOptions.role?: PlayerRole` aceito por `aggregateConfirmedStatistics` e `aggregateComparedStatistics`; campo `hasKnownStarters: boolean` na resposta de `buildStatisticsPage`, no mesmo bloco opcional de `hasBoxscore` (só com `pageSize >= 30`) e opcional em `page-contract.ts`.

- [ ] **Step 1: Testes que falham** em `aggregate.test.ts`, com uma disputa de três jogos em que o atleta A é titular em 2 e reserva em 1, e um quarto jogo cujo lado tem 4 titulares:
  - `role: "bench"` → A tem `games = 1`, `gamesStarted = 0` e pontos só desse jogo; o jogo de 4 titulares não conta.
  - `role: "starter"` → A tem `games = 2`, `gamesStarted = 2`.
  - Atleta que nunca saiu do banco some da lista em `role: "bench"`.
  - Participação com `played: false` não aparece em nenhum papel diferente de `all`.
  - Em `comparison.test.ts`: `aggregateComparedStatistics(rows, [A], { …, role: "bench" })` devolve `games = 1`.
  - Em `query.test.ts`: `role=bench` sobrevive a `serializeStatisticsQuery`; `role=xyz` vira `all`; `updateStatisticsQuery(q, { role: "bench" }).page === 1`.
- [ ] **Step 2:** `npx vitest run src/statistics/aggregate.test.ts src/statistics/query.test.ts src/statistics/comparison.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Nas duas funções de agregação, calcular `starterSides` sobre **todas** as linhas e só depois filtrar: com `role !== "all"`, manter as linhas com `played`, lado em `starterSides` e `starter === (role === "starter")`. `observedMetrics` recebe o mesmo `starterSides` completo, para que J/T saia `8/0` em banco. `buildStatisticsPage` repassa `query.role` às duas chamadas e calcula `hasKnownStarters = knownStarterSides(selected.facts).size > 0`. `updateStatisticsQuery` volta para a página 1 quando `role` muda.
- [ ] **Step 4:** os três arquivos de teste passam, e `npx vitest run src/statistics` inteiro continua verde.
- [ ] **Step 5: Commit** `feat(estatisticas): filtro Como titular / Saindo do banco`.

### Task 3: Condições por métrica no ranking de equipes

**Files:**

- Modify: `src/team-statistics/list-query.ts`, `src/team-statistics/list-domain.ts`, `src/team-statistics/routes.ts`
- Test: `src/team-statistics/list-navigation.test.ts` (ou `list-aggregate.test.ts`)

**Interfaces:**

- Consumes: `FilterOperator` de `src/statistics/query-contract.ts`.
- Produces: `TeamsListQuery.filters: { metric: ListMetric; operator: FilterOperator; value: number }[]` (máximo 5, parâmetro `filters`, mesmo formato do ranking de atletas, omitido quando vazio). Uma função `matchesFilter(value, operator, target)` compartilhada, movida de `src/statistics/query.ts` para `src/statistics/query-contract.ts` e importada pelos dois lados.

- [ ] **Step 1: Testes que falham:** `parseTeamsListQuery(new URLSearchParams("filters=benchPoints:>=:10;points:<:500"))` devolve as duas condições e `serializeTeamsListQuery` as preserva; a sexta condição é descartada; métrica desconhecida é descartada; `buildTeamsList` com `points:>=:X` deixa só as inscrições com pontos ≥ X; inscrição cuja métrica está indisponível sai quando há condição sobre ela.
- [ ] **Step 2:** rodar os testes → FAIL.
- [ ] **Step 3: Implementar** parser e serializador, filtro em `buildTeamsList` (sobre `r.statistics[metric]` disponível, depois da busca) e `"filters"` na lista de parâmetros permitidos de `publicTeamsRoute` (só no ranking, não no detalhe).
- [ ] **Step 4:** testes passam; `npx vitest run src/team-statistics` verde.
- [ ] **Step 5: Commit** `feat(equipes): condições por métrica no ranking`.

### Task 4: Componente "Filtrar"

**Files:**

- Create: `src/ui-system/filter-panel-model.ts`, `src/ui-system/filter-panel-model.test.ts`, `src/ui-system/filter-panel.tsx`, `src/ui-system/filter-panel.css`

**Interfaces:**

- Consumes: `TeamFilter` (`src/statistics/reference/team-filter.tsx`), `FilterOperator`, `PlayerRole`.
- Produces:

  ```ts
  export interface FilterCondition<M extends string> { metric: M; operator: FilterOperator; value: number }
  export interface FilterPanelState<M extends string> {
    scope: "regular" | "playoffs" | "all";
    teams?: { options: { id: string; name: string }[]; selected: string[] | null }; // null = todas
    role?: PlayerRole;            // ausente = seção oculta
    minimumGames?: number;        // ausente = seção oculta; 0 = sem mínimo
    conditions: FilterCondition<M>[];
  }
  export function countActiveFilters<M extends string>(s: FilterPanelState<M>): number;
  export function describeActiveFilters<M extends string>(
    s: FilterPanelState<M>,
    metricLabel: (m: M) => string,
  ): { id: string; label: string; clear: Partial<FilterPanelState<M>> }[];
  export function addCondition<M extends string>(list: FilterCondition<M>[], c: FilterCondition<M>): FilterCondition<M>[]; // substitui mesma métrica+operador, máximo 5
  export function FilterPanel<M extends string>(props: {
    state: FilterPanelState<M>;
    metrics: { key: M; label: string; name: string }[];
    onChange: (patch: Partial<FilterPanelState<M>>) => void;
    onClearAll: () => void;
  }): JSX.Element;
  export function ActiveFilters<M extends string>(props: { … mesmas entradas de describeActiveFilters …; onChange; onClearAll }): JSX.Element | null;
  ```

- [ ] **Step 1: Testes que falham** em `filter-panel-model.test.ts`:
  - estado padrão (`scope: "all"`, `teams.selected: null`, `role: "all"`, `minimumGames: 0`, sem condições) → `countActiveFilters === 0` e nenhuma etiqueta;
  - `scope: "playoffs"`, 2 de 5 equipes, `role: "bench"`, mínimo 3 e uma condição `points >= 10` → contagem 5, etiquetas `"Eliminatórias"`, `"Equipes · 2 de 5"`, `"Saindo do banco"`, `"Mínimo de 3 jogos"`, `"PTS ≥ 10"`, cada uma com o `clear` que volta só aquele item ao padrão;
  - `addCondition` com a 6ª condição devolve a lista sem mudança; com métrica e operador repetidos troca o valor.
- [ ] **Step 2:** `npx vitest run src/ui-system/filter-panel-model.test.ts` → FAIL.
- [ ] **Step 3: Implementar o modelo**, depois o componente no modelo do `boxscore-statistics-explorer.tsx` do base-do-basquete (linhas 400–640): botão `Filtrar` com contador (`aria-expanded`, `aria-controls`), painel com `fieldset`s Fase, Equipes (`TeamFilter` embutido), Jogos (três botões de rádio), Mínimo de jogos (número 0–9999) e Condições (select de métrica, select de condição `≥ > ≤ < =`, número, botão Adicionar desativado com 5 condições). Escape e clique fora fecham e devolvem o foco ao botão. `ActiveFilters` desenha as etiquetas com botão `Remover filtro <rótulo>` e "Limpar todos". Celular (≤ 600px): o painel ocupa a largura da tela como folha fixa no rodapé, com rolagem interna.
- [ ] **Step 4:** teste do modelo passa; `npm run typecheck` e `npm run lint` verdes.
- [ ] **Step 5: Commit** `feat(ui): painel Filtrar compartilhado`.

### Task 5: Painel no ranking de atletas

**Files:**

- Modify: `src/statistics/public-page.tsx`
- Test: `tests/player-statistics-filters.spec.ts` (novo) e specs existentes que procuram os controles movidos

**Interfaces:**

- Consumes: `FilterPanel`, `ActiveFilters`, `StatisticsQuery.role`, `hasKnownStarters`, `STATISTICS_COLUMN_KEYS`.

- [ ] **Step 1: Teste e2e que falha** (fixture `statisticsBrowserFixture`, que tem 5 titulares por lado):
  - clicar "Filtrar", escolher "Saindo do banco" → URL contém `role=bench`; todas as células J/T terminam em `/0`; aparece a etiqueta "Saindo do banco";
  - remover a etiqueta → `role` sai da URL;
  - adicionar condição `PTS ≥ 10` numa disputa só com súmula → etiqueta "PTS ≥ 10" e só linhas com PTS ≥ 10;
  - abrir "Filtrar" fecha o seletor de colunas, e vice-versa;
  - axe sem violações com o painel aberto, em desktop e celular.
- [ ] **Step 2:** rodar o spec novo com a configuração local → FAIL.
- [ ] **Step 3: Implementar.** Barra: busca, `Filtrar`, `Total / Por jogo`, `Colunas`. Saem da barra o `TeamFilter` solto e o "Mínimo de jogos"; sai do `<details>` o select "Escopo". As condições do painel oferecem só as métricas das colunas disponíveis na disputa (`STATISTICS_COLUMN_KEYS` filtradas por `data.columns`). A seção Jogos só aparece com `data.hasKnownStarters`. O `<details>` passa a se chamar "Mais opções", continua só com boxscore e mantém Comparar, Busca avançada, Ordenação, Conjunto de colunas e Compartilhar; a opção "Por 30 minutos" só aparece quando a disputa tem minutagem (alguma métrica `minutes` disponível). Todo filtro aplicado leva `page: 1`.
- [ ] **Step 4:** spec novo passa; atualizar os specs que procuravam `#minimum`, o `TeamFilter` solto ou "Mais filtros e opções", com comentário; rodar só os specs afetados.
- [ ] **Step 5: Commit** `feat(publico): painel Filtrar no ranking de atletas`.

### Task 6: Painel no ranking de equipes

**Files:**

- Modify: `src/team-statistics/list-page.tsx`
- Test: `tests/team-statistics.spec.ts` (novos casos) e specs que procuram o select de fase solto

**Interfaces:**

- Consumes: `FilterPanel` sem `role` e sem `minimumGames`; `TeamsListQuery.filters`; `selection`/`registrationIds` mapeados para `teams.selected` (`all` → `null`, `none` → `[]`).

- [ ] **Step 1: Teste e2e que falha:** o painel mostra Fase, Equipes e Condições e **não** mostra Jogos nem Mínimo de jogos; condição `PB ≥ 1` filtra e gera etiqueta "PB ≥ 1"; "Limpar todos" volta para `selection=all`, `scope=all` e sem `filters`; a coluna continua com cabeçalho `J`.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3: Implementar** trocando o select de fase e o `TeamFilter` soltos pelo painel e pelas etiquetas; condições com `LIST_METRICS` das colunas disponíveis.
- [ ] **Step 4:** spec passa; ajustar specs antigos com comentário.
- [ ] **Step 5: Commit** `feat(publico): painel Filtrar no ranking de equipes`.

### Task 7: Painel na aba Jogadores da equipe

**Files:**

- Modify: `src/team-profile/panels.tsx`
- Test: `tests/team-profile.spec.ts`

**Interfaces:**

- Consumes: `FilterPanel` sem `teams`; `StatisticsQuery.role` e `filters` (a consulta da aba já é um `StatisticsQuery` com `registrationId`).

- [ ] **Step 1: Teste e2e que falha:** na aba Jogadores, "Filtrar" → "Como titular" deixa só atletas com J/T `n/n`; "Mínimo de jogos" 2 esconde quem tem 1 jogo; o estado volta igual ao sair para o perfil de um atleta e voltar.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3: Implementar** trocando o `ScopeSelect` solto pelo painel. A seção Jogos depende de `hasKnownStarters`, que só vem com `pageSize >= 30`: se a aba ainda pede 20 por página, passar a pedir 30, como o ranking; a mensagem de vazio "Nenhum jogador encontrado neste recorte." também vale para `role !== "all"`.
- [ ] **Step 4:** spec passa.
- [ ] **Step 5: Commit** `feat(publico): painel Filtrar nos jogadores da equipe`.

### Task 8: Fonte menor em todas as tabelas públicas

**Files:**

- Create: `src/ui-system/compact-tables.css`
- Modify: `src/statistics/public-main.tsx`, `src/team-statistics/list-main.tsx`, `src/team-statistics/detail-main.tsx`, `src/player-profile/public-main.tsx` (importar depois de `compact-identity.css`), `src/ui-system/compact-identity.css` (larguras)
- Test: `tests/public-uiux.spec.ts`, `tests/player-statistics-refinement.spec.ts`, `tests/compact-tables.spec.ts` (novo)

**Interfaces:**

- Produces: variáveis `--bb-table-cell-size`, `--bb-table-head-size`, `--bb-table-sub-size`, `--bb-metric-pad-x` em `.public-site`.

- [ ] **Step 1: Medir o estado atual.** Com o Worker local, registrar `font-size` computado de `td`, `th` e da segunda linha da identidade, e o padding das métricas, em 390px e 1440px, nas três telas, nas tabelas Estatísticas coletivas, por participação, Campanhas e Jogos da página da equipe e nas tabelas do perfil do atleta. Anotar os números no commit.
- [ ] **Step 2: Teste e2e que falha** `tests/compact-tables.spec.ts`: em 390px, em cada uma dessas tabelas, `td` = 13px, `th` = 12px, segunda linha = 12px; em 1440px, `td` e `th` ≤ 0,75 × o valor medido no Step 1 (arredondado ao inteiro de cima); o texto fora das tabelas (`h1`, rótulos da barra) não muda; axe sem violações de contraste; ao menos 5 colunas de métrica visíveis sem rolagem horizontal na tabela de atletas em 390px (Atleta, J/T, PTS, PPJ, PP%).
- [ ] **Step 3:** rodar → FAIL.
- [ ] **Step 4: Implementar** `compact-tables.css` com as variáveis acima aplicadas às tabelas listadas (desktop em rem, celular em px), padding horizontal das métricas multiplicado por 0,75 e `--bb-identity-width` recalculada para ~14 caracteres com a nova fonte.
- [ ] **Step 5:** o spec novo passa. Atualizar `public-uiux.spec.ts:64` (`>= 14` vira o novo mínimo de 13 no celular e o valor desktop medido) e `player-statistics-refinement.spec.ts:451` (padding aprovado proporcional), cada um com comentário citando a solicitação de 21/12/2026. Atualizar `docs/design/PUBLICO.md` com os novos tamanhos e paddings.
- [ ] **Step 6: Commit** `feat(publico): fonte menor nas tabelas de estatística`.

### Task 9: Verificação final e entrega

- [ ] **Step 1:** `npm run lint`, `npm run typecheck`, `npx prettier --check .` e `npm test` verdes (falha conhecida só em paralelo: `src/achievements/context-database.test.ts`, que passa sozinho).
- [ ] **Step 2:** `npm run build:foundation` e os specs Playwright de estatística, equipes, perfil e acessibilidade com a configuração local; as falhas aceitas são só as que também falham na main neste ambiente (`public-uiux.spec.ts:29`, `public-implementation-visual.spec.ts:11`, `player-statistics-touch` sem ffmpeg).
- [ ] **Step 3:** capturas de antes (main) e depois (branch) em 390px e 1440px das três telas, com o painel aberto e com "Saindo do banco", salvas em `/mnt/project-files/tabelas-estatisticas/`.
- [ ] **Step 4:** push, atualizar o corpo da PR 107 (sem a linha "Requested by", texto impessoal) e acompanhar o CI até ficar verde. Não mesclar.

# Tabelas públicas compactas, J/T e filtros unificados

Solicitado em 21/12/2026 (thread "Ampliar dados na tabela de estatísticas"). Continua a PR 107 (nomes com reticências e coluna JT), que ainda não foi mesclada. Esta rodada substitui a coluna JT pelo formato J/T e acrescenta o restante abaixo.

## Intenção

Na tabela pública de atletas, o celular mostra pouquíssimas colunas: antes da PR 107 só aparecia J. Foi solicitado ver mais números sem deslizar, como no Basketball Reference e no site da FECABA. Também foi solicitado enxergar o desempenho de quem sai do banco, e ter uma única estrutura de filtros, no modelo do repo `renato-lucindo/base-do-basquete`, para reaproveitar em todas as tabelas.

Sucesso: no celular (390px), a tabela de atletas mostra pelo menos Atleta, J/T, PTS, PPJ e PP% sem deslizar. "Saindo do banco" mostra os números de cada atleta contando só os jogos em que ele não foi titular. Os filtros têm a mesma cara e o mesmo comportamento nas três tabelas.

## Metas

1. **Fonte menor só nas tabelas de estatística públicas**, para caber mais colunas. Esse foi o pedido principal.
2. **J/T numa coluna só**, substituindo J (e a JT da PR 107). Valor `9/7` (jogos/jogos como titular). Cabeçalho `J/T`. O tooltip e a legenda dizem **"Jogos/Titular"** (texto definido na solicitação).
3. **Filtro "Jogos: Todos / Como titular / Saindo do banco"**, que recalcula todos os números só com os jogos da condição escolhida (opção A, escolhida).
4. **Painel único "Filtrar"** no modelo do base-do-basquete (opção A, recomendada e aceita), usado em:
   - ranking de atletas (`estatisticas.html`);
   - ranking de equipes (`equipes.html`);
   - aba Jogadores da página da equipe (`equipe.html`).

## Fora do escopo

- O ranking de equipes **não** ganha J/T: foi esclarecido que o J/T "das equipes" é a tabela de atletas dentro da página da equipe, que já usa o mesmo componente da tabela de atletas.
- O perfil do atleta (`atleta.html`) não muda além do que a PR 107 já fez.
- Não há migration, mudança de RPC nem escrita no banco: o campo `starter` já é publicado em cada participação.
- A visão simples (`view=simple`) mantém só os nomes compactos da PR 107.

## Antimetas (o que faria isso ser um fracasso mesmo funcionando)

- Mostrar **0 titularidades** onde a titularidade é desconhecida. Desconhecido aparece como `9` (sem barra) e nunca entra em "titular" nem em "banco".
- Fonte tão pequena que fique ilegível ou reprove no axe (contraste ou alvo de toque).
- Filtros que se comportam diferente em cada tabela, ou que perdem o estado ao voltar da página de um atleta ou de uma equipe.

## Restrições

- A agregação é feita no Worker a partir das participações confirmadas (`src/statistics/source.ts` → `aggregate.ts` → `query.ts`). O filtro de papel entra antes da agregação.
- **Titularidade conhecida:** o lado daquele jogo publicou exatamente 5 titulares. A regra já foi implementada na PR 107 (`knownStarterSides`) e vale também para o filtro de papel.
- O estado da consulta fica na URL (hash), como hoje: links compartilháveis e o botão de voltar continuam funcionando.
- A ampliação de 50% a partir de 640px, descrita no plano de 06/11, foi revogada em 21/12/2026 (foi um erro de interpretação). No código ela já tinha saído em 18/11 (commit d13ca9a): a fonte raiz é 16px em todas as larguras, e as células das tabelas também têm 16px no celular e no desktop (medido em 21/12). A fonte menor das tabelas parte desses 16px. Os testes que exigem pelo menos 14px nas tabelas passam a refletir os novos tamanhos.
- Repo usa merge commit. Foi solicitado **não fazer merge** da PR até liberação.

## Abordagens consideradas

**Estrutura de filtros**

- **A — Painel único "Filtrar" (escolhida).** Componente compartilhado no modelo de `app/components/boxscore-statistics-explorer.tsx` do base-do-basquete: botão "Filtrar (n)" abre um painel com Equipes (Todas/Nenhuma e caixas de seleção), Jogos (Todos/Titular/Banco), Mínimo de jogos e condições por métrica (até 5, "Métrica · Condição · Valor · Adicionar"). Os filtros ativos aparecem como etiquetas com × acima da tabela, mais "Limpar todos". Dá mais trabalho, mas padroniza tudo.
- **B — Encaixar nos filtros de hoje.** Só acrescenta o seletor de papel e libera as condições por métrica nas disputas sem boxscore. Sai mais rápido, mas as três tabelas continuam diferentes. Descartada porque foi solicitada uma base para os filtros em geral.

**Filtro de reservas**

- **A — Recalcular só com os jogos da condição (escolhida).** Mostra de fato o desempenho saindo do banco.
- **B — Esconder quem foi titular na maioria dos jogos.** Mantém os totais e mistura jogos como titular. Descartada.

**J/T**

- **Coluna única "9/7" (escolhida)** em vez de colunas J e JT separadas (formato da PR 107, não aprovado).

## Desenho

### J/T

- A métrica `games` continua sendo a métrica de jogos. `gamesStarted` deixa de ser coluna própria: vira dado complementar da célula de jogos. A coluna se chama `J/T`, e o nome longo é "Jogos/Titular".
- **Célula:**
  - titularidade conhecida em todos os jogos do atleta: `J/T`, por exemplo `9/7`;
  - titularidade desconhecida em algum jogo: só `J`, por exemplo `9`.
- **Ordenação** pela coluna: por J e, no empate, por T. Com T desconhecido, o atleta fica depois de quem tem T conhecido.
- O mínimo de jogos e os filtros numéricos sobre "games" continuam usando J.
- O ranking de equipes mantém `J`.

### Filtro de papel (Todos / Como titular / Saindo do banco)

- Novo parâmetro de consulta `role` = `all` (padrão) | `starter` | `bench`.
- Com `starter` ou `bench`, antes de agregar, ficam só as participações **jogadas** cujo lado tem titularidade conhecida e cujo `starter` corresponde à escolha. Todas as métricas são recalculadas sobre esse subconjunto (J, PTS, PPJ, PP%, faltas etc.).
  - Em `bench`, J/T mostra `8/0`.
  - Em `starter`, J/T mostra `7/7`.
- Atletas sem nenhum jogo na condição saem da lista.
- Na página da equipe, o mesmo parâmetro se aplica à aba Jogadores.
- O ranking de equipes **não** recebe o filtro de papel, porque "PB" (pontos do banco) já cobre isso no nível da equipe. O painel dele não mostra essa seção.

### Painel "Filtrar"

- **Comportamento:**
  - Um botão "Filtrar" (com contador de filtros ativos) fica ao lado de "Colunas" e de "Total / Por jogo". Ele abre um painel (desktop) ou uma folha (celular), e fecha o seletor de colunas se ele estiver aberto, e vice-versa.
  - Etiquetas dos filtros ativos ficam acima da tabela, cada uma com "Remover filtro …" acessível.
  - Todo filtro aplicado volta a paginação para a página 1.
- **Seções, conforme a tabela:**

  | Seção                 | Atletas | Equipes          | Jogadores da equipe |
  | --------------------- | ------- | ---------------- | ------------------- |
  | Equipes               | sim     | sim (inscrições) | não                 |
  | Jogos (papel)         | sim     | não              | sim                 |
  | Mínimo de jogos       | sim     | não              | sim                 |
  | Condições por métrica | sim     | sim              | sim                 |

- **O que vai para o painel:** só os filtros, ou seja, o que reduz linhas.
  - O seletor de equipes solto, o campo "Mínimo de jogos" solto e os "Filtros numéricos" saem de onde estão hoje e entram no painel.
  - **Fase / Escopo** também entra no painel, nas três tabelas _(decisão de quem escreveu)_. Hoje ela fica num select solto no ranking de equipes e na página da equipe, e dentro de "Mais filtros e opções" no ranking de atletas.
- **O que fica fora do painel:**
  - Na barra: busca por nome, "Total / Por jogo" e "Colunas".
  - Em uma `<details>` renomeada para **"Mais opções"** _(decisão de quem escreveu)_: Comparar atletas, Por 30 minutos, Busca avançada, ordenação e Compartilhar consulta. Nenhum recurso existente é removido.
- **Condições por métrica** passam a aparecer também nas disputas só com súmula. Elas oferecem apenas as métricas disponíveis nas colunas daquela disputa.
- **Seção "Jogos" (papel):** aparece só quando a disputa tem ao menos um jogo com titularidade conhecida. Caso contrário, fica oculta _(decisão de quem escreveu)_. Se a combinação de filtros não deixar ninguém, aparece o estado vazio que já existe ("Nenhum atleta neste recorte").
- **Comparação de atletas:** respeita o filtro de papel. As participações são filtradas antes das duas agregações, a da tabela e a da comparação _(decisão de quem escreveu)_.

### Fonte menor nas tabelas

- **Escopo:** todas as tabelas de estatística públicas, seguindo a solicitação de que as mudanças valem para "todas as tabelas" _(decisão de quem escreveu, a partir desse pedido)_:
  - as três telas acima;
  - as outras tabelas da página da equipe: Estatísticas coletivas, por participação, Campanhas e Jogos;
  - as tabelas de estatística do perfil do atleta.

  A legenda segue o tamanho do texto da página.

- **Celular (≤ 600px):**
  - células: 13px;
  - cabeçalhos: 12px;
  - camisa e equipe na segunda linha: 12px.
- **Desktop (> 600px):** células e cabeçalhos ~25% menores que hoje. Conversão em rem, em cima da escala atual.
- O padding horizontal das métricas cai na mesma proporção.
- A largura da identidade (PR 107) é recalculada para a nova fonte, mantendo cerca de 14 caracteres visíveis no celular.

## O que fica a cargo de quem implementa

- Nome e local do componente compartilhado (sugestão: `src/ui-system/filter-panel.tsx`) e como cada tela o alimenta.
- Formato do parâmetro `role` na URL de cada página, seguindo a serialização existente de cada consulta.
- Valores exatos em rem para atingir os tamanhos acima, e ajustes de altura de linha.
- Quais testes existentes de largura, fonte e contagem de colunas precisam ser atualizados. Toda mudança de expectativa precisa ter justificativa no teste.

## Itens do painel "Filtrar" por tabela (aprovado em 21/12/2026)

**Ranking de atletas**

- Equipes: caixas de seleção, com "Todas" e "Nenhuma".
- Fase: Fase regular, Eliminatórias, Todas as fases (mesmos rótulos usados hoje).
- Jogos: Todos, Como titular, Saindo do banco.
- Mínimo de jogos.
- Condições (até 5): métrica, condição e valor. Métricas na súmula: J, PTS, PPJ, PP%, 2P, 3P, LL, F, T, U, 5F e GD. Condições: ≥, >, ≤, < e =.

**Ranking de equipes**

- Equipes.
- Fase.
- Condições com J, PTS, PB, PB%, 2P, 3P, FC, FR, LLT, LLC, LL%, T, U, GD, PC e SLD.
- Sem Jogos e sem Mínimo de jogos.

**Jogadores da equipe**

- Fase.
- Jogos.
- Mínimo de jogos.
- Condições com as métricas de atleta.
- Sem Equipes.

**Em todas as tabelas**

- Etiquetas com × para cada filtro ativo, mais "Limpar todos".
- Disputas com boxscore acrescentam as métricas extras nas condições.

## Ajuste de layout do painel (22/12/2026)

O painel ficou grande demais com Fase, Equipes e Jogos como grupos de botões e caixas. Foi aprovada a variante "B discreta": o botão passa a se chamar **Filtros** (ícone de funil, neutro; azul com contador quando há filtro ativo); o painel tem linhas de rótulo e campo (Jogos, Fase, Equipes "n de m" que expande a lista, Mínimo de jogos) e o editor de Condições; as etiquetas ativas ficam pequenas, com o link **Limpar**. O comportamento (URL, limite de 5 condições, J/T fora das condições, regras de titular/banco) não muda.

## Linhas e controles na proporção da fonte (22/12/2026)

Foi solicitado que linhas, botões, painel e etiquetas acompanhem a fonte menor, que o mínimo de jogos deixe de ter campo próprio e que "Saindo do banco" tenha um nome menor. Substitui o que está acima sobre esses pontos:

- Linhas: 35px para 27px no desktop; no celular 64px para 35px (atleta e equipe) e 35px para 29px (uma linha). No celular a equipe sob o atleta passa a ser texto: dois links empilhados exigiriam 48px por linha.
- Controles: texto de 13px, 32px de altura no desktop e 36px no celular. Etiquetas de 12px.
- "J · Jogos" entra nas Condições; links antigos com `games>=N` continuam valendo e aparecem como condição.
- "Limpar filtros" da barra só aparece quando há busca ou base de dados escolhida; os filtros do painel se limpam pelo "Limpar" das etiquetas.
- "Vindo do banco" substitui "Saindo do banco".

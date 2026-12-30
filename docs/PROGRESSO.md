# Progresso atual

Atualizado em 28/12/2026. [Checkpoint anterior](../historico/progresso/2026-11-30-antes-interface-publica.md).

## Importar box score sem preparação manual — 28/12/2026

- Pedido: o box score já tem todas as informações; a tela de preparação deve valer só para jogos de súmula. Fluxo: importar, conferir atletas só em caso de dúvida, ver o jogo como ficará publicado, confirmar ou editar.
- Titulares, capitão, participação e estatísticas vêm do PDF. Uma confirmação cria o que falta, salva a revisão e publica ([ADR 027](decisoes/027-confirmacao-unica-do-pdf.md)).
- Os box scores da Série Ouro vêm com o campo de técnico vazio: o jogo é publicado com técnico não informado, a menos que seja escolhido em **Editar**.
- Migration `20261228160000_pdf_confirmation`. Conferido em cópia local com os 17 box scores FIBA e o do Basketball Site: a prévia é igual ao resultado gravado. O envio pelo admin publicado ainda depende dos arquivos reais.

## Criar jogo e elenco pela revisão do PDF — 27/12/2026

- Pedido: trazer do sistema anterior a criação automática do que falta, com o verificador de compatibilidade de nomes.
- A revisão do PDF compara equipes, jogo e atletas com os cadastros e, em uma confirmação, cria o jogo, inscreve a equipe, cadastra e inscreve atletas e associa as linhas ([ADR 026](decisoes/026-criacao-pela-revisao-do-pdf.md)).
- Cada atleta mostra os cadastros parecidos com a porcentagem. Nomes sem sobrenome do meio, com iniciais ou cortados são reconhecidos (`src/boxscore/name-compatibility.ts`). Nome parecido nunca é associado sozinho, a não ser com a mesma equipe e a mesma camisa.
- Migration `20261227193000_pdf_setup` (só funções novas). Conferido em cópia local com os box scores reais da Série Ouro. Nenhum dado real foi criado por esta entrega.
- O local do jogo deixa de receber a data quando o PDF não informa o ginásio.

## Conquistas ao concluir o campeonato — 27/12/2026

- Pedido: ao terminar o campeonato, atribuir a colocação à equipe e aos jogadores e premiar o cestinha só com pontos da fase regular. Com boxscore, também os líderes em assistências, rebotes, tocos e roubos. No empate, vence quem jogou menos partidas da fase regular.
- **Concluir campeonato** mostra as colocações e os líderes calculados; uma confirmação conclui e publica tudo na mesma transação ([ADR 025](decisoes/025-conquistas-na-conclusao.md)). O que não puder ser determinado aparece como aviso e não é publicado.
- Migration `20261227171500_dispute_completion_achievements` (só funções novas), aplicada no merge.
- A tela antiga **Colocações e honrarias** continua sem acesso no formato atual. Outros prêmios (ex.: MVP) ainda não têm tela.

## Importação de PDF — 27/12/2026

- Pedido: fazer a importação de PDF funcionar. Nenhum PDF tinha sido gravado no banco até esta data.
- Causa encontrada: os leitores do Box Score FIBA e do Basketball Site procuravam cada número em uma posição fixa da página, e a largura das colunas muda de jogo para jogo. Deslocadas de 6 a 10 pontos, as colunas dos quatro PDFs de referência eram recusadas em 15 de 16 casos.
- Os números passam a ser lidos pela ordem das colunas (`src/boxscore/parser.ts`, `src/boxscore/site-parser.ts`). O resultado dos quatro PDFs de referência não mudou. Teste em `src/boxscore/layout.test.ts`.
- Conferido com os 17 box scores reais da Série Ouro enviados em 27/12/2026: 7 eram recusados pela posição fixa das colunas ou porque o nome do árbitro com **(BRA)** parecia uma equipe, e outros 2 por estarem em inglês ou sem a coluna **EF**. Todos passam a ser lidos, com a soma dos atletas igual aos totais impressos. Sem a coluna, a eficiência é calculada pela fórmula do relatório e a revisão avisa.
- PDF recusado agora mostra o motivo e o código da conferência que falhou (`src/boxscore/failure.ts`), inclusive quando é súmula digitalizada, que não tem texto para ler.
- Sem mudança de banco. O envio com um PDF real pelo admin publicado ainda não foi comprovado.

## Retirar papel do cadastro — 27/12/2026

- Pedido: permitir retirar o papel de técnico de quem foi cadastrado assim por engano. Antes o banco recusava sempre (`role_removal_not_supported`) e a caixa ficava travada.
- **Técnico** pode ser desmarcado em Editar pessoa quando não há vínculo ativo na comissão. Vínculos encerrados e súmulas antigas são preservados, e o papel pode voltar.
- **Atleta** só pode ser desmarcado se nunca foi usado (elenco, ficha ou premiação).
- Migration `20261227171000_role_removal`. Testes em `src/people/role-removal-database.test.ts` e `tests/people.spec.ts`.

## Reforma visual do perfil do jogador — 27/12/2026

- Só apresentação (`src/player-profile`): camisa e números da temporada no topo, V/D nos jogos, mais métricas em Ver jogos, recordes com data e adversário e tabela de Estatísticas que cabe no celular. Regras em `docs/design/PUBLICO.md`.
- Box score nas páginas públicas (mesma PR): tabela na página do jogo de PDF, em três grupos de colunas (Principais, Arremessos e Outros) (`src/publication/boxscore-view.ts`), conjunto **Essenciais do boxscore** corrigido e números do box score no perfil. Testes em `tests/public-boxscore-game.spec.ts` e `tests/player-boxscore.spec.ts`. Ainda não há jogo de PDF publicado para conferir com dados reais.
- Próximo passo: aprovação do visual pelo responsável, merge e alinhamento do site da FECABA.

## Técnico que também joga — 26/12/2026

- Pedido: mostrar os técnicos na busca de **Adicionar atleta** da preparação, para não duplicar o cadastro de quem também joga.
- A busca passa a trazer todas as pessoas, com **Técnico** ao lado de quem ainda não é atleta. Ao usar um técnico, o mesmo cadastro recebe o papel de atleta e entra no elenco (`src/people/quick-athlete.tsx`). O operador vê o técnico na lista, mas só o administrador pode incluí-lo.
- Sem mudança de banco nem de regra. Testes em `tests/sheet-preparation.spec.ts`.

## Formato e classificação — 24/12/2026

- Pedido: melhorar também esta aba, na linha das demais telas do admin.
- Fase classificatória e eliminatórias lado a lado a partir de 640px; as fases aparecem em sequência logo abaixo, e **Salvar** fica preso no topo.
- **Classificação atual** visível direto na aba, em tabela compacta (`src/regulation/setup-standings.tsx`).
- Saiu o nível **Opções avançadas**: cada opção é uma linha que já mostra o valor em uso.
- Sem mudança de banco nem de regra. Testes em `tests/competition-setup.spec.ts`.

## Jogos, súmula, Campeonatos, celular e PDFs — 24/12/2026

- Pedido: as sete melhorias propostas para as outras páginas, na linha de Equipes e elencos, com a lista de jogos toda em azul sem negrito e o número de registro visível na preparação.
- **Topo:** volta, campeonato, categoria e Sair em uma linha; os links públicos ficam em **Ver no site**. Dentro da súmula, a barra mostra o jogo, a situação, **Salvar rascunho** e o menu **…**.
- **Jogos:** o confronto abre a súmula e o lápis edita o jogo. Data e horário na mesma coluna (ordenar só pelo horário deixou de existir). No celular, cada jogo ocupa duas linhas, com filtros e ordem no menu **…**.
- **Súmula:** equipes lado a lado na preparação a partir de 800px, com o registro ao lado do nome; lançamento em uma linha no topo e as duas tabelas visíveis em meia tela.
- **Janela do jogo:** **Salvar e abrir súmula** em um clique; a lista de equipes só abre ao clicar ou digitar.
- **Campeonatos:** filtros no botão **Filtrar**; categoria e naipe juntos; Divisão só quando existe. **PDFs:** destino e arquivo na mesma linha.
- Sem mudança de banco nem de regra. Testes em `tests/admin-half-screen.spec.ts`.

## Reforma de Equipes e elencos — 24/12/2026

- Pedido: menos botões, menos cliques e uso com a tela dividida ao meio (foto da súmula ao lado). De 640px em diante, equipes e elenco ficam lado a lado, com densidade de computador quando há mouse. As abas do campeonato seguem a mesma densidade.
- **Elenco:** clicar no nome edita a pessoa; clicar no número muda a camisa na própria lista (`src/people/jersey-cell.tsx`; Enter ou sair do campo salva, Escape cancela, trocar de janela não salva). As demais ações ficam no menu **…** da linha e da equipe (`src/ui-system/action-menu.tsx`).
- **Adicionar atleta:** sem resultado na busca, Enter abre o cadastro com o nome digitado.
- Nenhuma ação foi retirada, e não há mudança de banco. Testes em `tests/people.spec.ts`.

## Jogos da súmula eletrônica — 23/12/2026

- A Base recebe o jogo oficial do projeto separado `sml` já com placar, estatísticas e faltas prontos ([ADR 024](decisoes/024-jogos-da-sumula-eletronica.md)). Uma correção vira nova publicação do mesmo jogo, e o painel não edita jogo que veio de lá.
- Também atende busca de atleta por nome e cadastro de atleta novo, com aviso de nomes parecidos.
- Entrada só por ligação interna entre Workers (`Sumula`, em `src/server/admin-worker.ts`). **Ligada em 24/12**: migration `20261224010000_sumula_integration`, `admin` e `preview` publicados e `SUMULA_KEY` criada, com o hash em `private.sumula_keys`. Nenhum jogo foi recebido ainda.
- Para desligar, preencha `revoked_at` da chave em `private.sumula_keys`.
- O banco passou a receber as migrations no merge da `main`, pela integração do Supabase com o GitHub.

## Campeonatos públicos por organizadora — 23/12/2026

- Função pública nova `list_public_organizer_championships(p_organizer_id)`: devolve só os ids dos campeonatos da organizadora que têm alguma disputa visível. O site da FECABA usa para mostrar campeonato novo sem lista fixa; campeonato de outra organizadora (como "Teste") fica de fora.
- Só acrescenta (nada muda em contratos existentes). Teste em `src/competition/organizer-championships-database.test.ts`.
- Migration `20261223193036_public_organizer_championships` aplicada no banco em 23/12 com autorização do Renato; `anon` recebe os 2 campeonatos da FECABA (Copa ES e Circuito Capixaba).

## Barra de navegação fixa — 22/12/2026

- A barra de navegação pública fica presa ao topo durante a rolagem. A busca global fica dentro dela, ao lado da marca, também no computador; o caminho da disputa vem abaixo e rola com a página.
- O cabeçalho das tabelas e as abas do atleta se prendem logo abaixo da barra (`--public-bar-height`). Em telas muito baixas a barra rola junto.
- A fonte das tabelas de estatística no computador passou de 12px para 16px, com linhas de 35px; o celular segue em 11px.
- A lista de atletas voltou para 50 linhas por página. O contrato ainda aceita 20, 30 e 100.
- Testes em `tests/public-interface-cleanup.spec.ts` e `tests/player-statistics-boundaries.spec.ts`.

## Rolagem das tabelas — 22/12/2026

- As tabelas públicas rolam por dentro só para os lados; na vertical seguem a página. A altura máxima de 70vh saiu. Substitui o ajuste da PR #125, do mesmo dia.
- O cabeçalho das colunas fica preso ao topo da tela enquanto a tabela passa (`src/ui-system/pinned-table-head.ts`): acompanha a rolagem lateral e ordena como o original.
- Testes com toque real em `tests/player-statistics-refinement.spec.ts` e de alinhamento em `tests/player-statistics-boundaries.spec.ts`.

## Caminho do admin até o site: 10 correções — 22/12/2026

- **Vínculo encerrado:** pode ser reaberto na mesma equipe sem regra de transferência. A permissão de transferência passa a ficar em **Formato e classificação → Opções avançadas → Transferências de atletas**, e o painel lista todas as equipes inscritas como destino.
- **W.O.:** o campeonato com W.O. pode ser concluído (a regra vem da configuração atual), e editar data, local ou mando do jogo mantém o W.O. ou a decisão administrativa.
- **Equipe renomeada:** nome e sigla novos chegam à busca, às listas e às estatísticas; o nome antigo continua encontrando a equipe, e a página dela não quebra.
- **PDF:** a folha do admin sai completa em campeonato privado, e a folha pública já publicada continua disponível enquanto há correção em rascunho.
- **Outros:** campeonato concluído ou cancelado mostra a mensagem certa; mudar a fase de jogo publicado atualiza as estatísticas; a sugestão de colocações em **Conquistas** usa a configuração atual do campeonato.
- Migration `20261222184400_admin_public_flow_fixes` aplicada em `nizmasjddyrhmevvfviz` depois da publicação do `admin`, com as 19 funções conferidas por hash. Testes em `src/regulation/admin-public-flow-database.test.ts`.
- [PR #123](https://github.com/renato-lucindo/next/pull/123), merge `04d4a6c`, CI verde (o job `design` foi repetido uma vez por uma corrida de rolagem no protótipo de estatísticas) e `admin` publicado pela `main`.

## Facilidade de uso para o operador — 22/12/2026

- **Lançamento:** o erro aparece ao lado do campo, sem tirar o cursor, e indica o código aceito (`src/games/sheet-entry-help.ts`). As recusas de lances livres, empate e prorrogação informam a equipe e os números.
- **Rascunho automático:** a súmula é salva em segundo plano a cada 10 lançamentos (`AUTOSAVE_EVERY`), só em jogo ainda sem resultado. Envio sem confirmação é repetido com o mesmo pedido.
- **W.O. em uma tela:** **Editar jogo → Publicação e situação → Registrar W.O.** abre a escolha da equipe ausente, os relacionados da presente e **Salvar e publicar**. As outras decisões seguem no painel do administrador.
- **Textos:** o admin usa só **campeonato** (antes também "disputa") e **Editar jogo** na lista, na janela e na súmula. Removido "Ambiente de avaliação".
- **Operador:** não vê mais **Excluir** inscrição nem **Editar elenco aqui**; **Adicionar atleta** continua na preparação.
- **Lista de jogos:** situação **Rascunho** para súmula salva sem resultado. Migration `20261222144004_game_list_draft` (campo `draft`) aplicada em `nizmasjddyrhmevvfviz` depois da publicação do admin, com a função conferida por hash.
- [PR #121](https://github.com/renato-lucindo/next/pull/121), merge `c0a8ef9`, CI verde e `admin` publicado pela `main`.
- Foi decidido manter como estão: resumo e prazo de 24 horas antes de publicar, avisos de escalação sugerida e de técnico ausente, e legenda fixa dos códigos.

## Regulamento e grafia das posições — 22/12/2026

- **Estrutura livre**: **Salvar rascunho privado** recusava qualquer estrutura com confrontos, por uma variável ambígua em `private.valid_regulation_draft`. O banco também passa a aceitar a classificação geral entre grupos (`qualificationPools`), que o site já validava.
- Posições com grafia única: **Ala-armador** e **Ala-pivô**, na importação e como sugestão no campo **Posição** do cadastro. As formas antigas continuam aceitas em revisões já gravadas.
- Migration `20261222131801_regulation_rules_and_positions` aplicada em `nizmasjddyrhmevvfviz` (funções conferidas por hash contra o arquivo). Teste de paridade em `src/regulation/qualification-draft-database.test.ts`.

## Capitão com 5 faltas como técnico — 22/12/2026

- O capitão com 5 faltas não joga mais, porém continua ou assume como técnico (FIBA 2024, arts. 7.9 e 40.2). Antes a súmula v2 exigia outro sucessor. D e GD seguem impedindo.
- Migration `20261222125104_sheet_excluded_captain_coach` aplicada (`compute_sheet_facts_v2`), com paridade SQL × TypeScript. Nenhuma súmula gravada tinha esse caso.

## Altura e peso decimais e ano de nascimento no perfil — 22/12/2026

- O perfil público passa a aceitar altura e peso com casa decimal, como o cadastro já aceitava (antes o perfil ficava sem revisão nem publicação).
- Apagar o ano público de nascimento apaga também o ano parcial guardado em `private.athletes.birth_year`, que o perfil voltava a exibir. Ano vindo só da importação continua guardado quando outros campos são editados.
- Migration `20261222123247_profile_decimals_and_birth_year` aplicada em `nizmasjddyrhmevvfviz` (funções conferidas por hash). Teste em `src/people/profile-decimals-birth-year-database.test.ts`.

## Faltas de briga (F, F2, FC) na súmula — 22/12/2026

- Códigos novos no lançamento (súmulas v2): **F** (saiu do banco), **F2** (participou) e **FC** (participou, compensada). O B2 do técnico é derivado pelo motor, um por equipe e quarto, com BC automático quando as duas equipes brigam no mesmo quarto ou pela caixa **Penalidade do técnico compensada** em **Editar ação**. Conta para GD e aciona a sucessão.
- D comum passou a ser aceita após a 5ª falta, com B2 ligado. O B2 da D do assistente também passa a contar para GD (nenhuma súmula gravada tinha D de assistente em 22/12).
- PDF: casas com F, DF/D2F depois da última casa, B2 ligado do técnico, GD após a falta que completou o limite e D de reserva que não entrou.
- [PR #116](https://github.com/renato-lucindo/next/pull/116). Migration `20261222115928_sheet_fighting_fouls` aplicada (as 53 súmulas gravadas mantêm os mesmos fatos) (`compute_sheet_facts_v2` e `public_game_period_detail`), com teste de paridade SQL × TypeScript em `src/games/sheet-fighting-database.test.ts`. A página pública anterior não reconhece os códigos: publicar o `preview` antes do primeiro jogo com F.

## Ficha pública acompanha o cadastro — 22/12/2026

- Foi decidido que salvar o cadastro de atleta com ficha já publicada atualiza a ficha no site sem perguntar (`publishOnSave` em `src/people/workspace.tsx`). A prévia **Publicar os dados do perfil?** continua só na primeira publicação. Falha na atualização mantém o cadastro salvo e oferece **Retomar publicação**.
- **Salvar pessoa** sem mudanças também atualiza a ficha publicada que ficou diferente do cadastro. A importação por texto não atualiza a ficha sozinha: ela é acertada no próximo salvamento da pessoa.
- Sem migration. O merge publica o `admin`; `preview` preservado.

## Cadastro, edição e inscrição de atletas — 22/12/2026

- Revisão do fluxo em **Equipes e elencos** (`src/people/workspace.tsx`). Camisa recusada depois de a pessoa ser salva: o formulário continua aberto para corrigir a camisa e reenviar só a inscrição, com a publicação escolhida preservada (antes travava em **Repetir o mesmo envio**).
- **Salvar pessoa** sem mudanças passa a oferecer a publicação que ficou pendente quando a ficha publicada difere do cadastro. Títulos do diálogo corrigidos (**Encerrar vínculo** aparecia como **Adicionar atleta**), e trocar o nome desfaz a confirmação de homônimo.
- Recusas com mensagem própria: camisa em uso, atleta já no elenco, registro federativo de outro atleta e campeonato de teste. Migration `20261222040438_roster_error_messages` aplicada em `nizmasjddyrhmevvfviz` (funções conferidas por hash contra o arquivo; `anon` sem execução).
- [PR #113](https://github.com/renato-lucindo/next/pull/113): CI de `c861ab5` verde. O merge publica o `admin`; `preview` preservado.

## Preparação de jogos mais rápida — 22/12/2026

- **W.O. só na janela do jogo:** a preparação da súmula não oferece mais W.O.; o bloco aparece apenas quando a decisão foi registrada em **Dados do jogo → Publicação e situação**. O `game_operator` passa a ver essa aba somente com W.O. e retirada (o banco já permitia). A equipe ausente sai da súmula ao abrir.
- **Adicionar atleta na preparação:** botão **Adicionar atleta** e opção no fim da busca da vaga (`src/people/quick-athlete.tsx`). Um envio cadastra (ou reaproveita) a pessoa, inscreve no elenco e relaciona no jogo. Camisa de colega fora do jogo vale só na súmula. A ficha pública não é publicada por aqui.
- **Sugestão pela escalação mais usada** (padrão) ou pelo **Último jogo**, por equipe, na barra de preenchimento (`src/games/preparation.ts`). Conta relacionados, titulares, camisa, capitão e comissão nas súmulas salvas da disputa; empate fica com o jogo mais próximo. Trocar é reversível em **Desfazer**.
- Migration `sheet_preparation_recent`: `get_game_sheet_preparation` devolve `recent` (até 40 súmulas). O campo é opcional no cliente; aplicar depois da publicação do admin, porque o contrato anterior é estrito.

## Visualização da súmula em nova aba — 22/12/2026

- Branch `claude/project-thread-0743g3`: no admin, **Baixar súmula (PDF)** passou a **Visualizar súmula (PDF)**. O PDF abre em nova aba no visualizador do navegador (`Content-Disposition: inline` em `GET /api/games/:id/sheet.pdf`), como no site da FECABA; baixar ou imprimir fica no próprio visualizador. Falhas nessa aba (sessão encerrada, jogo sem súmula) aparecem como texto legível, não como JSON.
- Sem migration. Publicação do `admin` pelo merge na `main`; `preview` não é publicado nesta unidade.

## Perfil `game_operator` (operador de jogos) e ativação de acesso — 21/12/2026

- Branch `feat/operador-jogos-permissoes`: diagnóstico do acesso bloqueado de `raffs0311@gmail.com` (`admin_access` singleton e convite com `redirect_to=http://localhost:3000` sem definição de senha) e implementação do perfil dedicado `game_operator` no banco, Worker/DO e interface do admin.
- Banco (`nizmasjddyrhmevvfviz`): aplicadas e versionadas as migrations `20261221201844_operator_access_core`, `20261221201932_operator_access_read_rpcs_part1`, `20261221202011_operator_access_read_rpcs_part2`, `20261221202102_operator_access_write_rpcs_part1` e `20261221202157_operator_access_write_rpcs_part2`. Mantém `public.admin_access` singleton (fail-closed), adiciona `public.operator_access` (RLS própria), `private.entity_creators`, `private.game_operator_access` e `public.get_game_edit_access`.
- Permissões aplicadas no banco e refletidas no Worker (`SessionStore`, `GET /api/games/:id/edit-access`, preservação de sessão em `403 action_forbidden`) e na UI do admin: `game_operator` lê dados operacionais, cadastra novos atletas e vínculos ativos (sem editar existentes nem técnicos), cria jogos, edita jogos em aberto (em jogos preexistentes trava o par de equipes e rodada/fase, liberando **Trocar mando**, agenda, arbitragem, súmula, **Salvar e publicar** e **W.O.**), e corrige jogos finalizados/publicados **somente quando publicados por ele mesmo dentro de 24h** da primeira publicação/decisão. PDFs, importação em texto, decisões administrativas, regulamento/formato, equipes/inscrições e criação/edição de campeonatos ficam bloqueados.
- `raffs0311@gmail.com` habilitado em `public.operator_access` como `game_operator` (advisors de segurança e performance sem novos alertas).
- Branch `feat/definir-senha-admin`: adicionado fluxo de **Definir / redefinir senha** no `/admin` (`POST /api/password/request` e `POST /api/password` no Worker, preservando a fronteira de cliente sem tokens expostos no bundle e exigindo autorização ativa em `admin_access`/`operator_access` antes de atualizar a senha), permitindo concluir links de convite (`type=invite`) e recuperação (`type=recovery`) do Supabase Auth diretamente no painel.
- Verificação local: `npm run gate` completo PASS (190 arquivos Vitest / 910 testes, 18 suítes SQL `test:db`, 36 testes Worker `test:access`, `test:pdf-runtime`, lint, format, typecheck, builds e `secrets`). Publicação automática do `admin` via merge na `main` após CI verde; `preview` preservado.

## Busca sem acento global, listas imediatas e fluxos do admin — 20/12/2026

- Branch `fix/busca-sem-acento-e-fluxos`: removida a exigência de 2 caracteres ou texto preenchido nos seletores do admin (`GamePicker`, `CreateChampionshipPicker`, `OrganizerField`, `SetupPicker`, `PersonPicker` / `MembersWorkspace`), abrindo opções imediatamente.
- Busca insensível a acentos global nas RPCs de listagem (`public.list_teams`, `public.list_registrations`, `public.list_competitions`, `public.list_games`, `public.list_games_ordered`, `private.list_admin_games_filtered`, `private.list_competition_organizers`, `private.list_admin_dispute_catalog_with_organizer`, `public.list_persons` incluindo apelido e `public.read_test_dispute`) e nos filtros locais do frontend (`setup-options`, `competition/screens`, `team-statistics/public-page`).
- Comboboxes passam a destacar a primeira opção para seleção imediata com `Enter` e `GamePicker` seleciona correspondência exata sem acento ao sair do campo (`Tab`/blur).
- Arbitragem (`src/games/officiating-editor.tsx`, `src/games/workspace.tsx`): mantida a hierarquia das funções; removidos `window.confirm` e a limpeza em cascata ao editar/limpar função anterior (preserva funções seguintes já preenchidas e valida a sequência ao salvar).
- Cadastro unificado de equipe + inscrição na disputa em uma etapa (`src/teams/screen.tsx`) com nome público opcional e retentativa idempotente; botão condicional **Limpar filtros** na aba **Jogos**.
- Motivo de confirmação/revisão do perfil público de atleta (`src/player-profile/contract.ts`, `publication-panel.tsx`, `profile-save-review.tsx`) corrigido (typo `pelo menos3caracteres`) e tornado opcional (0..2000 unidades UTF-16).
- Migration `20261220004108_accent_insensitive_search_and_optional_profile_reason` aplicada em `nizmasjddyrhmevvfviz` (conferida somente leitura: busca `"alv"` retorna `Clube de Natação e Regatas Álvares Cabral`, `authenticated` com `EXECUTE` e `anon` negado em `private.public_search_key`, revisão sem motivo aceita, sem novos alertas nos advisors).
- Gate local (`npm run gate`: 188 arquivos Vitest, `test:db`, `test:access` 35/35, `test:pdf-runtime`, builds e segredos) e 148 testes Playwright (desktop e mobile) PASS. Publicação automática do `admin` via merge na `main` após CI verde; `preview` preservado.

## Refinamento de textos, cabeçalho do admin e busca pública — 19/12/2026

- [PR #105](https://github.com/renato-lucindo/next/pull/105) (merge `54a2fa6`, CI verde): removidos textos auxiliares redundantes no cadastro de pessoas (`src/people/person-fields.tsx`), no editor de jogo (`src/games/workspace.tsx` — remoção de "Não encontrou uma equipe na disputa?" e enxugamento de `#actual-time-help`) e em **Formato e classificação** (`src/regulation/setup-workspace.tsx`, `src/regulation/setup-options.tsx`), preservando avisos de pendência reais e `aria-describedby`.
- Adicionado placeholder `Buscar ou digitar local…` em `VenuePicker` (`src/games/venue-picker.tsx`) e igualado o `gap` de `.venue-picker` no modo compacto (`src/competition/compact.css`), nivelando todos os rótulos e campos da linha **Agenda**.
- Cabeçalho do campeonato (`src/competition/screen.tsx`, `src/competition/screen.css`) separado em duas linhas limpas (nome + seletor de disputa + voltar acima; barra de abas em linha única ocupando 100% abaixo), eliminando quebra das 5 abas em 1366px.
- Barra de busca global pública (`src/public-ui/navigation.css`): botão **Buscar na base** nivelado à altura de `2.5rem` (40px) do campo de busca a partir de 640px.
- 133 testes Playwright (desktop e mobile) + `npm run gate:ui` PASS. Publicação automática do `admin` via merge na `main` após CI verde; `preview` preservado (aguardando publicação manual quando autorizada).

## Alinhamento de campos e remoção de textos redundantes no admin — 19/12/2026

- [PR #104](https://github.com/renato-lucindo/next/pull/104) (merge `9af2af2`, CI verde): uniformizada altura e alinhamento vertical de controles na mesma linha em **Jogos** (`Importar PDFs` e `+ Novo jogo` acompanhando a referência de 44px dos filtros), cabeçalho da disputa (`Disputa atual` e `Voltar aos campeonatos` em 44px), diálogo **Novo/Editar jogo** (5 campos da **Agenda** e checkbox de **Horários reais** alinhados em `2.625rem`, com rótulos nivelados), botões compactos (`2.25rem` em `.compact-pilot`, diálogo de pessoa, rodapé da comissão/navegação da súmula e critérios de desempate).
- Removidos os textos redundantes `Horários de Brasília.` (mantendo a exibição da duração calculada quando houver horário de fim) e `Marque apenas para jogos eliminatórios.` no editor de jogo.

## Publicação de W.O. e fechamento da súmula em PDF — 19/12/2026

- Branch `fix/wo-publicacao-sumula-pdf`: em **Salvamento e publicação** da súmula, jogos com equipe ausente passam a exibir **Salvar rascunho** e **Salvar e publicar** (ou **Salvar e republicar** quando há nova edição ou versão do jogo atualizada), gravando o rascunho, registrando/atualizando a decisão de W.O. e publicando a visibilidade do jogo quando estava em rascunho privado (`draft` → `published`), mantendo W.O. fora de `public.published_games` e das estatísticas dos atletas.
- Lista administrativa de jogos (`private.list_admin_games_filtered`, migration `20261219141557_admin_wo_game_listing` aplicada em `nizmasjddyrhmevvfviz`) passa a exibir o placar da regra de W.O. (`20 × 0` / `0 × 20`) e situação **W.O.** (e **Decisão** em vitórias administrativas), conferido somente leitura no jogo 19 (`51b280d3-efd5-4e7e-b52f-d238ec859e26`: `decision: "wo"`, `score: { home: 0, away: 20 }`, sem novos alertas nos advisors).
- PDF da súmula de W.O. (`src/scoresheet/print-pdf.ts`): inclui os dois traços horizontais de fechamento no início da contagem de pontos antes da diagonal, fecha os campos de faltas de titulares e comissão da equipe presente, mantém abertos os campos de técnico/assistente da equipe ausente e não gera a página de scout (1 página).
- Gate local (`npm run gate`) e 64 testes Playwright (`sheet`, `sheet-desktop`, `finalization`, `games`, `admin-accessibility`) PASS. Publicação do `admin` via merge na `main` após CI verde; `preview` preservado.

## UX da preparação da súmula — 19/12/2026

- Branch `feat/preparacao-sumula-ux`, [PR #101](https://github.com/renato-lucindo/next/pull/101). Permite camisas duplicadas temporariamente em **Preparar relacionados e comissão** (inclusive com ações já lançadas, preservando `playerRosterEntryId`), com destaque visual e bloqueio explícito ao avançar/salvar até a correção.
- Número de registro federativo visível no canto direito da barra de busca dos atletas (alinhado) e pesquisável no combobox; sugestão de escalação/titulares/capitão/comissão/camisas ajustada para buscar a súmula salva mais próxima da data do jogo (também cobrindo lançamentos retroativos de jogos anteriores).
- Melhorias de UX: cabeçalhos em linha única (`Titular`, `Capitão`, `Entrou`), reordenação automática por camisa (`0, 1…99, 00`) mantida durante edição, seleção automática do campo de camisa ao focar, resumo de prontidão por equipe, data do jogo no cabeçalho, Desfazer/Refazer na preparação e alinhamento do rodapé da comissão.
- Migration `20261219063651_sheet_preparation_ux` aplicada em `nizmasjddyrhmevvfviz` (conferida somente leitura nos 20 jogos mais antigos: 20/20 com sugestão, 19/20 com registro federativo, `anon` negado, sem novos alertas nos advisors). PR #101 integrada em `644176d`; correção de reordenação por camisa em `fix/ordenacao-camisa-preparacao`.

## W.O. pela súmula — 19/12/2026

- [PR #100](https://github.com/renato-lucindo/next/pull/100): a súmula ganhou o campo **Equipe ausente**. Só a equipe presente é relacionada e **Registrar W.O.** grava a decisão W.O. do jogo (sem finalizar súmula, sem placar empatado). O W.O. não publica jogo disputado e fica fora das estatísticas e médias dos atletas (decisão do responsável). O PDF imprime a equipe ausente.
- Contrato, prévia e `private.save_game_occurrence` aceitam a regra de W.O. da configuração flexível (`competition_setups.occurrenceRules.wo`) quando não há regulamento. Migrations `20261219055950_flexible_wo_rule` e `20261219060556_flexible_wo_withdrawal` (W.O. da configuração conta como resultado anterior na desistência) aplicadas no banco em 19/12.
- Regra do responsável (19/12/2026): aplicar as migrations ao concluir, sem esperar autorização.

## Organização do repositório — 17/12/2026

- `AGENTS.md` e `CONTRIBUTING.md` reescritos para qualquer agente: sem prefixo obrigatório de branch, sem regras de cota e agendamento, merge após a tarefa completa com CI verde, e a autorização permanente de migrations retirada (cada migration exige autorização do responsável). Registrado que merge na `main` publica o Worker `admin`.
- 35 planos e relatórios de validação de unidades concluídas movidos de `docs/` e `docs/design/` para `historico/documentacao/planos/` e `historico/documentacao/validacoes/`, com os links atualizados.
- Branches antigas arquivadas em `arquivo/branches-antigas-20261217` (um commit cujos pais são as pontas de cada branch).

## Confrontos da fase regular — 26/11/2026

- Unidade `codex/confrontos-fase-regular`, [PR #91](https://github.com/renato-lucindo/next/pull/91). Código `7745178`, main atual incorporada por merge em `0a2c0dd`, base integrada `5c9605b`. Entrega solicitada: uma PR administrativa para main; outras PRs preservadas.
- Checkbox e quantidade no formato, prévia paginada por rodadas, um ou dois turnos e grupos. Usa inscrições reais; evita pares já cadastrados. IDs e comandos conservados em resposta perdida; itens confirmados não são reenviados.
- Correção expressa do responsável: **Trocar mando somente em Editar jogo**. Dados restantes continuam no editor existente. Bloqueios de jogo encerrado e decisões administrativas preservados.
- Evidência focal: 15 testes unitários PASS; oito testes novos de Chromium PASS em desktop/celular. Regressão ampliada: 45/46 PASS em paralelo; único timeout por sobreposição do seletor passou isoladamente, sem alterar o teste ou timeout. Desktop 1366/1920, celular 390/320 e axe conferidos. Quatro regressões do scanner da main incorporada PASS.
- [CI de `2c4bebef96c8461f2fb7c27971b7a5d34b911b0d`](https://github.com/renato-lucindo/next/actions/runs/45682538396) **SUCCESS**, sete checks aprovados, incluindo gate completo, dois shards de browsers, design, WebKit e validate. Gate local: 835 testes PASS; inicialização do banco de ordenação atingiu 10 s em paralelo, passou isoladamente (2/2), e as etapas restantes passaram. Nenhum timeout ou teste alterado. Revisão posterior exclusivamente documental reutiliza essa evidência de código inalterado.
- Revisão do autor com design system (ações, campos, checkbox, diálogo e tabela), `ui-ux-pro-max` e Web Interface Guidelines. Capturas e axe locais em `.preview-artifacts/`; sem parecer independente ou aceite humano declarado. [Plano](../historico/documentacao/planos/PLAN-CONFRONTOS-REGULARES.md).
- Preview atualizado em 26/11/2026 após instrução expressa do responsável: [admin-publicacao](https://admin-publicacao.renato-lucindo-jr.workers.dev/), versão `7c5830cf-6770-4cc6-84a2-7c47b1cdeb5f`. Composição preserva a fonte anterior `039d78a` e aplica somente o patch administrativo/testes da PR #91 em `53e177d`; cabeçalho `X-Bdb-Source: pr91-53e177d-on-039d78a`. Patch SHA256 `3c61d126d432e730f31d0c0797ce411b96cf1afed057d97dc9f1bd998482e8b2`.
- Build, dry-run, 15 testes unitários e oito browsers da composição PASS. Deploy alterou apenas três assets administrativos. Smoke remoto: raiz, `/admin`, health e bundle 200; bundle contém geração e troca de mando; catálogo e configuração sem sessão 401. Login humano remoto não exercitado. Configurações, segredos e bindings existentes preservados; outros serviços e PRs não foram alterados. Sem migration, DDL/DML remoto, merge ou publicação de dados.
- Alterações preexistentes de `CONTRIBUTING.md`, skills locais e `skills-lock.json` continuam no checkout original `sync/trabalho-casa`. Unidade em worktree próprio. PRs #89 e #90 apenas consultadas.
- Retomada manual em 26/11/2026 após reset conferido: janela de 5h com 100% restante e semanal com 55%. Nenhuma automação desta unidade foi criada; não há retomada pendente a cancelar.
- 17/12/2026: atendidos os dois apontamentos da revisão automática. O gerador lê os jogos existentes com rodada e não põe uma equipe em duas partidas da mesma rodada (o jogo vai para a primeira rodada livre do turno). O formato fica travado enquanto os confrontos são salvos ou aguardam confirmação. Main incorporada por merge.
- 17/12/2026: o Worker `admin-publicacao` foi excluído a pedido do responsável; o admin passa a publicar a partir da `main`. Integração da PR #91 autorizada pelo responsável.

## Súmula em PDF — 16/12/2026

- Unidade `codex/sumula-pdf` a partir de `5c9605b`, [PR #92](https://github.com/renato-lucindo/next/pull/92) em rascunho. Gera o PDF A4 da súmula dos jogos com súmula lançada (layout da súmula em papel, cores por período), rota `GET /api/games/:id/sheet.pdf` e botão **Baixar súmula (PDF)** no admin. Assinaturas ficam fora desta unidade.
- Migration de leitura `20261216035251_game_sheet_print` (arquivo renomeado para a versão registrada no DEV) aplicada no DEV, com autorização do responsável nesta unidade. Execução restrita a `authenticated` com checagem de admin, sem execução para `anon`. Os 40 jogos com súmula retornaram contexto (35 com arbitragem, 796 de 907 atletas com registro federativo). Advisors sem apontamento novo.
- O DEV tem migrations fora do repositório (`esumula_isolated_schema`, `copa_es_catalog`, `operation_protocol`, `refinement_v3`, `transfer_constraints`). Uma delas trocou `referee` por `crewchief` na tabela de arbitragem, mas `game_officiating_snapshot`/`save_game_editor` ainda usam `referee`. A função do PDF aceita os dois nomes.
- Revisão de 16/12 (tarde), a pedido do responsável: logo do organizador no cabeçalho, lido de `public/organizers/<sigla>.png` (sem logo, o PDF sai sem imagem); linha de meio de jogo contínua em escada nas faltas, como no manual FIBA; diagonal de fim de jogo só na coluna do último ponto; técnico e assistente com três faltas alinhadas às caixas 3 a 5 dos atletas e nome mais largo; P.E. sem prorrogação com diagonal em cada campo; registro vazio fechado com traço; árbitro e fiscais do rodapé só para assinatura; página de Scout (faltas e pontos por período, sem minutos). O modelo aceita, por opção, as regras FIBA 2026 (DI, FL, faltas que contam para GD circuladas) e W.O. (AUSENTE e 20 x 0), que ainda não existem no contrato da súmula lançada.
- Rota pública `GET /api/public/games/:id/sheet.pdf` (sem sessão, chave publicável) e migrations `20261216182931_public_game_sheet_print` e `20261216182945_public_game_sheet_print_definer`: só jogos visíveis no público cuja versão publicada veio da súmula atual; edição não publicada devolve 404. A função de payload passa a ser compartilhada com a administrativa. Aplicadas no DEV com autorização do responsável: anônimo lê 26 de 40 súmulas (as publicadas), nenhuma não publicada; admin segue lendo as 40.
- 17/12/2026: PR #92 integrada na `main`. O gatilho do Workers Builds do admin passou a publicar a partir da `main` (antes seguia a branch desta PR).

## Correções do banco — 16/12/2026

- Unidade `codex/correcoes-banco`, [PR #94](https://github.com/renato-lucindo/next/pull/94), a partir de `5c9605b`. Origem: auditoria da PR #93. O único banco em uso é `nizmasjddyrhmevvfviz`; `yjnbemfeyjhxhomprlnm` está abandonado.
- Aplicadas no banco com autorização do responsável: `20261216173637_official_role_referee` (37 jogos `crewchief` → `referee`, CHECK restaurado), `20261216173653_private_explicit_deny` (9 políticas), `20261216173656_foreign_key_indexes` (20 índices) e `20261216173658_administration_private_wrappers`. O editor voltou a mostrar o árbitro principal nos 37 jogos (conferido como admin, em transação somente leitura). Os advisors não acusam mais tabelas sem política; restam 2 FKs de `published_games`, cobertas pela chave primária.
- Repo reconciliado: 12 migrations renomeadas para a versão registrada e 6 da e-súmula trazidas do banco; todas batem por MD5 (ignorando CR). As três migrations da súmula impressa (`game_sheet_print`, `public_game_sheet_print`, `public_game_sheet_print_definer`), aplicadas no banco a partir da PR #92, foram trazidas para a `main` em 17/12 com conteúdo idêntico ao registrado (MD5).
- PR #94 integrada.

## PR89 — interface pública, perfis e tabelas

Mesma branch **codex/perfis-equipes** e[PR89](https://github.com/renato-lucindo/next/pull/89).
Fonte publicada **2e332c290475641ccec4b1d6b314a6c5060c6974**. O fechamento documental não altera runtime.
[Matriz](../historico/documentacao/planos/PLAN-TABELAS-MOBILE.md) · [validação](../historico/documentacao/validacoes/VALIDACAO-TABELAS-MOBILE.md) · [capturas e provas](design/evidencias/2026-11-30-publico-enxuto).

Cabeçalho sem atalhos Administração/Campeonatos, sem situação do campeonato e com busca em linha própria alinhada à classificação. Retornos às listas removidos; abas Equipes/Jogadores preservam a consulta de origem. Outros retornos mantidos. Consultas sem texto redundante de carregamento, com aria-busy e retry.

Equipes usa3selects nativos na mesma linha até639px, com múltipla seleção, Todas/Nenhuma, fase, modo e estado/URL preservados; desktop mantém controles atuais. Recordes usam nomes completos e3linhas em todas as larguras: rank+marca à esquerda, data à direita, confronto central e contexto secundário; expansão e alternância preservadas. Jogos da equipe reutilizam a estrutura compacta no mobile. Correções anteriores de camisa, azul#075FCA e prorrogações azuis permanecem.

## Verificação real

Políticas11PASS.867unitários verificados em duas etapas:866PASS e1timeout na suíte completa; o arquivo foi repetido isoladamente com2PASS, preservando30s. Continuação do gate PASS:19transportes,16banco local,35Worker/acesso,1PDF, lint/formato/tipos/builds/fronteiras/segredos.82Chromium+38WebKit na revisão final, incluindo axe e matriz320/375/390/430/639/640/768/1366. Catálogo6larguras e17cenários do piloto PASS. No WebKit ampliado local,136PASS e2limitações de overscroll do Windows; expectativas preservadas para a CI macOS. Navegação extensa repetida dentro do limite, sem novos skips.

CI do HEAD final, SHA e resultado real ficam no corpo da[PR](https://github.com/renato-lucindo/next/pull/89) e nos[checks atuais](https://github.com/renato-lucindo/next/pull/89/checks); entrega exige validate SUCCESS. A CI46002506889 aprovou6372909 antes desta revisão e não substitui a CI atual. origin/main avançou para5c9605b com a PR90 de segurança, sem alterar runtime; scanner vigente também executado localmente, PASS.

## Serviços e preservação

[Preview](https://preview.renato-lucindo-jr.workers.dev/publico.html#b5433b13-a8f9-4baa-b4d9-08066ebf3e96) e[admin](https://admin.renato-lucindo-jr.workers.dev/) na fonte2e332c2.
Admin versão02ff160b-89d4-46cb-8e91-91832ff1e3f4, deploymentdb061d59-c6e8-4c43-8e22-3299b07672f4.
Preview versãoade083ec-4eec-4bc7-8bcc-8501007a1569, deployment2e830641-1c8d-400b-8077-eda7ea17caef.
Health/raiz200, APIs privadas401/403 e80assets conferidos por SHA256. 108combinações reais publicadas PASS, em seis larguras e dois engines, com0overflow.
Configurações/vínculos comparados antes/depois, exceto fonte/anotações esperadas, PASS. Sessões preservadas.

**admin-publicacao intacto:** fontepr91-53e177d-on-039d78a, versão7c5830cf-6770-4cc6-84a2-7c47b1cdeb5f, deployment0550af8b-8e47-45ef-9d7d-5714a14e1ba9, namespace2f3752c7b23049e0a4dec04ba7b05e8f. Sem banco remoto, migration, alteração de cálculos, dados humanos ou merge. Checkout humano, skills/CONTRIBUTING locais, PR91 e outros worktrees preservados.

Revisão autoral, sem parecer independente, leitor de tela humano ou aceite humano presumidos. Próximo passo: avaliação visual do responsável e aceite explícito para integrar, condicionado à CI do HEAD. A escolha Todos/Fase regular em Jogadores permanece fora desta revisão.

CI394b3a3/run46429143363: gate completo (867unitários), design e catálogo PASS, mas6falhas Chromium e1WebKit. Não é aprovação. Corrigidos retorno ao catálogo pela marca, cabeçalho dos jogos compactos e índice de J após remover Situação; súmula desktop volta de448 para380px, mantendo limite400; reserva de altura desconta cabeçalho/identificação e permite crescimento natural. Teste do rodapé verifica reserva limitada e fluxo, em vez de exigir altura constante de conteúdo extenso. Select nativo usa digitação T/P, preservando valor/foco sem menu do sistema, conforme [implementação WebKit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLSelectElement.cpp).51testes focais,174consumidores Chromium e80WebKit PASS, com8dispensas anteriores; gate UI repetido PASS. Fonte2e332c2 preserva lógica/dados; publicação e108combinações repetidas. Resultado final da nova CI fica no corpo/checks da PR.

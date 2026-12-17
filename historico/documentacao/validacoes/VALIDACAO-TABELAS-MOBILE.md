# Validação — interface pública, tabelas e navegação

Revisão de30/11/2026, fonte **2e332c290475641ccec4b1d6b314a6c5060c6974**, branch codex/perfis-equipes, mesma[PR89](https://github.com/renato-lucindo/next/pull/89).
[Matriz aprovada](../planos/PLAN-TABELAS-MOBILE.md) · [provas atuais](../../../docs/design/evidencias/2026-11-30-publico-enxuto) · [validação anterior preservada](../../progresso/2026-11-30-validacao-tabelas-anterior.md).

## Resultado observado

- Cabeçalho sem atalhos Administração/Campeonatos e sem situação do campeonato. Busca em linha própria abaixo da navegação; bordas coincidem com a classificação principal. Campanhas da equipe também deixam de mostrar a situação, removendo coluna e largura correspondentes.
- Retornos às listas de equipes/jogadores removidos. A aba correspondente conserva a URL de origem, incluindo filtros, ordem, página, seleção extensa e rolagem. Retornos à equipe, jogador, busca e jogo continuam conforme o contexto, com foco visível e sem sublinhado permanente.
- Equipes até639px: três selects nativos na mesma linha,44px/16px, seleção múltipla e comandos Todas/Nenhuma, Fase e Total/Por jogo. Opções, estado/URL e desktop preservados. Resumo visual não remove o controle nativo da acessibilidade.
- Recordes em todas as larguras: títulos completos; colocação e marca à esquerda, data à direita; confronto central e contexto secundário. Marca azul/negrito sem sigla, principal ligeiramente maior; fundos alternados nos registros expandidos. Expansão, ordenação, histórico da URL e links preservados.
- Jogos e últimos jogos da equipe adotam o mesmo ProfileMatchRow até639px, corrigindo a quebra observada em320px. Data/horário acima e contexto abaixo; agenda sem link preservada. Jogos de atletas mantêm data/pontos. Tabelas desktop dos jogos permanecem.
- Consultando estatísticas removido; aria-busy preservado nos jogadores e acrescentado às regiões coletivas/por participação, mantendo erros e nova tentativa.
- Correções anteriores mantidas: camisa junto ao nome, zero/00/ausência, seletor somente de métricas, largura por conteúdo, principal#075FCA, prorrogações azuis e rolagem interna.

A fonte2e332c2 altera somente duas declarações CSS sobre a016dd7, dando espaço ao texto Por jogo em320px. Provas dos artefatos inalterados foram reutilizadas; build público,2testes Chromium+2WebKit de seletores, conferência com dados reais e publicação foram repetidos.

## Verificação automatizada

| Prova                                                      | Resultado                                                                                                                   |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Políticas de CI                                            | 11PASS                                                                                                                      |
| Unitários                                                  | 867verificados:866PASS na suíte completa; arquivo que excedeu30s aprovado com2PASS na repetição isolada, sem mudar o limite |
| Transportes / banco local / Worker e acesso / PDF          | 19 /16 /35 /1PASS                                                                                                           |
| Lint, formato, tipos, builds, fronteira cliente e segredos | PASS                                                                                                                        |
| Revisão Chromium final: interface, perfis e axe            | 82PASS                                                                                                                      |
| Navegação e demais consumidores Chromium                   | 176PASS;2timeouts do fluxo extenso passaram novamente dentro de30s; rodada focal20PASS                                      |
| WebKit local ampliado                                      | 136PASS;2asserções de overscroll não suportadas no Windows, sem alteração dos testes; CI macOS obrigatória                  |
| Matriz final WebKit                                        | 38PASS                                                                                                                      |
| Catálogo e design completo                                 | PASS: catálogo em6larguras, axe e17cenários do piloto                                                                       |
| Publicação HTTP/assets                                     | PASS: health/raiz200, APIs privadas401/403,80assetsSHA256                                                                   |
| Páginas reais publicadas                                   | 108PASS:9páginas/seções ×6larguras ×2engines;0overflow                                                                      |

Matriz320/375/390/430/639/640/768/1366. Além das seis larguras pedidas, os dois lados do breakpoint foram conferidos. Nomes longos e com barra, camisas0/ausente, placares sem quebra, expansão/recolhimento, seleção múltipla, URL/reload, teclado/toque e ausência de overflow da página estão cobertos pelas suítes renderizadas.

Comandos: npm run gate; repetição focal npm test -- --maxWorkers=1 src/achievements/context-database.test.ts; continuação dos checks a partir de lint até secrets. O gate completo inicial interrompeu no timeout, portanto não é apresentado como uma execução integral aprovada. As etapas restantes passaram separadamente. Rodadas Playwright: public-interface-cleanup, player-approved, public-accessibility, public-mobile-tables, public-navigation/refinement, public-uiux, public-standings, team-profile-layout, team-statistics/columns e team-refinement; WebKit ampliado e matriz final.

O teste de toque do protótipo lia o tooltip imediatamente após tap: falhou com texto vazio. Passou a aguardar o texto esperado com expect, sem aumentar timeout nem alterar o produto. Asserções antigas de elementos removidos foram substituídas pelo comportamento aprovado, mantendo dados, acessibilidade e limites de densidade. Sem novos skips.

A CI obrigatória corresponde ao HEAD final da PR, não somente à fonte publicada. Resultado real, SHA e run ficam registrados no corpo da[PR89](https://github.com/renato-lucindo/next/pull/89) e nos[checks atuais](https://github.com/renato-lucindo/next/pull/89/checks). A CI anterior46002506889 aprovou6372909; não é prova desta revisão.

## Revisão visual e design

Comparadas capturas renderizadas de classificação/busca em1366px, seletores em320px, perfil da equipe em320px e recordes expandidos em390px nos dois engines, além das capturas finais vinculadas à fonte. Sem palavras cortadas, sobreposição ou rolagem da página nos cenários conferidos. As oito abas da equipe e seus controles/vazios têm cobertura automatizada; não se presume inspeção humana de cada combinação.

Referência: guia-completo-autonomo, seções05–09, PADROES.md e PUBLICO.md. Revisão Web Interface Guidelines: controles/nomes acessíveis, foco,44px, reflow, texto secundário, semântica de tabelas e persistência de estado. Findings corrigidos: largura da busca em640/768, situação ainda presente nas campanhas, aria-busy nas consultas coletivas e quebra nos jogos da equipe. Rótulos completos dos recordes dispensam tooltip; legendas finais e títulos existentes preservados. Catálogo confirma suas amostras; páginas reais possuem evidência própria.

## Publicação e limites

Fonte2e332c290475641ccec4b1d6b314a6c5060c6974 em admin/preview, conforme autorização vigente do responsável. Admin versão02ff160b-89d4-46cb-8e91-91832ff1e3f4, deploymentdb061d59-c6e8-4c43-8e22-3299b07672f4. Preview versãoade083ec-4eec-4bc7-8bcc-8501007a1569, deployment2e830641-1c8d-400b-8077-eda7ea17caef.
[HTTP/assets](../../../docs/design/evidencias/2026-11-30-publico-enxuto/publicacao-http.json) · [serviços](../../../docs/design/evidencias/2026-11-30-publico-enxuto/servicos.json) · [páginas reais](../../../docs/design/evidencias/2026-11-30-publico-enxuto/paginas-reais-publicadas.json).

admin-publicacao preservado: versão7c5830cf-6770-4cc6-84a2-7c47b1cdeb5f, deployment0550af8b-8e47-45ef-9d7d-5714a14e1ba9, namespace2f3752c7b23049e0a4dec04ba7b05e8f. Configurações e bindings comparados antes/depois, desconsiderando somente fonte e anotações esperadas; sessões preservadas. Sem banco remoto, migration, escrita de dados humanos, alteração de cálculos ou merge. Revisão autoral; sem parecer independente, leitor de tela humano ou aceite humano presumidos.

CI394b3a3/run46429143363: gate completo (867unitários), design e catálogo PASS, mas6falhas Chromium e1WebKit. Não é aprovação. Corrigidos retorno ao catálogo pela marca, cabeçalho dos jogos compactos e índice de J após remover Situação; súmula desktop volta de448 para380px, mantendo limite400; reserva de altura desconta cabeçalho/identificação e permite crescimento natural. Teste do rodapé verifica reserva limitada e fluxo, em vez de exigir altura constante de conteúdo extenso. Select nativo usa digitação T/P, preservando valor/foco sem menu do sistema, conforme [implementação WebKit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLSelectElement.cpp).51testes focais,174consumidores Chromium e80WebKit PASS, com8dispensas anteriores; gate UI repetido PASS. Fonte2e332c2 preserva lógica/dados; publicação e108combinações repetidas. Resultado final da nova CI fica no corpo/checks da PR.

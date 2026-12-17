# Tabelas mobile e padronização pública — PR #89

Base: 8418673. Branch: codex/perfis-equipes. Mesma unidade e worktree; nenhum merge autorizado.

## Plano e matriz antes da implementação

| Pedido / referência vigente                        | Componente / decisão                                                                                                                 | Prova prevista                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Atleta + camisa; PUBLICO e catálogo 09 tabelas     | ScoresheetStatisticsTable: variante team-profile, largura intrínseca limitada à região; camisa inline sem coluna; picker só métricas | Jogadores e Elencos, zero/ausente/00, nomes longos, Total/Por jogo, ordem, links e rolagem |
| Confrontos; PUBLICO e catálogo 09 tabelas          | ProfileMatch + linha compacta compartilhada até639px; nomes completos, equipes iguais, placar auto nowrap                            | Últimos jogos, Ver jogos e Carreira em320/375/390/430/639/640/768/1366                     |
| Recordes; catálogo 05 ações e09 tabelas            | Uma apresentação ativa; toggle no cabeçalho do grupo mobile; tabelas desktop preservadas                                             | Top5, teclado/toque, URL/voltar e cobertura ausente                                        |
| Prorrogação azul, instrução direta                 | periodColor compartilhado: vermelho só Q1/Q3; prorrogações sempre azul; sem mudar cálculos                                           | Unitários e consumidores de projeção/súmula                                                |
| Retorno sem sublinhado; catálogo 05 Botões e ações | Ação discreta compartilhada, link preservado, hover suave e foco                                                                     | Retorno à equipe normal/hover/foco e densidade da súmula                                   |
| Principal #075FCA; catálogo 02 cores               | Tokens públicos principal/hover/suave; eliminar cores de ação antigas, preservar semântica                                           | Cor computada nas páginas públicas e contraste                                             |

## Execução

1. Testes focais de regressão antes das correções.
2. Variante de atletas e apresentação compacta compartilhada; cores e retorno.
3. Regressões dos consumidores, inspeção visual real e evidências; gate completo e CI.
4. Publicar admin/preview já autorizados; admin-publicacao intacto; atualizar checkpoint e PR.

Não alterar contratos, schema, pontuação, rankings ou validação esportiva. Os quatro quartos preservam as cores existentes. Dados de teste são sintéticos. A nova apresentação de nomes completos restringe-se aos contextos solicitados do jogador.

## Registro

- Inicial: checkout limpo, HEAD8418673, PR89 aberta e correspondente à branch. Sem ferramenta de subagentes disponível; revisão final será autoral e explicitada.

- Decisão de execução: `jerseys.min(0)` acumulava a verificação anterior min1 no Zod e rejeitava camisa ausente. Recriar somente o array de camisas das linhas públicas a partir do mesmo tipo de elemento, mantendo o limite101, materializa a intenção existente de aceitar zero camisas sem mudar o formato da API. O teste browser reproduziu a rejeição antes da correção.
- Os testes mobile antigos de nomes abreviados e alinhamento das cinco colunas de recordes passam a verificar a apresentação compacta solicitada; as asserções desktop permanecem.

- Implementação concluída e revisão autoral separada: dados/ordem/cálculos e tabelas desktop preservados; nenhuma deficiência crítica ou importante encontrada. Sem subagente disponível.
- Provas focais:43 testes unitários;62 consumidores Chromium e teste mobile de links final aprovados. Matriz final após fallback de tokens:16Chromium +16WebKit (oito larguras). Matriz anterior de toque WebKit32PASS. Catálogo/design completo PASS com axe.
- Gate local: lint/formato/tipos gerados aprovados; retomado após corrigir variável document sombreada no teste. Suíte unitária completa e transportes aprovados; restantes em execução. CI e publicação ainda pendentes.
- Catálogo isolado: o azul antigo fixo não dependia de tokens. Os novos aliases precisam de fallback canônico #075FCA onde a amostra carrega CSS sem cabeçalho público; contraste revalidado, sem afrouxar axe.

- Fechamento local: gate completo aprovado (867/19/16/35/1); design/catálogo/axe aprovados. Fonte2d21f20 publicada emadmin/preview;76assets e108páginas/seções-larguras-engines reais conferidos; configurações eadmin-publicacao preservados. [Validação detalhada](../validacoes/VALIDACAO-TABELAS-MOBILE.md). CI obrigatória do HEAD vinculada naPR, sem merge.

- Revisão complementar da cascata encontrou overflow-wrap:anywhere na própria âncora, apesar de normal no contêiner. A asserção computada falhou antes; override restrito à variante no CSS e asserções normal/word-break aprovadas em16Chromium+16WebKit. Fonte2d21f20 inclui somente esse CSS e teste sobre1d6ce17; gate do código inalterado reutilizado, tipos/lint/formato/build/fronteira/segredos repetidos. Workers atualizados sem alterar vínculos; provas HTTP e páginas publicadas repetidas. CI das fontes superadas cancelada para validar apenas o HEAD final.

- CI450d458 reprovou7asserções Chromium, após gate/design/102WebKit PASS. Corrigidos rótulo acessível (prefixo visível+#camisa e nome completo preservado), separação valor/PTS e identificação da data. Testes de Camisa agora conferem inline; tempos verificam3OT azuis com recarga/limites/teclado.138Chromium (8dispensas anteriores),16WebKit e1teste da súmula PASS; tipos/lint/formato/build/fronteiras aprovados. Fonte2d21f20 publicada nos dois Workers com configurações preservadas; falhas registradas em regressao-ci.json. Revisão autoral complementar; nenhuma supressão de axe/timeout ou novo skip.

## Revisão pública aprovada em30/11/2026

Base6372909; mesmaPR89 e branch. As instruções diretas substituem os padrões antigos conflitantes, como padrão da área pública.

| Comportamento / guia                   | Componente / decisão                                                                                                                                                                                     | Aceite                                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Cabeçalho sem redundância; seções05/08 | PublicHeader: remover links Administração/Campeonatos, status e retornos plurais; preservar outros retornos. Transferir o destino contextual dos plurais para a aba correspondente, conservando filtros. | Mesmo destino pelos links Equipes/Jogadores da barra; sem espaços reservados; busca/teclado preservados          |
| Busca abaixo do cabeçalho; seção07     | PublicSearchForm reaproveitado em linha própria; largura alinhada ao bloco natural da classificação com ResizeObserver, padrão já usado em QueryTableLayout.                                             | Bordas da busca/classificação coincidem, inclusive resize; um único formulário                                   |
| Consulta sem texto redundante          | ResourceMessage deixa de mostrar Consultando estatísticas; regiões existentes conservam aria-busy e erros/retry.                                                                                         | Carregamento sem texto/espaço; erro continua recuperável                                                         |
| Três selects mobile; seção06           | Até639px, Selects nativos Equipe (múltipla, Todas/Nenhuma), Fase e Modo em uma grade de3colunas. Resumo visual do múltiplo sem esconder sua semântica/foco; desktop intacto.                             | Todas/nenhuma/subconjunto, filtros/modos/URL/reload e opções preservados;44px;0overflow                          |
| Recordes completos; seções05/09        | CareerRecords usa o mesmo grupo/registro de3linhas em todas as larguras. Nomes locais completos, rank+valor à esquerda, data à direita, confronto central, contexto secundário.                          | Valor azul/negrito sem sigla; expansão/ordem/links intactos; fundos alternados em2º–5º; nomes sem quebra interna |

Testes focais antes da implementação; matriz320/375/390/430/639/640/768/1366, Chromium/WebKit, axe e teclado/toque. Atualizar expectativas antigas que contradizem as remoções, sem retirar verificações de dados ou ampliar limites. Gate proporcional dos caminhos alterados, CI doHEAD, avaliação admin/preview autorizada e admin-publicacao preservado. Sem domínio, contratos, banco ou cálculos. Revisão final com Web Interface Guidelines; aceite humano e merge continuam pendentes.

Inspeção de320px em30/11 encontrou a mesma quebra no meio de palavras em Jogos/Últimos jogos da equipe. Aplicar o padrão compacto já aprovado a este consumidor de ProfileMatch/ScrollableTable até639px; conservar dados, agenda sem link, data/horário e tabela desktop. Aceite: nomes completos entre palavras, placar central sem quebra e nenhuma rolagem da página nas oito larguras.

A CI394b3a3 identificou também a linha isolada da marca somada à busca, deslocando atletas da súmula para448px (limite400). No desktop largo, reunir marca/contexto na mesma linha, mantendo busca abaixo e mobile empilhado. A reserva de altura do perfil deve descontar cabeçalho/identificação antes do painel; conteúdo natural maior que a janela cresce sem corte. Atualizar a asserção de rodapé para distinguir conteúdo que cabe do conteúdo extenso, preservando scroll e limite da reserva. Decisão dentro da orientação aprovada de evitar espaço vazio, sem alterar dados ou aumentar limites.

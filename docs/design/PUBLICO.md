# UI/UX público — decisões do MVP

Decisão de06/11/2026: aplicar escala/cabeçalhos dos padrões comuns. Na disputa, somente o nome publicado da inscrição, pela publicação mais recente antes dos recortes, com desempate estável. Preservar aliases/histórico; não concatenar nome global/inscrição/sigla. Exceção de apresentação aprovada em08/11/2026: o tooltip compacto dos últimos jogos usa a sigla cadastrada quando houver, conforme a seção Classificação; isso não altera a identificação nas tabelas. Fora da disputa, manter o nome principal. PP% e5F compartilham Participação nos Pontos e Exclusões por cinco faltas em todos os controles/explicações. O título visível Equipes é substituído pela identificação semântica sem repetição da aba.

Decisões da conversa de 29/10/2026, atualizadas com os contratos aprovados pelo responsável em 02/11/2026: ordem fixa de navegação e publicação explícita do regulamento completo, inclusive participantes e agenda sem resultados. Orientam a implementação; aceite dessas regras não constitui prova de que o fluxo esteja implementado, implantado ou validado pelo responsável. Consulte [MATRIZ-ESCOPO.md](../MATRIZ-ESCOPO.md) e [PROGRESSO.md](../PROGRESSO.md) para o estado real.

Decisão de07/11/2026: no novo percurso de [campeonato flexível](../decisoes/022-campeonato-flexivel.md), a classificação acompanha configuração aplicada e resultados finalizados, sem publicação adicional. Pendências de associação são explícitas e os jogos continuam disponíveis. Rascunhos e justificativas privadas continuam invisíveis. O contrato anterior permanece nos serviços ainda sem a feature.

## Encontrar e abrir uma disputa

1. A página inicial lista as **competições**, com busca no topo. A busca global cobre competições, disputas, equipes e jogadores; **não** busca jogos no MVP.
2. O catálogo **Campeonatos** agrupa por **Ano → Campeonato → Naipe**. Anos aparecem do mais recente ao mais antigo e categorias/divisões ficam visíveis como links diretos. Inclui disputas confirmadas sem jogos. Divisão ausente não cria rótulo adicional.
3. No desktop, os grupos **Masculino** e **Feminino** ficam lado a lado quando existirem ambos. Com apenas um naipe, não criar coluna vazia. No celular, os grupos ficam um abaixo do outro.
4. O painel junto ao nome do campeonato mostra as disputas da edição atual sem níveis recolhidos.
5. Abrir uma disputa pelo catálogo leva à **Classificação**. Trocar pelo painel mantém a aba atual. O menu contextual contém **Classificação, Jogos, Equipes, Jogadores**, com indicação da disputa e retorno previsível à seleção.

```text
[ Buscar competições, equipes ou jogadores... ]

2026
  Copa ES
    MASCULINO           FEMININO
    Sub-14              Sub-14
    Sub-16              Sub-17
    Adulto · Série Ouro Sub-19
    Adulto · Série Prata
    Adulto · Série Bronze
```

Exemplo ilustrativo; respeitar dados reais de cada edição.

## Identificação dos atletas no público

Nas tabelas e demais páginas públicas, a identificação visível prioriza o apelido cadastrado (após remover espaços nas extremidades); sem apelido, exibe o nome completo. O nome completo deve permanecer disponível ao foco de teclado/leitor de tela e para consulta no perfil. A busca global é exceção: apresenta sempre o nome completo como principal e o apelido como complemento, sem restringir a pesquisa. Dados cadastrais e fatos publicados não são substituídos pelo apelido; este é apenas uma regra de apresentação.

## Páginas da disputa

| Página        | Regra de experiência                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classificação | Uma tabela por vez, seletor de grupo quando houver vários e navegação por fase. Se indisponível/não publicada, explicar e manter as demais páginas acessíveis. |
| Jogos         | Lista única centralizada em todas as larguras, com busca e ordenação decrescente por data; placar abre o jogo publicado e nomes abrem os perfis disponíveis.   |
| Equipes       | Listagem/tabela de desempenho e entrada no perfil da equipe.                                                                                                   |
| Jogadores     | Tabela pesquisável de estatísticas individuais e acesso ao perfil do atleta.                                                                                   |

## Jogos — aceite visual de 10/11/2026

- Usar o mesmo formato no celular e no desktop expandido: número oficial e data/horário no topo; equipes e placar centralizados; fase/série abaixo; local ao final. Nomes completos quebram linha. O cabeçalho colorido com texto escuro marca o início de cada jogo e separa os itens da lista.
- Agenda e resultados ficam juntos, com rolagem da página. Datas e horários são decrescentes; datas desconhecidas ficam ao final, horários desconhecidos depois dos conhecidos e empates preservam a ordem de entrada.
- Buscar equipe ou local sem distinguir acentos ou maiúsculas; atualizar contagem e oferecer recuperação no vazio. Zero confirmado não equivale a placar ausente, exibido como “—”. Campos desconhecidos usam “a definir”.
- Fase e posição da série vêm dos dados explícitos. Jogo único mostra somente a fase; série mostra, por exemplo, “Semifinal · Jogo 2”. Número oficial é independente do slot.
- W.O. aparece em texto normal junto da fase: “Quartas de final - W.O.”. Só uma decisão confirmada de W.O. autoriza essa identificação; placares 20 × 0 e decisões administrativas genéricas não a implicam. As etiquetas de revisão, aguardando resultado, decisão administrativa e desconsiderado não aparecem na lista pública.
- Na implementação real, o placar abre o detalhe publicado do jogo; os nomes abrem o perfil da equipe com a inscrição correta. Usar o catálogo público para confirmar os destinos, inclusive perfis disponíveis em partidas futuras. Sem publicação, não inventar uma página. O retorno conserva a disputa e a busca da lista. Esta decisão posterior substitui a ausência de links do protótipo.
- Nomes e placares clicáveis ficam sem sublinhado, inclusive no hover. Refinamento aceito posteriormente: placar confirmado em azul #1557A4, equipes em tom escuro; número/data/horário/fase/local e placar ausente em cinza neutro. Preservar os destinos reais, o foco visível por teclado e o retorno visual de interação. O destaque usa também peso/tamanho, sem depender somente da cor.
- Implementação e validação desta unidade estão em [VALIDACAO-JOGOS-PUBLICOS.md](../../historico/documentacao/validacoes/VALIDACAO-JOGOS-PUBLICOS.md). Aceite visual e abertura de PR não autorizam merge, deploy ou publicação de dados.

## Estatísticas e publicação

Apresentação vigente em 26/11/2026: a classificação usa **Pos., Equipe, PTS, J, V, D, Aprov., PP, PC, SLD, AVG, Últimos jogos**, nessa ordem. Aprov. é V/J × 100 e permanece indefinido antes do primeiro jogo; não é pontuação do campeonato nem critério novo de desempate. O perfil recebe a inscrição explícita. Preservar grupos, fases, decisões e empates do domínio.

Equipes reutiliza métricas, siglas, precisão, controles e tabelas de Jogadores quando a fonte coletiva for suficiente. LL% é adicional na súmula e usa soma de `freeMade`/soma de `freeTaken`; o boxscore conserva uma única coluna de LL%. Tentativas zero e cobertura incompleta são ausência, não 0%. Uma linha por inscrição, com ordenação, busca, fases publicadas, totais/médias, escolha de colunas e estado na URL. Não completar coletivos a partir de somas parciais de atletas, nem somar MIN, +/− ou participação individual em pontos como medida coletiva. Cobertura e fonte permanecem nos contratos técnicos; a apresentação de ausência segue os padrões comuns, sem parágrafos preventivos na interface.

Refinamento de 03/11 para disputas de súmula: **Pos, Equipe, J, PTS, 2P, 3P, FC, FR, LLT, LLC, LL%, T, U, GD**, nessa ordem essencial. Por jogo divide PTS/2P/3P/FC/FR/LLT/LLC/T/U/GD por J; J e o percentual ponderado permanecem. Pos é ranking estatístico da métrica ordenada, com empates compartilhados; não é classificação oficial, e nome/ausência não recebem posição estatística. Colunas manuais persistem na sessão; seleção explícita na URL prevalece. T cobre atletas e comissão/banco, excluindo a penalidade B2; GD requer total completo conferido na publicação. Pela decisão de05/11/2026, FR coletiva de súmula é FC adversária por partida; FR própria do boxscore e métricas individuais são preservadas. Publicações históricas sem cobertura conservam —. Contrato e limites em [ADR 018](../decisoes/018-equipes-de-resultados-confirmados.md#estat%C3%ADsticas-coletivas-de-s%C3%BAmula--pedido-de-03112026).

- **Jogo de súmula:** indicadores existentes no Next; **jogo de boxscore:** indicadores elegíveis do `renato-lucindo/base-do-basquete` anterior, adaptados à arquitetura Next. Nunca juntar métricas incompatíveis nem exibir zero para dado ausente.
- Preservar cobertura, unidade e fonte nos cálculos e contratos técnicos. Na interface, os rótulos e estados concretos seguem os padrões de apresentação; esta regra não autoriza explicações permanentes de funcionamento, cobertura ou participação. Atletas podem ter vínculos com equipes diferentes; nomes sozinhos não identificam pessoa ou participação.
- Reaproveitar a navegação pública bem resolvida do projeto anterior de modo seletivo, sem importar regras de publicação, contratos ou dependências antigas.
- Para apresentar súmula e estatísticas, seguir o [design system](DESIGN-SYSTEM.md) e os padrões vigentes desta página; protótipos e capturas antigos não definem a apresentação.
- A publicação respeita confirmação explícita e fontes públicas do Next. **Não** expor automaticamente inscrições, classificação ou agenda futura por mera existência de rascunho ou regulamento. A política aprovada está na [decisão 013](../decisoes/013-classificacao-publica-confirmada.md): confirmar uma versão completa do regulamento pode publicar seus participantes e jogos futuros sem resultado, após prévia nominal do conjunto. Mudança nas fontes exige nova prévia; alterações privadas posteriores exigem nova confirmação.
- Após confirmar, a disputa deve ser descoberta no catálogo mesmo sem resultados. A agenda indica **a definir** nos campos desconhecidos e mantém placar/vencedor ausentes. A classificação por grupo apresenta inscritos com **J=0**, totais calculáveis zerados e posição indefinida; preservar empates, dados ausentes e percentuais indefinidos. Fases/séries seguem a representação própria do domínio.
- Resultados publicados dos jogos incluídos atualizam a classificação na leitura seguinte, inclusive correções, sem divulgar alterações privadas de regulamento/agenda/efeitos. Publicar participantes não publica automaticamente elencos, perfis ou documentos; estatísticas individuais mantêm suas fontes públicas próprias. Colocações finais e premiações exigem confirmação separada.

## Reforma de UI/UX — decisão de 03/11/2026

O responsável definiu público primeiro no celular, tema claro e azul, tabela de jogadores/r6 e projeto antigo como referências. Busca global sempre visível com autocomplete e normalização de caixa/acentos, tabelas mobile com essenciais e seletor de colunas, e perfis com resumo curto e abas foram aprovados como direção. Equipe aparece uma vez na busca e oferece suas participações públicas. Não criar seções gerais independentes de toda a base.

Retirar da apresentação pública versões, datas técnicas, “Fonte do nome” e instruções internas; preservar rastreabilidade administrativa e avisos indispensáveis para interpretar cobertura/ausência. Isso substitui recomendações anteriores de exibir proveniência técnica nas linhas. Não muda elegibilidade, cálculos ou publicação.

Em 11/11/2026, o responsável aceitou a revisão HTML v9 e autorizou sua implementação na mesma PR #79, com refinamento do Histórico de equipes. A validação/Worker da revisão 4 permanecem históricos e não validam o novo código. Plano e critérios em [PLAN-PERFIL-V9.md](../../historico/documentacao/planos/PLAN-PERFIL-V9.md); execução observada em PROGRESSO.md. Evolução está **fora do escopo**.

A composição aprovada usa quatro abas: **Visão geral, Estatísticas, Carreira e Ver jogos**. Identificação: apelido, nome completo, equipe/camisa, campeonato/categoria e metadados públicos. A navegação tem fundo branco e contorno, com fundo azul suave na aba selecionada. A ficha fica a meio rem das abas. As abas, o conteúdo e a legenda formam uma superfície branca contínua com contorno arredondado e uma divisória entre as abas e o conteúdo. Visão geral contém Resumo na primeira célula, linhas de ano/Carreira brancas, até cinco jogos recentes e síntese das quatro marcas. Últimos jogos ocupa a coluna do confronto na tabela da Visão geral, com o cabeçalho alinhado ao do Resumo no desktop. Recordes completos ficam em Carreira. No desktop, identificação/conquistas e resumo/últimos jogos compartilham duas colunas iguais e uma divisória fina central; conquistas ocupam a direita da identificação. No celular, conquistas ficam em Carreira, com Coletivas/Individuais lado a lado inclusive em 320 px. Primeiro lugar usa troféu e os seguintes medalha, somente quando publicados; expansão pelo nome do campeonato. Ícones preservam os formatos da referência FIBA ([licença Remix Icon](https://raw.githubusercontent.com/Remix-Design/RemixIcon/master/License)).

Confrontos dos jogos e recordes são links únicos para a partida, com mandante, placar neutro e visitante; nomes completos a partir de 1050 CSS px e siglas cadastradas no mobile. Na ausência de sigla, usar nome publicado, sem gerar código. Data DD/MM/YYYY e contexto campeonato/categoria sem ano repetido; PTS ocupa coluna própria nos jogos. Toda a linha dos jogos, incluindo data/contexto/PTS, abre a partida. Nos recordes, marca azul e área do confronto abrem a mesma partida; Ver top 5/Recolher é independente, expande somente 2º–5º, sem repetir a principal e com fundo sutil. Equipes fora de confrontos continuam abrindo a equipe, sem sublinhado.

Ver jogos integra o perfil, ordena datas decrescentes com ausentes ao final e pagina 12 atuações por vez. Lista, contagem, paginação e opções dos filtros consideram somente `fact.played` confirmado; zero ponto não exclui uma atuação. Ano, Campeonato, Equipe e Buscar adversário ficam em Filtrar e ajustar, inicialmente fechado. Estatísticas preserva seus próprios filtros, métricas e cálculos, com Total/Por jogo em botões no padrão público de Jogadores. Ambos os painéis têm rascunho: Cancelar/Fechar/Escape não aplicam alterações; Limpar prepara campos; Aplicar confirma e reinicia a paginação correspondente. Aba, filtros, página e expansões dos recordes permanecem no retorno/URL. A trajetória fica permanentemente visível, sem estado de recolhimento. Resumo, conquistas, recordes e últimos jogos não mudam com filtros estatísticos.

Estatísticas usa Ano | Idade | Campeonato | J | métricas, também no celular com rolagem interna. Conforme refinamento solicitado em 12/11/2026, categoria aparece junto ao campeonato, separada por ponto médio; omitir Adulto e manter equipe completa abaixo, sem ano repetido. FC integra o padrão, preservando seleções explícitas, inclusive vazias. Não repetir os títulos internos Por campeonato/Jogos sob as abas. Em Estatísticas, Total/Por jogo fica na mesma linha de Filtrar e ajustar. Em Ver jogos, a contagem fica na mesma linha do filtro. Idade = ano da temporada menos publicBirthYear já publicado; sem esse dado, remover integralmente cabeçalho, células e largura da coluna. No cabeçalho, mostrar idade atual em Brasília, altura e posição quando publicados. O servidor calcula a idade em anos completos a partir da data privada confirmada ou, se houver apenas o ano, pela diferença de anos. O perfil não mostra biografia nem data completa. Trajetória agrupa somente passagens por equipe, mais recente primeiro, sem campeonatos. A linha conecta os centros dos pontos e é coberta pelos próprios pontos; não ultrapassa primeiro/último e inexiste com um único item. Anos e nomes completos ficam separados, com links reais para as equipes.

O refinamento de 12/11/2026 usa fundo cinza-azulado, superfícies principais brancas e azul suave em contexto/cabeçalhos/seleção, com os tokens públicos compartilhados. Legendas de perfil/Jogadores/Equipes usam uma mesma escala. Recordes sem marca positiva recebem estado vazio, preservando ordenação, cálculo e acesso aos jogos. Busca mantém apelido sem o prefixo Apelido:. No desktop (640px ou mais), considerar a altura natural da Visão geral desde a entrada por qualquer aba e reservar o espaço do maior conteúdo visitado, limitado à área de leitura da janela; conteúdo extenso cresce normalmente. Não deslocar a rolagem ao trocar de aba. No celular, altura natural, sem reserva para igualar abas. [Plano e provas](../../historico/documentacao/planos/PLAN-REFINAMENTO-PUBLICO.md).

**Legenda e tooltips no perfil:** aplicar os [padrões comuns](PADROES.md#textos-de-apresentação), com uma única Legenda ao final do conteúdo ativo e os mesmos nomes curtos de Jogadores/Equipes. `J` significa somente `Jogos`. Remover notas permanentes sobre participação, cobertura, fases, zero/ausência e alcance dos filtros. A regra vale também para tooltips, seletores e detalhes recolhidos; esconder o parágrafo em uma expansão não o torna adequado. Cálculos e elegibilidade permanecem inalterados. Causas e conferência da correção documental em [revisão textual do perfil](REVISAO-TEXTUAL-PERFIL.md).

**Reforma visual do perfil (27/12/2026):** prevalece sobre os trechos anteriores desta seção onde houver diferença. O topo mostra o número da camisa em bloco azul, a identificação e, em todas as abas, os números da temporada mais recente (J, PTS, 2P, 3P, LL; título “2026 · Por jogo”). Sem jogo disputado, a faixa não aparece. A tabela Resumo só existe com mais de uma temporada. Últimos jogos tem título próprio em qualquer largura. Jogos recentes e Ver jogos trazem **V**/**D** da equipe do atleta quando há placar da mesma publicação; a partir de 640px, Ver jogos inclui 2P, 3P, LL e FC. Recordes da Visão geral listam marca, data e adversário; em Carreira, a partir de 640px, cada recorde ocupa uma linha. No celular, Estatísticas não tem as colunas Ano e Idade: o ano acompanha a equipe, o campeonato fica numa linha, com reticências no nome e a categoria/série preservada, e as métricas padrão cabem sem rolagem em 390px. Conquistas só aparecem quando publicadas. A Legenda inclui sempre as siglas do topo.

**Box score nas páginas públicas (27 e 28/12/2026):** vale para jogos cuja fonte individual é o PDF; jogo de súmula não muda. Desde 30/12/2026, para a tela não ficar poluída, as colunas são divididas em três grupos, no lugar do filtro de períodos (o PDF não traz períodos por atleta): **Principais** (MIN, PTS, REB, AST, BR, TO, EF), **Arremessos** (AP, 2P, 2P%, 3P, 3P%, LL, LL%) e **Outros** (RO, RD, ER, FC, FR, +/-). Cada grupo cabe na tela sem deslizar a partir de 360px; sem linhas verticais, e o negrito de melhor da equipe fica só em PTS, REB e AST. As equipes ficam lado a lado a partir de 1200px, e a Legenda traz só o grupo aberto. 2P, 3P e LL mostram convertidas/tentadas; aproveitamento sem tentativa é —, e o do rodapé vem das somas, não da média dos atletas. Coluna sem nenhum dado não aparece, e o rodapé é **Total dos atletas**, porque rebotes e erros coletivos não estão nas linhas individuais. Cestas lançadas pela súmula não recebem tentativas nem aproveitamento do PDF. No celular, a tabela segue Jogadores: fonte de 11px, uma linha por atleta com reticências e linhas de 29px. Em Jogadores, **Essenciais do boxscore** usa J, MIN, PTS, PPJ, REB, AST, BR, TO, ER, FC, AP, 3P%, LL%, EF e +/-; disputa só com súmula continua com as colunas da súmula. No perfil do atleta, o topo mostra J, PTS, REB, AST e EF quando toda a temporada tem box score (senão J, PTS, 2P, 3P e LL); Estatísticas usa os mesmos três grupos, e outra combinação de colunas fica em Filtrar e ajustar; Ver jogos mostra PTS, REB, AST, BR, TO e EF; Visão geral traz quatro recordes, e Carreira, todos. Recorte que mistura súmula e box score mostra — nas métricas sem cobertura completa.

Perfil de equipe mantém Estatísticas, Elenco e Jogos quando disponíveis. O jogo do piloto deve reproduzir a composição da súmula atual, sem o placar adicional reprovado. Contrato e limites em [design system vigente](DESIGN-SYSTEM.md); integração do perfil real e preservação da súmula autorizadas pelo responsável em 04/11, na PR #51, já integrada. Após aceitar o piloto, o responsável autorizou executar em sequência o público real, busca no servidor, administração e preparação da liberação. A execução vigente fica em PROGRESSO.md; deploy e banco real exigem autorização própria.

## Integração das páginas públicas

### Partida — aceite de 10/11/2026

O protótipo desta conversa foi aceito para implementação com as decisões abaixo, que substituem orientações anteriores da súmula quando conflitantes:

- Parciais mostram somente pontos; retirar faltas coletivas dessas células.
- Elencos preservam titulares pelo nome em negrito e asterisco; quem não entrou conserva texto/fundo normais, inclusive em PTS, com — nas estatísticas. Completar cada corpo até12linhas com preenchimentos cinza vazios, sem identidade, ações ou participação nos cálculos. Colunas, linhas correspondentes e rodapés equivalentes; nomes extensos continuam legíveis.
- Refinamento posterior: as linhas de jogadores usam a mesma altura compacta de Estatísticas, na escala compartilhada. Remover o espaço vertical fixo excessivo no desktop/celular; nomes longos podem ampliar a linha necessária, sem corte ou sobreposição. Preservar foco e interação dos detalhes de faltas.
- Destacar máximos positivos de PTS/2P/3P/LL por equipe e recorte, com todos os empates. Não aplicar peso à linha inteira, zeros, ausências ou totais.
- Jogo todo/quartos/prorrogações sincronizam dados, totais, máximos e faltas; o placar final permanece visível. A consulta optativa lê somente a versão imutável publicada. PDF/legado sem cobertura não recebe períodos individuais inventados.
- O responsável confirmou manter — quando a participação no quarto não é conhecida. Titular comprova o primeiro quarto; evento individual comprova presença no período. Ausência de evento nunca comprova que o atleta não entrou. Exclusões/desqualificações respeitam a cronologia.
- Retirar 5F/GD do nome. Cinco faltas usam número vermelho/negrito em F; desqualificação usa GD junto do número, inclusive5GD, com identificação por foco, mouse e toque e detalhes na célula.
- Legenda usa definições curtas compartilhadas, com **2P e3P separados**. Não incluir Negrito/Maior valor da equipe no recorte, Parciais/Pontos acima… ou0/Zero confirmado. Cabeçalhos explicam somente o significado da sigla.

Regra global de camisas em [PADROES.md](PADROES.md):00 ao final dos números.

Cabeçalho compartilhado com busca sempre visível, tabelas dimensionadas pelo conteúdo e largura excedente após as colunas. Textos e seus cabeçalhos à esquerda; métricas à direita. Na classificação, o cabeçalho **Últimos jogos** é centralizado, conforme decisão de08/11/2026. No celular, equipe pode acompanhar a identificação do atleta para manter J/PTS acessíveis. A seleção explícita de colunas prevalece sobre a adaptação automática.

Jogos confirmados e agenda publicada usam a mesma tabela compacta por data, pesquisa de equipe/local e páginas de20. Apenas resultado publicado oferece súmula; campos desconhecidos mantêm “a definir” e placar ausente permanece —. Parciais e elencos da súmula vigente não foram redesenhados.

Versões e datas técnicas saem das linhas públicas; cobertura, siglas e distinções de ausência continuam disponíveis. Controles secundários de equipes ficam em “Mais opções”; o retorno conserva a abertura, filtros, página e rolagem. A busca neste primeiro recorte ainda usa a API existente; autocomplete e cobertura global normalizada no servidor pertencem à unidade seguinte.

## Refinamento de Jogadores — decisão de05/11/2026

Esta decisão substitui recomendações anteriores de exibir explicações extensas e painel de cobertura nessa página. Mínimo de jogos é opcional e o campo fica em branco quando o filtro estiver inativo. A página de Jogadores usa fundo branco em toda a área. A tabela usa 50 linhas por página (solicitado em 22/12/2026; antes eram 100), com paginação imediatamente depois da tabela e antes da legenda. Métricas têm padding horizontal de7,5px por lado (6px no celular) e Pos. de7,5px (4px no celular); identificações mantêm14px no desktop e10px no celular, mantendo colunas pelo conteúdo, altura compacta, nomes longos e rolagem interna.

**Fonte das tabelas (21/12/2026):** foi solicitada fonte menor em todas as tabelas públicas de estatística (atletas, equipes, jogadores da equipe e perfil do atleta), para caber mais colunas. Desktop: células, cabeçalhos e a segunda linha (camisa/equipe) com16px (subiu de12px para14px e depois para16px, solicitado em 22/12/2026). Celular: tudo com11px, o mesmo tamanho do Basketball Reference (ajuste solicitado em 21/12/2026). O texto fora das tabelas mantém a escala compartilhada, e não existe ampliação de texto a partir de640px. Identificação do atleta com18,5rem no desktop e9rem no celular, com reticências (ampliada em 22/12/2026). A camisa vem depois do nome da equipe (`LUSB #7`), na coluna Equipe ou, no celular, na segunda linha. Links das células conservam alvo mínimo de24px (WCAG 2.2). Em390px, Atleta, J/T, PTS, PPJ e PP% cabem sem rolagem horizontal.

Em F/T/U/5F/GD, o negrito identifica o maior valor positivo da consulta filtrada inteira, incluindo empates; zeros e ausências não recebem destaque. Não representa desempenho melhor: a comparação continua considerando menos faltas como melhor valor.

A camisa apresentada é a mais frequente por atleta/inscrição no recorte consultado, contando todas as súmulas publicadas em que foi relacionado, mesmo sem jogar. Apenas empates na frequência máxima exibem mais de uma;0 e00 permanecem distintos. Histórico de perfil/súmula e demais páginas não muda.

A legenda contém somente definições das siglas ou abreviações das colunas visíveis, conforme os padrões comuns. No cabeçalho/tooltip e na legenda de Jogadores, PP% usa **Participação nos Pontos** e5F usa **Exclusões por cinco faltas**, conforme ajuste do responsável em05/11/2026. São nomes curtos de apresentação; substituem a explicação extensa anterior de PP%. Os cálculos e definições compartilhadas com Equipes permanecem iguais. O painel “Cobertura dos dados” é removido; cobertura interna e distinção zero/ausência permanecem.

Nas disputas exclusivamente de súmula, Jogadores oferece13opções de coluna: Equipe e as12métricas de súmula. Essa capacidade da fonte limita também a seleção recebida da URL/sessão e as colunas renderizadas; o padrão mobile de todas as métricas não acrescenta estatísticas de boxscore. Seleções válidas, inclusive nenhuma coluna, permanecem. Disputas com boxscore conservam as opções completas.

Disputas exclusivamente de súmula não exibem “Mais filtros e opções”. Busca, equipes por checkboxes, mínimo de jogos, colunas, Total/Por jogo e paginação funcionam independentemente desse formulário. A presença de boxscore é calculada na fonte pública inteira da disputa antes dos filtros/paginação. Clientes antigos conservam20ou30linhas e o formato anterior; a página atual solicita `pageSize=100` e recebe `hasBoxscore`. Sem migrations ou alterações nos cálculos. [Provas e limites](../../historico/documentacao/validacoes/VALIDACAO-JOGADORES-REFINAMENTO.md).

Correção de bordas de05/11/2026: manter a rolagem interna nos dois eixos, altura limitada e identificação/cabeçalho fixos, incluindo “Pos.” na fixação vertical. Ao atingir uma das quatro bordas, bloquear o efeito elástico somente na tabela de Jogadores e sua barra superior, sem alterar gestos/zoom nem a página externa. A sincronização usa deslocamentos válidos de cada contêiner e não reescreve posições equivalentes; a barra superior deve alcançar a mesma última coluna quando houver scrollbar vertical. [Validação e limites por navegador](../../historico/documentacao/validacoes/VALIDACAO-BORDAS-MOBILE.md). **Revogado em 22/12/2026 quanto à vertical:** foi solicitado que a rolagem interna seja só horizontal e que a tabela siga a rolagem da página. Não há mais altura máxima (70vh); o elástico segue bloqueado só na horizontal. O cabeçalho das colunas continua visível: uma cópia fica presa abaixo da barra de navegação enquanto a tabela passa (`src/ui-system/pinned-table-head.ts`), acompanha a rolagem lateral e ordena como o original. Vale para todas as tabelas que usam `ScrollableTable`, no celular e no computador.

Desktop de súmula — decisão de05/11/2026: na página de Jogadores, quando `hasBoxscore === false` e a largura supera1050px, centralizar o conjunto controles da tabela/tabela/paginação/legenda, com largura definida pelas colunas visíveis e limitada ao espaço disponível. A barra vertical fica junto à última coluna; não distribuir sobra entre colunas. Filtros principais e cabeçalho mantêm sua composição. Controles quebram linha sem ditar a largura da tabela. Em1050px ou menos e em disputas com boxscore, manter o layout anterior. Preservar padding14/10px, altura limitada, ambas as rolagens, cabeçalhos/atleta fixos e contenção das bordas. Esta regra substitui a sobra interna à direita nesse recorte, sem alterar outras tabelas. [Validação e limites](../../historico/documentacao/validacoes/VALIDACAO-DESKTOP-SUMULA.md).

## Refinamento de Equipes — decisão de05/11/2026

Substitui as composições anteriores desta listagem. Título **Equipes**, abertura em Por jogo/Todos/PTS decrescente; escolhas explícitas e retorno do perfil prevalecem. Uma linha por inscrição, somente nome público publicado, link discreto de peso normal com foco visível. Busca normalizada e seleção por checkboxes com contador/Todas/Nenhuma se combinam com modo/escopo. As opções e presença de boxscore vêm da fonte pública completa, antes dos filtros. Nenhuma seleção mostra tabela vazia.

Em súmula, ordem fixa **Pos., Equipe, J, PTS, PB, PB%, 2P, 3P, FC, FR, LLT, LLC, LL%, T, U, GD**, sem Dados/Mais opções/Colunas. Boxscore mantém controles e permite PB/PB% uma única vez. A legenda permanece visível e contém apenas definições das siglas mostradas; removem-se explicações e painéis técnicos extensos. Cobertura interna e zero versus ausência permanecem.

Contrato optativo pageSize=all fornece todas as inscrições filtradas (limite1000 explícito), sem paginação da listagem. O legado20 e o perfil mantêm seus cálculos/contratos/paginação. No contrato novo, todas as contagens por jogo dividem por J, inclusive PTS/PB/FC/FR/T/U/GD; percentuais são ponderados por totais. Ordenação/empates/máximos usam precisão completa, apresentação arredondada. Máximos positivos recebem negrito incluindo empates, sem reclassificar maior quantidade de faltas como melhor desempenho.

PB — Pontos do banco; PB% — Participação dos pontos do banco. Titulares/reservas são da partida publicada, nunca do elenco atual ou inferidos. PB total soma pontos dos reservas durante a partida inteira; PB por jogo divide por J; PB% divide PB pelos pontos da equipe nas mesmas partidas. Cobertura parcial conserva —; zero confirmado é0, percentual com denominador zero é—. Fonte coletiva PDF válida tem precedência sem duplicar atletas/partidas.

A listagem de súmula herda o bloco intrínseco centralizado acima1050px, sem sobra após GD, padding14/10px, max-height70vh, rolagem interna nos dois eixos, sticky vertical inclusive Pos. e identificação horizontal. Preservar gestos nativos/zoom/página externa e barras sincronizadas; nenhuma alteração global em Jogadores ou boxscore. Seleções excepcionalmente grandes usam referência local no navegador, com aviso discreto e nenhum corte de IDs. [Provas e limites](../../historico/documentacao/validacoes/VALIDACAO-EQUIPES-REFINAMENTO.md).

## Eliminatória — protótipo aceito em 08/11/2026

Na Classificação, as opções **Fase Regular** e **Eliminatórias** usam o padrão segmentado de Total/Por jogo. Eliminatórias fica disponível a partir do primeiro confronto com as duas inscrições resolvidas, sem exigir jogo ou resultado. Fase Regular só aparece no seletor quando Eliminatórias também está disponível. A tabela e os grupos continuam acessíveis sem esse seletor, com opções agrupadas por fase quando necessário. Campeonatos apenas eliminatórios abrem o quadro disponível; links antigos por fase conservam o destino correspondente.

Eliminatória mostra todas as etapas num bracket com conexões reais de vencedor/perdedor. Cada confronto tem duas linhas de equipes e colunas **Jogo1…N** (com espaço entre palavra e número na tela), com cabeçalhos dentro da borda do cartão. Fonte dos placares compacta, sem ampliar a altura do cartão para acomodar o cabeçalho; separar claramente confrontos e etapas. MD3 sempre mostra três posições, inclusive terceiro jogo dispensado como `—`; aplicar o equivalente a jogo único, ida-volta, MD5 e MD7. Ida-volta acrescenta Total somente da projeção oficial. Vitória em cada jogo em negrito; nome da classificada recebe destaque discreto apenas com decisão confirmada. Não repetir uma lista de jogos abaixo nem exigir clique para consultar placares.

Usar inscrição publicada, `A definir` para participante desconhecido e `—` para placar ausente, preservando zero. Corrigir a orientação dos placares pela inscrição, inclusive mandos alternados. Não atribuir resultado antigo a adversários recalculados em conflito. Preservar avisos concretos de revisão/empate; nenhum aviso permanente sobre funcionamento normal. Sem tooltips nos cabeçalhos completos. Mesmo quadro no celular, rolagem horizontal interna e controles por teclado/toque; nomes longos não se sobrepõem. Execução e autorização de preview na mesma PR75 estão no plano e checkpoint.

## Classificação — decisão de 06/11/2026

Apresentação atualizada por decisão de08/11/2026. A documentação foi consolidada antes das mudanças de tela. Execução, verificações e preview ficam no [plano da unidade](../../historico/documentacao/planos/PLAN-CAMPEONATO-FLEXIVEL.md#refinamento-de-apresentação--08112026) e no checkpoint; padrão aprovado não constitui evidência de deploy ou aceite humano.

Uma tabela por vez, na ordem **Pos., Equipe, PTS, J, V, D, Aprov., PP, PC, SLD, AVG, Últimos jogos**. O cabeçalho **Últimos jogos** é centralizado; o limite continua sendo cinco resultados. Reutilizar a apresentação de Equipes: tipografia, cores, espaçamento, largura pelo conteúdo, rolagem interna e cabeçalho/equipe fixos. Manter a escala compartilhada baseada na fonte padrão do navegador. A aba identifica Classificação; título e contexto permanecem semanticamente acessíveis. Sem busca, ordenação manual, colunas configuráveis, paginação ou totais/médias. Cálculos, posições e desempates continuam vindo da projeção oficial.

Não inserir o bloco fixo “Classificação provisória” nem o parágrafo genérico “Resultados publicados atualizam esta consulta. Empates e pendências não confirmam colocações finais.”. Erros, ausência de resultados e pendências concretas continuam sendo comunicados quando aplicáveis. Cabeçalhos e legenda seguem os [padrões comuns](PADROES.md#textos-de-apresentação): **Equipe** e **Últimos jogos** não têm tooltip/botão de ajuda; abreviações recebem somente seu significado curto; legenda reutiliza a apresentação de Jogadores e Equipes, sem explicações adicionais.

Fase e grupo ficam na URL e acompanham recarga/voltar. O seletor **Grupo** só aparece com vários grupos, na ordem publicada; seleção ausente/inválida abre o primeiro grupo publicado da fase válida (ou primeira fase quando inválida).

**Últimos jogos** considera somente a lineage contabilizada do grupo e fase exibidos, usando os jogos da resposta pública existente e IDs de inscrição. Incluir `played` e `awarded` confirmados; excluir pendências, cancelamentos/exclusões e conflitos. Ordenar por data, hora e ID estável, priorizar jogos datados sobre os sem data e conservar até cinco, do mais antigo à esquerda ao mais recente à direita. Não inventar datas/placares; sem resultados mostrar —.

Vitória: círculo verde e ✓ branco; derrota: círculo vermelho e × branco. Anel da mesma cor marca o mais recente. Ícones compactos informativos, sem navegação, com tooltip por hover/foco/toque. Cor não é o único sinal.

O texto visual do tooltip contém **somente confronto, placar e data DD/MM**, neste formato: **`LUSB 56 x 66 IVV/Cetaf - 20/09`**. Usar a sigla cadastrada de cada equipe; na ausência, o nome publicado da inscrição, sem inventar abreviações ou concatenar identificações. Preservar a ordem das equipes do jogo e os respectivos placares. Não acrescentar horário, ano, vitória/derrota, “resultado administrativo” ou “mais recente” ao tooltip visual. Sem data, omitir o sufixo: `LUSB 56 x 66 IVV/Cetaf`. Sem placar, usar `—` nos valores ausentes: `LUSB — x — IVV/Cetaf - 20/09`, nunca presumir zero.

Preservar separadamente, na identificação acessível dos ícones, vitória/derrota e os estados necessários, incluindo resultado administrativo e resultado mais recente quando aplicáveis, sem motivos privados. Esses detalhes ficam na identificação acessível, sem entrar no tooltip visual. Evidências e limites na PR da unidade.

## Ajustes de 13/11/2026

A navegação pública mantém o fundo da superfície e preenche somente a opção selecionada. Em Equipes e Classificação, a área de conteúdo fica branca, distinta dos cabeçalhos de tabela. Escopo de Equipes fica à esquerda e Total/Por jogo fica à direita, inclusive se a largura exigir quebra de linha. Cabeçalhos preenchidos de tabela e da agenda pública têm contorno. Valor de placar na lista permanece sem preenchimento de fundo, e o traço de faltas de quem não entrou fica centralizado na súmula.

O nome do campeonato abre em sobreposição a seleção pública por nível, com a disputa atual destacada e um link para todos os campeonatos. O catálogo abre Classificação e o painel mantém a aba atual. Escape fecha o painel e devolve o foco ao nome do campeonato. Sites de disputa única continuam sem seletor.

A página de resultados da busca mostra até 20 itens de cada tipo por página, preservando as sugestões compactas do autocomplete. Cada jogador mostra nome completo, apelido quando houver e o nome da última equipe registrada em dados publicados, em uma linha própria. A ordem da última equipe segue data, horário e ID da partida, como no topo do perfil. Sem equipe publicada, omitir a linha.

### Ficha do atleta

Na identificação, a ficha usa até quatro linhas, na ordem: idade e ano entre parênteses, altura em cm e peso em kg, posição, cidade e UF. Exemplo: **17 anos (2009)**, **188cm, 90kg**, **Ala-Pivô / Pivô**, **São Mateus - ES**. Renderizar os valores confirmados disponíveis e ocultar linhas vazias. Data completa, mão dominante, biografia e registro federativo ficam no cadastro privado.

### Classificação e situação — ajuste de23/11/2026

Na classificação, manter PTS após Equipe; AVG por divisão PP/PC vem logo após SLD, antes de Últimos jogos, com duas casas decimais. Ausência de cobertura ou divisor zero usa travessão. SLD e desempates permanecem. A situação (por exemplo, Em andamento) fica abaixo do breadcrumb hierárquico da disputa, em texto de14px com ponto e anel, sem badge, usando os tokens de situação aprovados, preservando rótulo textual e quebra responsiva.

### Consistência pública —24/11/2026

- Cabeçalho da disputa: ano › campeonato › naipe › categoria › divisão quando houver. Os três primeiros níveis abrem seleção contextual de opções públicas; a categoria identifica a disputa atual. Conservar aba ao trocar de disputa e retorno nos perfis. Status abaixo do caminho. Não reproduzir o título ou os comentários explicativos do print de referência.
- Jogadores do perfil e da disputa compartilham ordem das métricas e apresentação do seletor, respeitando fonte/colunas escolhidas. Ordenação preserva tabela, altura, foco e rolagem durante a consulta; mudar de identidade remove os dados anteriores. Erros e ausência não equivalem a carregamento.
- Sem jogos públicos na eliminatória: “Ainda não há jogos disponíveis na fase eliminatória.” Havendo jogos sem estatísticas: informar a ausência específica, preservando confrontos definidos.
- Contorno acompanha a tabela até a última coluna. Classificação principal e jogadores centralizados quando couberem; classificação nos perfis e coletivos alinhados à esquerda. Rolagem permanece interna quando necessário.
- Equipe selecionada: mesmo negrito e fundo azul suave em Classificação e Estatísticas coletivas, sem faixa lateral. Nomes de equipes conservam navegação, cor normal e sem sublinhado permanente; foco e interação permanecem visíveis.
- Confrontos usam áreas equivalentes para mandante/visitante e área estável para o placar, com quebra dos nomes. O centro do placar não depende da extensão dos nomes.
- Rodapé compartilhado: ícone da marca e Base do Basquete à esquerda; Dados a partir de 2026 à direita, adaptando ao celular.
- Completar o aumento anterior de2px em toda a área pública; não somar novamente nas regras já ajustadas. O administrativo fica fora desta revisão. Conferir tamanhos efetivos, inclusive sobrescritas de tabelas, controles e legendas.

## Contexto de disputa — refinamento de 24/11/2026

Breadcrumb na ordem Ano › Campeonato › Naipe › Categoria › Divisão, somente com níveis existentes. Campeonato, ano e naipe abrem seleção por nível em sobreposição; categoria/divisão identifica a atual. Campeonato consulta o catálogo público; ano restringe ao campeonato; naipe restringe à edição. Um painel por vez, sem deslocar a navegação nem a página; limitar ao viewport com rolagem interna. Preservar seção atual, destinos reais, Escape, clique externo e retorno de foco. Sites restritos a uma disputa não oferecem troca de contexto.

A revisão de30/11/2026 remove a situação do campeonato da área pública, inclusive do cabeçalho e das campanhas do perfil de equipe. Estados das partidas e badges administrativos permanecem específicos de seus contextos.

O perfil geral e o da disputa seguem [PERFIS-EQUIPES.md](PERFIS-EQUIPES.md#refinamento-permanente-aprovado-em-24112026). Ano na barra de abas e Participação central são padrões específicos do perfil geral; identificação textual de outras tabelas continua à esquerda.

Filtros, buscas, métricas e resultados seguem o [padrão compartilhado aprovado em25/11/2026](PADROES.md#consultas-e-métricas--padrão-de-25112026). Esta decisão substitui a apresentação lateral anterior dos filtros; formulários de entrada de dados preservam rótulos visíveis.

## Navegação e classificação — refinamento aprovado em26/11/2026

O contexto começa pelo ano: **Ano → Campeonato → Naipe → Categoria → Divisão**,
omitindo níveis ausentes. O cabeçalho reúne caminho e abas; os seletores continuam
em sobreposição. Não apresentar status do campeonato nem atalhos Administração e
Campeonatos no cabeçalho público. Remover os retornos Voltar às equipes e Voltar aos
jogadores: a aba correspondente da disputa conserva filtros, ordem e página da lista
de origem. Outros retornos contextuais, como Voltar à equipe e Voltar à busca,
permanecem. Acesso direto tem destino público válido. Perfil geral não inventa disputa.

**Barra de navegação fixa (22/12/2026):** foi solicitado que a barra fique presa ao
topo durante a rolagem e que a busca global fique encaixada nela, no celular e no
computador. A partir de1051px, marca, busca e abas ficam na mesma linha; até1050px, as
abas ficam na linha de baixo. O caminho da disputa e o retorno contextual vêm logo
depois da barra e rolam com a página. Até639px a marca mostra só o símbolo
(o nome continua no link) e as sugestões da busca usam a largura da tela. Quando a
barra passaria de 22% da altura da tela (celular deitado, texto muito ampliado), ela rola junto. A altura da
barra fica em `--public-bar-height`; o que também se prende ao topo (cabeçalho das
tabelas, abas do atleta) usa esse valor.

A busca não ocupa mais uma linha própria alinhada à classificação. Mantém Autocomplete, lupa compartilhada e nome acessível completo
para jogadores, equipes e campeonatos. Até639px usa placeholder **Buscar na base**
e oculta somente o botão textual Buscar. A partir de640px preserva o botão e o
placeholder desktop. Enter seleciona a sugestão ativa ou submete a pesquisa uma vez.

Na classificação principal, **tabela → critérios de desempate expansíveis → legenda
aberta** formam um único bloco centralizado, de largura natural quando couber e
limitado à região visível quando rolar. As três bordas esquerdas coincidem, com
espaçamentos compactos. Nos perfis de equipes, o bloco continua à esquerda.
A legenda é única e final, com a grade compartilhada de siglas/significados.

No componente de classificação, **siglas e valores numéricos são centralizados**;
identificação textual (Equipe) fica à esquerda, com nome em peso600 e PTS em700.
Números tabulares, ordem/precisão/AVG e indicadores de Últimos jogos são preservados.
Este padrão substitui o alinhamento numérico à direita somente na classificação;
as demais tabelas estatísticas mantêm suas regras. Não há ordenação manual na
classificação; cabeçalhos ordenáveis de estatísticas preservam sua reserva de seta.

O rodapé fica próximo à base em páginas curtas e depois do conteúdo em páginas
longas, por fluxo flex normal, conservando marca e Dados a partir de2026. O espaço
para o rodapé não amplia os afastamentos entre tabela, critérios e legenda.

## Tabelas e identidade pública — correção de27/11/2026

A cor principal pública é **#075FCA**, compartilhada pelo design system; hover **#064DA3** e superfície suave **#EEF5FF**. Não usar o antigo #2563A6 como cor de ação. Cores semânticas de situação, vitória/derrota e períodos continuam específicas.

Em Jogadores e Elencos do perfil da equipe, Atleta reúne nome e camisa secundária (`Nome #23`), sem coluna Camisa. Ausente: apenas nome. Zero e00 são preservados como cadastrados. Desde 22/12/2026 nome e camisa ficam numa linha só, com reticências no nome quando faltar espaço; a coluna mede15rem no desktop e11,25rem no celular. Estatísticas excedentes rolam na região da tabela, sem alargar a página. O seletor conta somente as métricas disponíveis.

Nos últimos jogos, Ver jogos e recordes do atleta, até639px, utilizar a linha compacta compartilhada. Data e PTS ocupam a primeira linha dos jogos; posição, marca e data ocupam a primeira linha dos recordes. Em seguida, nomes completos do mandante e visitante em espaços iguais, placar central sem quebra, campeonato/categoria secundários abaixo. Quebra apenas entre palavras; preservar nomes como IVV/Cetaf. A partir de640px manter as tabelas desktop dos jogos. Nos recordes, a revisão de30/11 aplica a estrutura de três linhas em todas as larguras: colocação e marca imediatamente à esquerda, data à direita; confronto centralizado; campeonato/categoria secundários. Usar os títulos Pontos, 2 Pontos Convertidos, 3 Pontos Convertidos e Lances Livres Convertidos. A marca usa azul/negrito, sem sigla junto do valor; colocação secundária e alternância sutil de fundo nos registros expandidos. Ver top5/Recolher fica no cabeçalho do grupo. A principal mantém destaque sem cartão adicional. Não duplicar controles focáveis entre apresentações.

O retorno contextual, incluindo Voltar à equipe, segue a ação discreta da seção05 do catálogo: sem sublinhado permanente ou no hover, azul principal, hover suave, foco visível, destino e contexto preservados.

Todas as prorrogações usam tinta azul, independentemente da quantidade. Vermelho/azul alternam somente nos quatro quartos regulamentares. Reutilizar a função compartilhada de cor, sem alterar validação, pontuação ou estatísticas.

## Controles de Equipes — revisão de30/11/2026

Desde 21/12/2026, Jogos (Todos/Como titular/Vindo do banco), Fase, Equipes e Condições por métrica ficam no painel compartilhado **Filtros**, ao lado de Colunas e Total/Por jogo. Fechado, é só um botão discreto com ícone de funil; com filtro ativo ele fica azul com contador (**Filtros · 1**). Cada filtro é uma linha curta de rótulo e campo de seleção; Equipes mostra “n de m” e só abre a lista ao ser tocado; a condição (métrica, operador, valor e **+**) cabe numa linha. Desde 22/12/2026 não existe campo próprio de mínimo de jogos: **J · Jogos** é uma métrica das Condições (até 5). Filtros ativos aparecem como etiquetas pequenas removíveis com o link **Limpar**. Também desde 22/12/2026, linhas e controles acompanham a fonte da tabela (`compact-tables.css` e `compact-controls.css`): linhas de 27px no desktop e 29px no celular (35px quando a equipe fica sob o atleta, com o nome do atleta como único link, cobrindo as duas linhas); Filtros, Colunas, Total/Por jogo e os campos do painel com altura de 36px e texto de 16px no desktop e 13px no celular; etiquetas de 12px. Esses controles são exceção solicitada à referência de 44px; alvos nunca ficam abaixo de 24px. Campos de busca mantêm 44px e 16px. Selects usam `CompactSelect`: o select nativo guarda 16px, porque o iOS amplia a página ao focar campos menores. Até 600px o painel abre como folha fixa no rodapé; em Equipes, até 639px, Total/Por jogo é um select. Preservar filtros, URL, armazenamento e rolagem ao navegar pelos perfis. Não exibir Consultando estatísticas durante carregamento; manter aria-busy, erros e nova tentativa.

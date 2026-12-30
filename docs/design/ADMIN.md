# UI/UX administrativo — percursos e aceite do MVP

Leia os [padrões comuns](PADROES.md), os [componentes e comportamentos administrativos](PADROES-ADMIN.md) e o [escopo vigente](../MATRIZ-ESCOPO.md). Este arquivo define as jornadas e o aceite; formulários, tabelas, combobox, diálogos, densidade e feedback têm fonte única em PADROES-ADMIN.

## Percursos

Formato e classificação: a aba configura o campeonato **por fases** ([ADR028](../decisoes/028-formato-por-fases.md)). Sem formato salvo, abre em "Como o campeonato começa?", com os quatro tipos de fase e modelos prontos. Depois, as fases ficam em sequência no topo, com **+ Fase**, desfazer, **Modelos** e **Salvar** presos durante a rolagem; os ajustes da fase selecionada ficam à esquerda e o campeonato inteiro é desenhado à direita (abaixo, em telas estreitas). Clicar em uma fase no desenho também a seleciona. Chaves usam linhas retas, com cotovelo só onde dois confrontos se encontram. O que impede salvar aparece na própria fase, com a correção. A classificação atual vem abaixo do desenho e, depois dela, uma linha recolhida por opção, que mostra o valor em uso. Finalizar/corrigir jogo ou concluir importação atualiza resultados e classificação, com comentário opcional. Desempate da tabela exige justificativa privada. Rascunhos incompletos permanecem privados e pendências de organização não bloqueiam jogos. [ADR022](../decisoes/022-campeonato-flexivel.md) substitui o percurso de publicação separada no novo Worker; rollout/aceite real ficam em PROGRESSO.

Antes de escolher componentes, explicite **entrada → edição → validação → confirmação/feedback → retorno**, incluindo cancelamento, falha de salvamento, reautenticação e conflito de versão.

| Tarefa                        | Jornada e resultado esperado                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Campeonato, edição e disputa  | Partir do contexto selecionado, criar/editar os dados permitidos e retornar à lista ou ao agregado com a seleção preservada.                                         |
| Equipe e inscrição            | Distinguir identidade global do destino contextual antes de confirmar. Falha ao inscrever não exige recriar a equipe já salva.                                       |
| Atleta e elenco               | Criar/selecionar a identidade e informar a camisa no mesmo percurso; conservar o resultado de etapas já confirmadas quando pessoa e vínculo falharem parcialmente.   |
| Importação                    | Colar uma equipe/elenco, interpretar, revisar campos e identidades, confirmar os itens prontos e apresentar resultado por linha. Corrigir/repetir apenas pendências. |
| Jogo e súmula                 | Abrir o jogo correto, preparar relacionados, registrar/corrigir ações e voltar à lista ou ao jogo sem perder contexto nem intenção de salvamento.                    |
| Excluir, corrigir ou publicar | Explicitar consequência e destino antes da confirmação. Dependências ou versão obsoleta impedem a operação; falha não pode ser apresentada como sucesso.             |

Contratos de identidade, dados privados, 0/00, atomicidade/recibos e publicação permanecem nos ADRs e no domínio; o percurso não os redefine.

## Aceite proporcional

Decisão de 03/11/2026: reorganizar tarefas preservando as abas atuais, padronizar todas as telas para desktop e incluir o painel equipes/elenco 30/70 (desde 24/12/2026, lista de equipes mais estreita e lado a lado a partir de 640px). Jogos terá ordenação de uma coluna por vez sobre todos os registros; Informações terá campos proporcionais. Busca global permanece somente pública. O responsável escolheu validar um piloto navegável antes da expansão às rotas reais. Detalhes e limites em [design system vigente](DESIGN-SYSTEM.md).

Na súmula, a preparação mantém as vagas visíveis e a operação exibe 12 linhas por equipe. As parciais ficam ao lado do lançamento (abaixo dele até 1200px, desde 24/12/2026), e o histórico de ações rola dentro da tabela. **Salvar e publicar** e **Salvar e republicar** concluem a ação no painel de salvamento, com as estatísticas coletivas calculadas automaticamente. No fluxo legado, a revisão exige motivo de 10 a 500 caracteres. A escolha da súmula manual aparece quando ela precisa substituir a fonte PDF. O histórico de edição consulta versões publicadas. O acesso ao resultado aparece quando a rota pública pode servi-lo.

No desktop, conferir **1366×768** e **1920×1080** com nomes longos, listas representativas (12 atletas quando houver elenco), dropdowns e diálogos abertos. Verificar o percurso completo, cancelamento, teclado, zoom, foco, vazios, erro, recuperação e retorno. Validar mobile se a alteração o afetar.

Registrar SHA, ambiente, comando, resultado e limites. Revisão do autor, axe ou fixtures não substituem revisão independente, aceite humano ou prova autenticada remota. Nenhuma sugestão estética amplia o MVP. Evidências anteriores ficam no [índice histórico](../../historico/documentacao/README.md) e são consultadas somente quando pertinentes.

A escala compartilhada, baseada na fonte padrão do navegador, também vale para acesso, formulários, menus e diálogos administrativos. Títulos que repetem a aba ficam somente semânticos, com foco em uma área visível. No contexto da disputa, listas e seletores mostram a inscrição; a distinção de nome global permanece nos formulários em que é necessária.

A lista de Disputas recebeu aceite visual com acréscimo de 2 px na tipografia do cabeçalho, conteúdo, menus e diálogos. É a primeira aplicação do [novo padrão de tipografia](DESIGN-SYSTEM.md#referência-visual-aprovada-em-18112026).

O organizador aparece ao lado do campeonato na lista e abaixo do nome no celular. O formulário usa busca por nome ou sigla e cadastro inline. Quando o vínculo está bloqueado, o organizador fica legível e o motivo aparece junto ao campo. O modo de teste preenche **Admin** automaticamente ao criar o campeonato.

No cadastro de atleta, a data completa de nascimento preenche e bloqueia o campo de ano. Ao remover a data, o ano volta a aceitar edição manual. Em **Elenco → Perfil público**, a proposta mostra o ano que será publicado. A data completa fica privada.

Ao salvar novo atleta ou atleta ainda sem ficha publicada, **Publicar os dados do perfil?** mostra a prévia e oferece **Só salvar**, **Salvar e publicar** e **Voltar à edição**, com foco inicial em **Só salvar**. Salvar e publicar confirma a ficha depois do cadastro e vínculo. Quando a ficha já está publicada, salvar o cadastro a atualiza no site sem perguntar; se a atualização falhar, o cadastro fica salvo e **Retomar publicação** aparece. Camisa, dados privados e importação seguem seus fluxos de cadastro.

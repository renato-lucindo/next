# 028 — formato do campeonato por fases

Aprovado em 30/12/2026, a partir de um protótipo interativo. Substitui, na aba **Formato e classificação**, os campos únicos de grupos, vagas e eliminatórias do formato comum ([022](022-campeonato-flexivel.md)). A estrutura livre continua disponível.

- **Fases:** o formato é uma lista de até 16 fases. Cada fase é **todos contra todos**, **grupos**, **mata-mata** ou **dupla eliminação** e recebe equipes inscritas (a primeira) ou os classificados, não classificados, vencedores ou perdedores de uma fase anterior. Com isso cabem pontos corridos, grupos com melhores terceiros, segunda fase de grupos, quadrangular final, séries Ouro e Prata, folgas na primeira rodada e upper/lower bracket.
- **Onde fica:** `phases` é um campo opcional do mesmo documento `competition-setup-v1`. Não há tabela nova. O banco confere a forma da lista em `private.valid_competition_phases`; as regras esportivas ficam em `src/regulation/phases.ts`, fonte única da tela, do cálculo e do salvamento.
- **Formato já salvo:** abre convertido para fases e só muda no banco quando for salvo de novo. As duas primeiras fases convertidas mantêm os identificadores antigos, para que jogos associados, desempates e links continuem valendo.
- **Fases seguintes:** as equipes entram sozinhas quando os resultados definem todas as vagas da fase. Enquanto isso, o desenho e a página pública mostram a vaga (`1º`, `Venc. Q1`). Uma escolha manual de classificados prevalece.
- **Jogos:** continuam cadastrados em Jogos ou por **Gerar confrontos** (fases de grupos). São associados ao grupo ou confronto pelas equipes e pela data; a associação manual prevalece.
- **O que não é salvo:** fase com equipes sem destino, fase sem equipes suficientes, classificados demais ou de menos para o tipo escolhido e fase que depende de outra sem saída. O aviso aparece na fase, com a correção quando ela é única.
- **Dupla eliminação:** a final é um confronto só, com o número de jogos escolhido em **Final**. Não há jogo extra se o vencedor da chave inferior ganhar.
- **Página pública:** cada chave (`section`) tem o próprio quadro. Não há linhas entre a superior e a inferior.
- **Limite:** colocações de consolação (5º a 8º, campeão da Série Prata) aparecem na classificação, mas não viram conquista automática ao concluir o campeonato.

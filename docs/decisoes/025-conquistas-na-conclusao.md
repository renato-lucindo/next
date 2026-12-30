# 025 — Conquistas publicadas na conclusão do campeonato

27/12/2026. Decisão do responsável; altera o fluxo da [ADR 015](015-colocacoes-e-honrarias-confirmadas.md), que segue valendo para o registro versionado e o snapshot público.

- **Uma confirmação:** o diálogo **Concluir campeonato** mostra as colocações e os líderes calculados. Confirmar conclui o campeonato e publica as conquistas na mesma transação (`complete_dispute_with_achievements`). Se algo falhar, nada é gravado.
- **Colocações:** saem da estrutura do formato, nunca de nomes. A final é o único confronto que não alimenta outro. Sem eliminatórias, vale a classificação do grupo único, com todas as posições.
- **3º lugar:** só existe com disputa de 3º lugar entre os perdedores das semifinais. Sem ela, são publicados campeão e vice.
- **Cestinha:** maior soma de pontos em jogos da fase regular (`round_robin`). No empate, vence quem jogou menos partidas da fase regular; se também houver empate em jogos, todos são premiados. Jogo sem fase ou atleta sem pontos conhecidos impede o cálculo, que é informado e não estimado.
- **Líderes com boxscore:** assistências, rebotes, tocos e roubos de bola, pelo total na fase regular e com a mesma regra de empate. Exigem boxscore completo em todos os jogos da fase regular. Campeonato sem boxscore não recebe esses prêmios nem aviso.
- **Dúvida não vira conquista:** resultado ausente ou empate gera aviso, e o campeonato pode ser concluído sem a conquista afetada.
- **Conferência:** o Worker recalcula ao receber a confirmação, e o banco confere formato, resultados e líderes. Qualquer diferença devolve o diálogo para nova conferência.
- **Reabertura:** as conquistas continuam publicadas até a próxima conclusão, que as substitui.
- **Atletas:** a colocação aparece no perfil de quem consta em súmula publicada daquela inscrição.

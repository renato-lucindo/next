# 027 — confirmação única do box score em PDF

Aprovado em 28/12/2026. Substitui, para PDF, a tela de preparação e a publicação separada das decisões [011](011-publicacao-por-jogo.md) e [026](026-criacao-pela-revisao-do-pdf.md). A preparação continua valendo para jogos de súmula.

- **Fluxo:** importar o PDF, conferir atletas só quando houver dúvida, ver o jogo como ficará publicado e confirmar ou editar.
- **Conferência:** aparece quando um atleta não tem cadastro, quando há cadastro parecido sem certeza, quando a equipe ou o jogo não pôde ser identificado, ou quando o formato não informa titulares e capitão (Basketball Site). Mostra só as linhas em dúvida.
- **Dados do PDF:** titulares, capitão e quem não jogou vêm do box score FIBA. Um PDF já publicado reabre com as escolhas do que está no ar.
- **Técnico:** o PDF pode vir sem o nome. Nesse caso a publicação guarda **não informado** (`coachUnknown`), e a página mostra "—". O sistema não presume que o capitão assumiu. O técnico pode ser escolhido em **Editar**, entre os cadastrados na equipe.
- **Prévia:** usa o mesmo componente da página pública (`PublicGameView`) e as mesmas contas da publicação. O teste em `src/boxscore/setup-database.test.ts` compara a prévia com o resultado gravado.
- **Gravação:** `confirm_pdf_game` cria o que falta, salva a revisão e publica em uma transação. Se uma parte falhar, nada fica. Repetir o mesmo envio não duplica.
- **Limite:** os números lidos do PDF não são editáveis. Um número errado no documento se corrige com outro PDF ou com a súmula.
- **Legado:** as telas de revisão, lote e preparação de PDF só abrem com `bb-flexible-competition` desligado, o que não ocorre no admin.

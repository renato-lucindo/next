# 026 — criação de jogo e elenco pela revisão do PDF

Aprovado em 27/12/2026.

A importação exigia jogo, inscrições e elencos já cadastrados. A revisão passa a criar o que falta, com uma confirmação do administrador.

- **Leitura:** `get_pdf_setup` devolve inscrições, equipes, jogos e pessoas que podem corresponder ao PDF. O filtro do banco é amplo; a porcentagem é calculada na tela (`src/boxscore/name-compatibility.ts`).
- **Escolha automática:** nome igual e único, ou nome compatível com a mesma equipe e a mesma camisa. Qualquer outro cadastro parecido (70% ou mais) espera a escolha. Sem parecido, a tela propõe um atleta novo com o nome do PDF. Nome abreviado exige o nome completo.
- **Gravação:** `setup_pdf_review` executa os comandos já existentes de equipe, pessoa, inscrição, elenco, jogo e revisão em uma transação. Se um falhar, nada fica. O comando só cria, nunca altera um cadastro existente. Repetir o mesmo envio não duplica.
- **Camisa:** quando o número já é de outro atleta do elenco, a inscrição fica sem camisa. O jogo usa a camisa do PDF.
- **Publicação:** era separada; passou à mesma confirmação na [decisão 027](027-confirmacao-unica-do-pdf.md).

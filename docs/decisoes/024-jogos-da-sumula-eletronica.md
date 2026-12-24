# ADR 024 — Jogos recebidos da súmula eletrônica

Data: 23/12/2026. Situação: aceita.

## Contexto

A súmula eletrônica é um projeto separado (`sml`), com banco próprio e regras FIBA 2026. Depois das assinaturas, o jogo oficial precisa aparecer na Base, sem digitação e sem que um sistema acesse o banco do outro.

## Decisão

- O Worker `sumula` chama o `admin` por ligação interna (service binding, entrada `Sumula`). Não há rota na internet. O `admin` chama três funções do banco com a chave pública e um segredo compartilhado só entre ele e o banco, que guarda apenas o hash.
- O jogo chega com os fatos prontos. A Base confere as contas com o mesmo contrato das páginas públicas (`acceptSumulaGame`) e não recalcula lances, porque o motor daqui segue a FIBA 2024.
- Nova origem `sumula` em `private.publication_sources`, sem autor do painel. O retrato público continua com `source.kind = "sheet"`, agora com `rulesVersion = "FIBA_2026"`; por isso estatísticas, perfil e classificação leem esses jogos sem caminho próprio.
- `private.sumula_games` liga o jogo daqui ao de lá e guarda a versão. Repetir ou atrasar um envio não muda nada; versão maior vira nova publicação.
- O painel não altera súmula nem publicação desses jogos (`sumula_game_locked`). Decisões administrativas (W.O., cancelamento) continuam aqui.
- Se a Base já tem resultado ou decisão para o jogo, o envio é recusado, nunca sobrescrito.
- Atleta inscrito só na súmula entra no elenco daqui junto com o jogo. Atleta novo usa o mesmo identificador nos dois sistemas e só é criado depois que alguém confere os nomes parecidos.
- As faltas DI e FL aparecem com o próprio código no detalhe; FL ocupa o campo `unsportsmanlike`.

## Consequências

- O contrato (`src/sumula/contract.ts`) tem cópia em `sml/src/base/contract.ts`. Mude os dois juntos.
- O site público precisa ser publicado antes de o primeiro jogo chegar.
- Minutos e saldo em quadra ficam na página da súmula; a Base só guarda essas medidas para jogos de PDF.

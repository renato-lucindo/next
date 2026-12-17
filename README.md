# Base do Basquete — nova implementação

Projeto e banco novos, especificados pelo pacote de22/10/2026 em `especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/` e pelos ajustes posteriores autorizados. O projeto anterior foi consultado estaticamente como referência sob autorização; seu banco e seus serviços não são usados.

## Desenvolvimento e continuidade

Para mudanças de UI/UX, consulte o [índice documental](docs/README.md), os [padrões de design](docs/design/PADROES.md) e as regras específicas da área pública ou administrativa.

Seguimos GitHub Flow: branches curtas de `main`, uma PR por unidade de volta à `main`, CI e integração antes da próxima unidade dependente. Leia [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md) e o início de [docs/PROGRESSO.md](docs/PROGRESSO.md) antes de trabalhar. A consolidação histórica está registrada em [historico/documentacao/analises/CONSOLIDACAO-PRS.md](historico/documentacao/analises/CONSOLIDACAO-PRS.md). Integrar código não aplica migrations nem publica serviços automaticamente.

A primeira entrega é um protótipo navegável com dados fictícios para avaliar os três percursos de `docs/EXPERIENCIA.md` do pacote. Após avaliação e feedback incremental, o responsável autorizou a fundação real; o preview fictício permanece disponível.

## Avaliar de outra máquina

O Worker que publicava esta apresentação fictícia não está mais ativo; ela roda localmente com `npm run dev`. Os rascunhos são próprios de cada navegador e não sincronizam entre máquinas. Roteiro em `historico/documentacao/validacoes/VALIDACAO-PROTOTIPO.md`.

A aplicação real roda em dois Workers: a [área pública](https://preview.basedobasquete.com.br/) (`wrangler.preview.jsonc`, somente leitura) e a [administração](https://admin.basedobasquete.com.br/) (`wrangler.admin.jsonc`). Por decisão do responsável, nenhum dos dois fica atrás do Cloudflare Access: a administração é protegida apenas pelo login interno por senha, e as consultas de fatos publicados são públicas. Ambos usam o banco `nizmasjddyrhmevvfviz`, o único em uso. Permite criar/editar campeonato, temporadas e disputas na mesma página, buscar e retomar o trabalho; Recentes muda após salvar, não ao visitar. Versões e comandos idempotentes protegem a gravação. Em 23/10/2026, o responsável confirmou login/recarga/saída e cadastro/salvamento/retomada do contexto real; depois confirmou equipes/inscrições e orientou os ajustes do importador. Evidências em [historico/documentacao/validacoes/VALIDACAO-CONTEXTO.md](historico/documentacao/validacoes/VALIDACAO-CONTEXTO.md) e [historico/documentacao/analises/ACESSO-ADMINISTRATIVO.md](historico/documentacao/analises/ACESSO-ADMINISTRATIVO.md).

Equipes/elencos/comissão, importador de texto, jogos, súmula, PDFs, confirmação/correção de resultados e histórico já estão no preview real. Também estão publicados tecnicamente o editor privado de regulamento, decisões/desistências, transferências, confirmação de premiações e consultas de estatísticas, perfil e equipes baseadas em dados confirmados. As avaliações humanas adiadas e o piloto autenticado de PDF continuam pendentes. A classificação pública e a elegibilidade de inscritos/agenda futura aguardam definição; não são liberadas por haver editor privado. Versões, evidências e limitações ficam em [docs/PROGRESSO.md](docs/PROGRESSO.md), [historico/documentacao/validacoes/VALIDACAO-PUBLICACAO.md](historico/documentacao/validacoes/VALIDACAO-PUBLICACAO.md), [historico/documentacao/validacoes/VALIDACAO-ESTATISTICAS.md](historico/documentacao/validacoes/VALIDACAO-ESTATISTICAS.md), [historico/documentacao/validacoes/VALIDACAO-PERFIL.md](historico/documentacao/validacoes/VALIDACAO-PERFIL.md) e [historico/documentacao/validacoes/VALIDACAO-EQUIPES-PUBLICAS.md](historico/documentacao/validacoes/VALIDACAO-EQUIPES-PUBLICAS.md). Produção não foi liberada.

## Executar

Node 24 ou superior. `npm ci --ignore-scripts` e `npm run dev` (http://localhost:5173). O protótipo salva somente neste navegador, sem login interno nem publicação real. Não informe dados reais nem senhas. A aplicação real, com login, usa `npm run dev:foundation` e o Worker.

`npm run dev:foundation` abre a tela independente da fundação; integrações de servidor exigem o Worker configurado, não o servidor Vite isolado. `npm run gate` verifica lint, formatação, tipos, testes de banco/Worker, builds e segredos. `npm run test:e2e` percorre protótipo e tela de acesso em navegador; requer Chromium do Playwright (`npx playwright install chromium`). O harness original tem instalação e comandos independentes, descritos no README do pacote; não altere seus insumos.

## Acompanhar

- `historico/documentacao/PLANO-PROTOTIPO.md`: unidade e critérios.
- `docs/PROGRESSO.md`: checkpoint e próximo passo.
- `historico/documentacao/validacoes/VALIDACAO-PROTOTIPO.md`: roteiro e evidências da apresentação.
- `docs/decisoes/001-prototipo-local.md`: limites e evolução para o monólito full-stack.

Os documentos originais mantêm sua autoridade de especificação. Documentos deste repositório registram execução e decisões, sem substituir contratos do pacote.

## Fundação do banco

Banco único: `base-do-basquete-next-dev` (`nizmasjddyrhmevvfviz`), São Paulo. Apesar do sufixo `-dev`, ele guarda os dados reais e é, na prática, a produção. Arquitetura documentada em [docs/database](docs/database/README.md). Migrations em `supabase/migrations`; tipos gerados do schema real em `src/server/database.types.ts`. Nenhum cadastro de negócio ou conta administrativa é criado por seed.

`npm run test:db` cria PostgreSQL descartável em memória com PGlite e verifica criação do zero, upgrade e contrato SQL de acesso. O mesmo contrato em `supabase/tests/admin_access.sql` foi verificado no Supabase real com rollback; não executar contra outro projeto por conveniência. O gate inclui esses testes. Migrations novas: consultar `npx --yes supabase@2.121.0 migration new --help` e gerar pelo CLI. Configuração local não altera automaticamente o Auth remoto. Decisão e limites em `docs/decisoes/003-autorizacao-e-migrations.md`.

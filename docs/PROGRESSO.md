# Progresso atual

Atualizado em 16/12/2026. [Checkpoint anterior](../historico/progresso/2026-11-30-antes-interface-publica.md).

## Correções do banco — 16/12/2026

- Unidade `codex/correcoes-banco`, [PR #94](https://github.com/renato-lucindo/next/pull/94), a partir de `5c9605b`. Origem: auditoria da PR #93. O único banco em uso é `nizmasjddyrhmevvfviz`; `yjnbemfeyjhxhomprlnm` está abandonado.
- Aplicadas no banco com autorização do responsável: `20261216173637_official_role_referee` (37 jogos `crewchief` → `referee`, CHECK restaurado), `20261216173653_private_explicit_deny` (9 políticas), `20261216173656_foreign_key_indexes` (20 índices) e `20261216173658_administration_private_wrappers`. O editor voltou a mostrar o árbitro principal nos 37 jogos (conferido como admin, em transação somente leitura). Os advisors não acusam mais tabelas sem política; restam 2 FKs de `published_games`, cobertas pela chave primária.
- Repo reconciliado: 12 migrations renomeadas para a versão registrada e 6 da e-súmula trazidas do banco; todas batem por MD5 (ignorando CR). As três migrations da súmula impressa (`game_sheet_print`, `public_game_sheet_print`, `public_game_sheet_print_definer`), aplicadas no banco a partir da PR #92, foram trazidas para a `main` em 17/12 com conteúdo idêntico ao registrado (MD5).
- PR #94 integrada.

## PR89 — interface pública, perfis e tabelas

Mesma branch **codex/perfis-equipes** e[PR89](https://github.com/renato-lucindo/next/pull/89).
Fonte publicada **2e332c290475641ccec4b1d6b314a6c5060c6974**. O fechamento documental não altera runtime.
[Matriz](PLAN-TABELAS-MOBILE.md) · [validação](design/VALIDACAO-TABELAS-MOBILE.md) · [capturas e provas](design/evidencias/2026-11-30-publico-enxuto/).

Cabeçalho sem atalhos Administração/Campeonatos, sem situação do campeonato e com busca em linha própria alinhada à classificação. Retornos às listas removidos; abas Equipes/Jogadores preservam a consulta de origem. Outros retornos mantidos. Consultas sem texto redundante de carregamento, com aria-busy e retry.

Equipes usa3selects nativos na mesma linha até639px, com múltipla seleção, Todas/Nenhuma, fase, modo e estado/URL preservados; desktop mantém controles atuais. Recordes usam nomes completos e3linhas em todas as larguras: rank+marca à esquerda, data à direita, confronto central e contexto secundário; expansão e alternância preservadas. Jogos da equipe reutilizam a estrutura compacta no mobile. Correções anteriores de camisa, azul#075FCA e prorrogações azuis permanecem.

## Verificação real

Políticas11PASS.867unitários verificados em duas etapas:866PASS e1timeout na suíte completa; o arquivo foi repetido isoladamente com2PASS, preservando30s. Continuação do gate PASS:19transportes,16banco local,35Worker/acesso,1PDF, lint/formato/tipos/builds/fronteiras/segredos.82Chromium+38WebKit na revisão final, incluindo axe e matriz320/375/390/430/639/640/768/1366. Catálogo6larguras e17cenários do piloto PASS. No WebKit ampliado local,136PASS e2limitações de overscroll do Windows; expectativas preservadas para a CI macOS. Navegação extensa repetida dentro do limite, sem novos skips.

CI do HEAD final, SHA e resultado real ficam no corpo da[PR](https://github.com/renato-lucindo/next/pull/89) e nos[checks atuais](https://github.com/renato-lucindo/next/pull/89/checks); entrega exige validate SUCCESS. A CI46002506889 aprovou6372909 antes desta revisão e não substitui a CI atual. origin/main avançou para5c9605b com a PR90 de segurança, sem alterar runtime; scanner vigente também executado localmente, PASS.

## Serviços e preservação

[Preview](https://preview.renato-lucindo-jr.workers.dev/publico.html#b5433b13-a8f9-4baa-b4d9-08066ebf3e96) e[admin](https://admin.renato-lucindo-jr.workers.dev/) na fonte2e332c2.
Admin versão02ff160b-89d4-46cb-8e91-91832ff1e3f4, deploymentdb061d59-c6e8-4c43-8e22-3299b07672f4.
Preview versãoade083ec-4eec-4bc7-8bcc-8501007a1569, deployment2e830641-1c8d-400b-8077-eda7ea17caef.
Health/raiz200, APIs privadas401/403 e80assets conferidos por SHA256. 108combinações reais publicadas PASS, em seis larguras e dois engines, com0overflow.
Configurações/vínculos comparados antes/depois, exceto fonte/anotações esperadas, PASS. Sessões preservadas.

**admin-publicacao intacto:** fontepr91-53e177d-on-039d78a, versão7c5830cf-6770-4cc6-84a2-7c47b1cdeb5f, deployment0550af8b-8e47-45ef-9d7d-5714a14e1ba9, namespace2f3752c7b23049e0a4dec04ba7b05e8f. Sem banco remoto, migration, alteração de cálculos, dados humanos ou merge. Checkout humano, skills/CONTRIBUTING locais, PR91 e outros worktrees preservados.

Revisão autoral, sem parecer independente, leitor de tela humano ou aceite humano presumidos. Próximo passo: avaliação visual do responsável e aceite explícito para integrar, condicionado à CI do HEAD. A escolha Todos/Fase regular em Jogadores permanece fora desta revisão.

CI394b3a3/run46429143363: gate completo (867unitários), design e catálogo PASS, mas6falhas Chromium e1WebKit. Não é aprovação. Corrigidos retorno ao catálogo pela marca, cabeçalho dos jogos compactos e índice de J após remover Situação; súmula desktop volta de448 para380px, mantendo limite400; reserva de altura desconta cabeçalho/identificação e permite crescimento natural. Teste do rodapé verifica reserva limitada e fluxo, em vez de exigir altura constante de conteúdo extenso. Select nativo usa digitação T/P, preservando valor/foco sem menu do sistema, conforme [implementação WebKit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLSelectElement.cpp).51testes focais,174consumidores Chromium e80WebKit PASS, com8dispensas anteriores; gate UI repetido PASS. Fonte2e332c2 preserva lógica/dados; publicação e108combinações repetidas. Resultado final da nova CI fica no corpo/checks da PR.

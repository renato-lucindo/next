# Trabalho neste repositório

Regras para qualquer agente ou pessoa que trabalhe aqui. Instruções diretas do responsável (Renato) prevalecem sobre este arquivo e sobre documentos históricos.

## Antes de começar

- Leia `docs/PROGRESSO.md` (estado atual) e, para saber o que mais ler em cada tipo de tarefa, `docs/INDICE.md`. Não leia toda a documentação.
- `historico/` é só referência. Planos e relatórios antigos não são evidência do estado atual nem autorização para agir.
- Confira as PRs abertas e as branches existentes antes de criar outra. Preserve alterações de outras pessoas e de outros agentes.

## Branches, PRs e merge

- GitHub Flow: branch curta criada de `origin/main` atualizada, uma PR para `main` por unidade de trabalho. Qualquer prefixo de branch serve; use nomes curtos e descritivos.
- Não empilhe PRs dependentes. Para atualizar uma branch pública, faça merge de `origin/main`; não use rebase, `reset --hard` ou push forçado em história compartilhada.
- Quando a tarefa estiver completa e o CI do SHA atual estiver verde, faça o merge (regra do responsável de 17/12/2026). Use merge commit.
- Não pule nem desative testes e não aumente timeouts para o CI passar. Siga a [política de CI](docs/CI.md).

## Produção

- Só existe um banco: `nizmasjddyrhmevvfviz`. Apesar do nome "-dev", ele guarda os dados reais.
- **O Worker `admin` é publicado automaticamente a cada push na `main`** (Workers Builds, gatilho "admin (main)"). Fazer merge na `main` é publicar o admin.
- O Worker `preview` (site público) é publicado manualmente, só com autorização do responsável.
- Mudança de esquema só por migration versionada em `supabase/migrations/`. Migrations aplicadas são imutáveis. Desde 24/12/2026 o banco está ligado a este repositório: **o merge na `main` aplica as migrations novas**. Se precisar aplicar uma antes do merge, renomeie o arquivo para a versão registrada; versão no banco sem arquivo na `main` interrompe a aplicação das próximas.
- Jogos, súmulas e dados de competição são criados e editados pela interface do admin, não por SQL direto. O documento da súmula é validado com schema estrito, e um campo fora do formato quebra a tela.
- Credenciais ficam nos cofres (Cloudflare, Supabase, GitHub), nunca em commits, logs ou documentos. O repositório é público.

## Ao terminar

- Atualize `docs/PROGRESSO.md` em poucas linhas: o que mudou, PR/SHA, resultado do CI, o que foi publicado e o próximo passo. Mova o contexto que ficou velho para `historico/progresso/`.

## Trabalho de interface

Toda alteração de interface segue o [guia visual aprovado](docs/design/catalogo/guia-completo-autonomo.html), as [orientações de adoção](docs/design/DESIGN-SYSTEM.md), os [padrões comuns](docs/design/PADROES.md) e o padrão da área [pública](docs/design/PUBLICO.md) ou [administrativa](docs/design/ADMIN.md) (no admin, também os [padrões administrativos](docs/design/PADROES-ADMIN.md)). Leia a seção pertinente antes de editar, reaproveite tokens, componentes e textos aprovados e confira a tela alterada antes de entregar. Na PR, registre a seção do guia aplicada e o que foi conferido.

Use como referência visual só o design system, o catálogo aprovado e os padrões vigentes. Protótipos, capturas de evidência e arquivos históricos não são referência de UI. Para pedidos novos ou que conflitem com o padrão, pergunte ao responsável se é padrão novo ou exceção ([hierarquia de decisões](docs/INDICE.md#8-hierarquia-de-decisões)).

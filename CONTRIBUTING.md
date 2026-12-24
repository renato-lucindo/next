# Fluxo de desenvolvimento

Adotamos [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow): uma `main` utilizável, branches curtas e PRs pequenas de volta à principal. As regras gerais para agentes e pessoas estão em [`AGENTS.md`](AGENTS.md).

## Começar

1. Confira status, branch, remoto, PRs abertas e mudanças de outras pessoas antes de editar.
2. Parta de `origin/main` atualizada e crie uma branch curta com nome descritivo. Use outra cópia ou worktree se houver trabalho paralelo; não troque a branch de outro agente.
3. Uma unidade tem um problema, um resultado observável e verificações proporcionais. Atualize a mesma branch e PR até concluí-la.

```bash
git fetch origin
git status --short
git switch -c minha-mudanca origin/main
```

Se existir trabalho em andamento ou alteração alheia, reconcilie antes. Para atualizar uma branch pública, faça merge explícito de `origin/main`; não use `reset --hard`, `clean`, push forçado ou rebase de história compartilhada.

## Implementar e verificar

- Node 24+ e lockfile existente: `npm ci --ignore-scripts`. A aplicação real local usa `npm run dev:foundation`; o Vite isolado não fornece a API do Worker. Testes de interface usam fixtures próprias, nunca os dados reais.
- Nas interfaces, siga o [índice de UI/UX](docs/design/README.md) e os padrões citados em `AGENTS.md`. Para saber o que ler em cada tipo de tarefa, consulte [docs/INDICE.md](docs/INDICE.md).
- Commits pequenos, com descrição do efeito. `feat:`, `fix:`, `test:`, `docs:`, `ci:` e `chore:` são convenções úteis.
- Durante a edição, rode só as verificações pertinentes. Ao estabilizar, siga a [política de CI proporcional](docs/CI.md): apresentação mapeada usa `npm run gate:ui`; domínio, contratos, banco, infraestrutura e caminhos não mapeados usam `npm run gate`.
- O CI sempre produz o check `validate`, que agrega os jobs previstos e falha se um deles falhar, for cancelado ou não executar.
- Não desative testes nem aumente timeouts para encobrir defeitos. Diagnostique a causa.

## Revisar e integrar

- Toda PR vai para a `main`. O template pede problema e resultado, evidências, migrations e deploy.
- Antes do merge, confira o diff, o CI do SHA atual e os comentários de revisão. Com a tarefa completa e o CI verde, faça o merge com merge commit.
- A `main` não tem proteção de branch configurada no GitHub: a disciplina acima é o que a protege.
- A branch da PR concluída pode ser removida após o merge. Não apague branches de outro agente nem trabalho que só exista nelas.

## Banco, serviços e publicação

- **Merge na `main` publica o Worker `admin`** (Workers Builds) **e aplica as migrations novas** (integração do Supabase com o GitHub, desde 24/12/2026). As duas coisas correm ao mesmo tempo, então o código novo precisa aceitar o banco antigo por alguns instantes. O `preview` (site público) é publicado manualmente, com autorização do responsável.
- Só existe um banco (`nizmasjddyrhmevvfviz`), com dados reais. Toda mudança de esquema é uma migration nova em `supabase/migrations/`; o merge a aplica, e o check **Supabase Preview** no commit da `main` mostra o resultado. Migration aplicada antes do merge precisa ter o arquivo com a versão registrada no banco. Migrations aplicadas são imutáveis.
- Não execute seeds, DML de teste ou operações destrutivas no banco. Dados de competição são lançados pela interface do admin.
- Preserve dados reais e segredos.

## Checkpoint e histórico

Mantenha `docs/PROGRESSO.md` como resumo curto das unidades ativas, substituindo entradas superadas. Contexto antigo vai para `historico/progresso/`; planos e relatórios de validação de unidades concluídas ficam em `historico/documentacao/`. O histórico não é leitura obrigatória nem autorização. Consulte `docs/ROADMAP.md` ao planejar escopo: ideias pós-MVP só entram em execução por decisão do responsável.

## Referências

- [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow)
- `historico/documentacao/analises/CONSOLIDACAO-PRS.md`: inventário das PRs históricas.

import { test, expect } from "@playwright/test";
import { competitionSetupFixture } from "./fixtures/competition-setup";
import { scanAccessibility } from "./fixtures/accessibility";
import { tid } from "./fixtures/text-import";
const path = `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/regulamento`;
test("configura três grupos, vagas extras e séries por fase com um único salvamento", async ({
  page,
}) => {
  const f = await competitionSetupFixture(page);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Resumo" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Conferir impacto", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Grupos", exact: true })
    .selectOption("3");
  await page
    .getByRole("combobox", { name: "Fase inicial", exact: true })
    .selectOption("8");
  await expect(
    page.getByLabel("Classificados por grupo", { exact: true }),
  ).toHaveValue("2");
  await expect(
    page.getByLabel("Melhores terceiros", { exact: true }),
  ).toHaveValue("2");
  await expect(
    page.getByText("Classificados: 2 por grupo + 2 melhores terceiros", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Jogos por confronto", exact: true })
    .selectOption("best_of_5");
  await page
    .getByRole("button", { name: "Definir por fase", exact: true })
    .click();
  await page
    .getByLabel("Formato: Final", { exact: true })
    .selectOption("best_of_7");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByText("Configuração salva", { exact: true }),
  ).toBeVisible();
  expect(f.setupAttempts).toHaveLength(1);
  expect(f.getDocument()).toMatchObject({
    groupCount: 3,
    directPerGroup: 2,
    extras: [{ position: 3, count: 2 }],
    knockoutSize: 8,
    seriesFormat: "best_of_5",
    roundFormats: { "2": "best_of_7" },
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("permissão de transferência é salva com o formato", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await page.goto(path);
  await page
    .getByLabel("Transferências de atletas", { exact: true })
    .selectOption("allowed");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByText("Configuração salva", { exact: true }),
  ).toBeVisible();
  expect(f.getDocument()).toMatchObject({ transfers: "allowed" });
});
test("repete o mesmo comando quando a resposta se perde", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await page.goto(path);
  await page
    .getByRole("combobox", { name: "Turnos", exact: true })
    .selectOption("2");
  f.loseAck();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Repetir envio", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Repetir envio", exact: true })
    .click();
  await expect(
    page.getByText("Configuração salva", { exact: true }),
  ).toBeVisible();
  expect(f.setupAttempts).toHaveLength(2);
  expect(f.setupAttempts[0]).toEqual(f.setupAttempts[1]);
});

test("campo numérico vazio não vira zero nem é salvo", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await page.goto(path);
  await page
    .getByText("Pontuação e desempate", { exact: false })
    .first()
    .click();
  const points = page.getByRole("spinbutton", {
    name: "Pontos por vitória",
    exact: true,
  });
  await points.fill("");
  await page
    .getByRole("combobox", { name: "Turnos", exact: true })
    .selectOption("2");
  await expect(points).toHaveValue("");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  expect(f.setupAttempts).toHaveLength(0);
});

test("formato e opções manuais têm leitura e foco nos tamanhos de aceite", async ({
  page,
  isMobile,
}, info) => {
  await competitionSetupFixture(page);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Resumo" })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Grupos", exact: true })
    .selectOption("3");
  await page
    .getByRole("combobox", { name: "Fase inicial", exact: true })
    .selectOption("8");
  if (!isMobile) {
    for (const width of [1366, 1920]) {
      await page.setViewportSize({
        width,
        height: width === 1366 ? 768 : 1080,
      });
      await scanAccessibility(page, info, `competition-setup-${width}`);
    }
  } else await scanAccessibility(page, info, "competition-setup-mobile");
  await page.getByText("Confrontos das eliminatórias", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Definir a ordem dos classificados" })
    .check();
  await page
    .getByRole("combobox", { name: "Classificado 1", exact: true })
    .selectOption(tid(5));
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByText("Configuração salva", { exact: true }),
  ).toBeVisible();
  await scanAccessibility(page, info, "competition-setup-manual");
});

for (const fail of [false, true])
  test(`associação opcional não bloqueia o cadastro do jogo; falha ${fail}`, async ({
    page,
  }) => {
    const { selectGameRegistration } = await import("./fixtures/games");
    const f = await competitionSetupFixture(page);
    let failed = false;
    if (fail)
      await page.route("**/api/competition-setups/**", async (route) => {
        if (route.request().method() === "POST" && !failed) {
          failed = true;
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "access_unavailable",
                message: "Associação indisponível.",
              },
            },
          });
        }
        await route.fallback();
      });
    await page.goto(path.replace("/regulamento", "/jogos"));
    await page.getByRole("button", { name: "Novo jogo", exact: true }).click();
    await selectGameRegistration(page, "mandante", "Lobos");
    await selectGameRegistration(page, "visitante", "Lobos B");
    await page
      .getByText("Grupo ou confronto · opcional", { exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Associar ao formato", exact: true })
      .selectOption("none");
    await page
      .getByRole("button", { name: "Salvar jogo", exact: true })
      .click();
    await expect.poll(() => f.games.size).toBe(1);
    if (fail) {
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "A associação ao formato não foi confirmada" })
          .first(),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Repetir associação", exact: true })
        .click();
    }
    await expect.poll(() => f.getDocument()?.assignments.length).toBe(1);
    expect(f.getDocument()?.assignments[0].kind).toBe("unassigned");
    expect(f.games.size).toBe(1);
  });

test("estrutura livre incompleta é privada e repete o mesmo rascunho", async ({
  page,
}) => {
  const f = await competitionSetupFixture(page);
  await page.goto(path);
  await page
    .getByRole("button", { name: "Montar formato personalizado", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Adicionar pontos corridos", exact: true })
    .click();
  const phase = page.getByRole("textbox", {
    name: "Nome da fase",
    exact: true,
  });
  await phase.fill("");
  f.loseDraftAck();
  await page
    .getByRole("button", { name: "Salvar rascunho privado", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Repetir envio do rascunho", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rascunho privado salvo" }),
  ).toBeVisible();
  expect(f.draftAttempts).toHaveLength(2);
  expect(f.draftAttempts[0]).toEqual(f.draftAttempts[1]);
  expect(f.setupAttempts).toHaveLength(0);
  expect(f.getDocument()).toBeNull();
});

test("meia tela mostra formato, valores em uso e classificação sem cliques", async ({
  page,
  isMobile,
}, info) => {
  if (!isMobile) await page.setViewportSize({ width: 936, height: 945 });
  await competitionSetupFixture(page);
  await page.goto(path);
  const organization = page.getByRole("combobox", {
      name: "Grupos",
      exact: true,
    }),
    size = page.getByRole("combobox", { name: "Fase inicial", exact: true }),
    standings = page.getByRole("region", { name: "Classificação atual" });
  await expect(standings.getByRole("table").first()).toBeVisible();
  await expect(
    standings.getByRole("columnheader", { name: "Pontos de classificação" }),
  ).toBeVisible();
  const row = (name: string) => page.locator("summary", { hasText: name });
  await expect(row("Confrontos das eliminatórias")).toContainText("Automático");
  await expect(
    page.getByLabel("Transferências de atletas", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("complementary", { name: "Resumo do formato" }),
  ).toContainText("1º × 4º");
  await expect(row("Pontuação e desempate")).toContainText("Padrão FIBA");
  if (!isMobile) {
    // O resumo fica ao lado dos campos, no mesmo topo.
    const [field, initial, summary, table] = await Promise.all([
      organization.boundingBox(),
      size.boundingBox(),
      page.locator(".setup-summary").boundingBox(),
      standings.getByRole("table").first().boundingBox(),
    ]);
    expect(summary!.x).toBeGreaterThan(field!.x + field!.width);
    expect(summary!.y).toBeLessThan(initial!.y);
    expect(field!.height).toBeLessThan(40);
    expect(table!.y + table!.height).toBeLessThan(945);
  }
  await organization.selectOption("3");
  await expect(row("Equipes por grupo")).toContainText("sem grupo");
  // Salvar continua à vista no fim da página.
  await row("Pontuação e desempate").click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(
    page.getByRole("button", { name: "Salvar", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.evaluate(() => scrollTo(0, 0));
  await scanAccessibility(page, info, "competition-setup-half");
});

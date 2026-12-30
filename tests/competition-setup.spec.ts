import { test, expect, type Page } from "@playwright/test";
import { defaultCompetitionSetup } from "../src/regulation/format";
import { competitionSetupFixture } from "./fixtures/competition-setup";
import { scanAccessibility } from "./fixtures/accessibility";
import { tid } from "./fixtures/text-import";
const path = `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/regulamento`;
const openEditor = async (page: Page) => {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Como o campeonato começa?" }),
  ).toBeVisible();
};
const start = (page: Page, type: string) =>
  page
    .getByRole("group", { name: "Primeira fase" })
    .getByRole("button", { name: new RegExp(`^${type}`) })
    .first()
    .click();
const model = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Primeira fase" })
    .getByRole("button", { name, exact: true })
    .click();
const save = (page: Page) =>
  page.getByRole("button", { name: "Salvar", exact: true });
const saved = (page: Page) =>
  expect(
    page.getByRole("button", { name: "Salvo", exact: true }),
  ).toBeVisible();
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("monta grupos com melhores terceiros e séries por fase com um único salvamento", async ({
  page,
}) => {
  const f = await competitionSetupFixture(page, { teams: 12 });
  await openEditor(page);
  await start(page, "Grupos");
  const amount = (label: string) =>
    page.getByRole("group", { name: label, exact: true }).locator("output");
  await expect(amount("Grupos")).toHaveText("3");
  await expect(amount("Passam por grupo")).toHaveText("2");
  const more = page.getByRole("button", {
    name: "Aumentar: Melhores terceiros",
  });
  await more.click();
  await more.click();
  await expect(more).toBeDisabled();
  await expect(
    page.getByText("8 classificados", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Adicionar mata-mata" }).click();
  await page
    .getByRole("combobox", { name: "Quartas", exact: true })
    .selectOption("best_of_5");
  await page
    .getByRole("combobox", { name: "Final", exact: true })
    .selectOption("best_of_7");
  await page.getByLabel("Disputa de 3º lugar", { exact: true }).check();
  await save(page).click();
  await saved(page);
  expect(f.setupAttempts).toHaveLength(1);
  expect(f.getDocument()?.phases).toMatchObject([
    { type: "groups", groups: 3, advance: 2, best: 2, source: null },
    {
      type: "knockout",
      source: { who: "qualified" },
      formats: { "8": "best_of_5", "2": "best_of_7" },
      thirdPlace: true,
    },
  ]);
  const view = await f.getView();
  expect(view.definition.series).toHaveLength(8);
  expect(await fits(page)).toBe(true);
});

test("fase sem continuação não é salva e a correção é oferecida na própria fase", async ({
  page,
}) => {
  const f = await competitionSetupFixture(page, { teams: 12 });
  await openEditor(page);
  await start(page, "Grupos");
  await save(page).click();
  const alert = page.getByRole("alert").filter({ hasText: "Não foi salvo." });
  await expect(alert).toContainText("Grupos");
  await expect(
    page.getByRole("button", { name: /^1\. Grupos\s?, com pendência/ }),
  ).toBeVisible();
  expect(f.setupAttempts).toHaveLength(0);
  await page.getByRole("button", { name: "Adicionar mata-mata" }).click();
  await expect(alert).toHaveCount(0);
  await save(page).click();
  await saved(page);
  expect(f.setupAttempts).toHaveLength(1);
});

test("desfazer, excluir fase e trocar equipes de grupo", async ({ page }) => {
  await competitionSetupFixture(page, { teams: 12 });
  await openEditor(page);
  await model(page, "Grupos e mata-mata");
  const phases = page.getByRole("group", { name: "Fases", exact: true });
  await expect(phases.getByRole("button", { name: /^\d\./ })).toHaveCount(2);
  await phases.getByRole("button", { name: /^2\./ }).click();
  await page.getByRole("button", { name: "Excluir fase", exact: true }).click();
  await expect(phases.getByRole("button", { name: /^\d\./ })).toHaveCount(1);
  await page.getByRole("button", { name: "Desfazer", exact: true }).click();
  await expect(phases.getByRole("button", { name: /^\d\./ })).toHaveCount(2);
  // A escolha é por clique, também com o teclado.
  await page.getByRole("button", { name: /^Lobos$/ }).click();
  await expect(
    page.getByText("Agora clique em quem troca com Lobos."),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Lobos B$/ }).click();
  await expect(
    page.getByText("Lobos e Lobos B trocaram de lugar.", { exact: true }),
  ).toBeVisible();
  const nameField = page.getByRole("textbox", { name: "Nome da fase" });
  await nameField.fill("Primeira fase");
  await expect(
    phases.getByRole("button", { name: "1. Primeira fase" }),
  ).toBeVisible();
  // As letras digitadas são um passo só.
  await page.getByRole("button", { name: "Desfazer", exact: true }).click();
  await expect(phases.getByRole("button", { name: "1. Grupos" })).toBeVisible();
});

test("dupla eliminação e segunda fase são salvas com as equipes por definir", async ({
  page,
}, info) => {
  const f = await competitionSetupFixture(page, { teams: 12 });
  await openEditor(page);
  await model(page, "Dupla eliminação");
  await expect(page.getByText("Chave superior (upper)")).toBeVisible();
  await expect(page.getByText("Chave inferior (lower)")).toBeVisible();
  await scanAccessibility(page, info, "competition-setup-double");
  await save(page).click();
  await saved(page);
  expect((await f.getView()).definition.series).toHaveLength(22);
  await page.getByRole("button", { name: "Modelos", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Modelos prontos" })
    .getByRole("button", { name: "Série Ouro e Série Prata", exact: true })
    .click();
  await save(page).click();
  await saved(page);
  const { groupPhases } = (await f.getView()).definition;
  expect(groupPhases.map((p) => p.groups[0].registrationIds.length)).toEqual([
    12, 0, 0,
  ]);
});

test("formato salvo antes das fases abre convertido, sem alterações pendentes", async ({
  page,
}) => {
  const f = await competitionSetupFixture(page, { teams: 6 });
  f.setDocument({
    ...defaultCompetitionSetup(),
    turns: 2,
    knockoutSize: 4,
    directPerGroup: 4,
    roundFormats: { "2": "best_of_3" },
  });
  await page.goto(path);
  await saved(page);
  await expect(page.getByRole("button", { name: /^1\./ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ida e volta", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^2\./ }).click();
  await expect(
    page.getByRole("combobox", { name: "Final", exact: true }),
  ).toHaveValue("best_of_3");
  const before = (await f.getView()).definition;
  await page
    .getByRole("combobox", { name: "Semifinais", exact: true })
    .selectOption("best_of_3");
  await save(page).click();
  await saved(page);
  // Os identificadores continuam os mesmos: jogos e links já existentes valem.
  const after = (await f.getView()).definition;
  expect(after.groupPhases[0].phaseId).toBe(before.groupPhases[0].phaseId);
  expect(after.groupPhases[0].groups[0].id).toBe(
    before.groupPhases[0].groups[0].id,
  );
  expect(after.series.map((s) => s.id).sort()).toEqual(
    before.series.map((s) => s.id).sort(),
  );
});

test("desenho mostra quem já avançou pelos resultados", async ({ page }) => {
  await competitionSetupFixture(page);
  await openEditor(page);
  await start(page, "Todos contra todos");
  const more = page.getByRole("button", { name: "Aumentar: Passam de fase" });
  await more.click();
  await page.getByRole("button", { name: "Adicionar mata-mata" }).click();
  const drawing = page.getByRole("region", { name: "Desenho do campeonato" });
  await expect(drawing.getByText("1º", { exact: true })).toBeVisible();
  await save(page).click();
  await saved(page);
  await expect(drawing.getByText("1º", { exact: true })).toHaveCount(0);
  await expect(drawing.getByText("Lobos B", { exact: true })).toHaveCount(2);
});

test("alterações continuam na tela depois de visitar outra área", async ({
  page,
}) => {
  await competitionSetupFixture(page, { teams: 4 });
  await openEditor(page);
  await start(page, "Todos contra todos");
  await page.getByRole("button", { name: "Jogos", exact: true }).click();
  await page
    .getByRole("button", { name: "Formato e classificação", exact: true })
    .click();
  await expect(save(page)).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "1. Classificatória" }),
  ).toBeVisible();
});

test("permissão de transferência é salva com o formato", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await openEditor(page);
  await start(page, "Todos contra todos");
  await page.getByText("Transferências de atletas", { exact: true }).click();
  await page
    .getByLabel("Transferências entre equipes", { exact: true })
    .selectOption("allowed");
  await save(page).click();
  await saved(page);
  expect(f.getDocument()).toMatchObject({ transfers: "allowed" });
});

test("repete o mesmo comando quando a resposta se perde", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await openEditor(page);
  await start(page, "Todos contra todos");
  f.loseAck();
  await save(page).click();
  const retry = page.getByRole("button", {
    name: "Repetir envio",
    exact: true,
  });
  await expect(retry).toBeVisible();
  await retry.click();
  await saved(page);
  expect(f.setupAttempts).toHaveLength(2);
  expect(f.setupAttempts[0]).toEqual(f.setupAttempts[1]);
});

test("campo numérico vazio não vira zero nem é salvo", async ({ page }) => {
  const f = await competitionSetupFixture(page);
  await openEditor(page);
  await start(page, "Todos contra todos");
  await page
    .getByText("Regras de classificação", { exact: false })
    .first()
    .click();
  const points = page.getByRole("spinbutton", {
    name: "Pontos por vitória",
    exact: true,
  });
  await points.fill("");
  await page.getByRole("button", { name: "Ida e volta", exact: true }).click();
  await expect(points).toHaveValue("");
  await save(page).click();
  expect(f.setupAttempts).toHaveLength(0);
});

test("formato e opções manuais têm leitura e foco nos tamanhos de aceite", async ({
  page,
  isMobile,
}, info) => {
  const f = await competitionSetupFixture(page, { teams: 12 });
  await openEditor(page);
  await scanAccessibility(page, info, "competition-setup-empty");
  await model(page, "Grupos e mata-mata");
  if (!isMobile) {
    for (const width of [1366, 1920]) {
      await page.setViewportSize({
        width,
        height: width === 1366 ? 768 : 1080,
      });
      await scanAccessibility(page, info, `competition-setup-${width}`);
    }
  } else await scanAccessibility(page, info, "competition-setup-mobile");
  await page
    .getByText("Classificados e cruzamentos manuais", { exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Escolher classificados: Grupos" })
    .check();
  await page
    .getByRole("combobox", { name: "Classificado 1: Grupos", exact: true })
    .fill("Lobos");
  await page.getByRole("option", { name: "Lobos", exact: true }).click();
  await save(page).click();
  await saved(page);
  expect(f.getDocument()?.phases?.[0].manualOrder).toEqual([tid(5)]);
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
  await openEditor(page);
  await start(page, "Todos contra todos");
  await page.getByText("Estrutura livre", { exact: true }).click();
  await page
    .getByRole("button", { name: "Configurar estrutura livre", exact: true })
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

test("meia tela mostra configuração, desenho e classificação sem cliques", async ({
  page,
  isMobile,
}, info) => {
  if (!isMobile) await page.setViewportSize({ width: 936, height: 945 });
  await competitionSetupFixture(page, { teams: 6 });
  await openEditor(page);
  await model(page, "Pontos corridos");
  await save(page).click();
  await saved(page);
  const panel = page.getByRole("group", { name: "Configuração da fase" }),
    drawing = page.getByRole("region", { name: /Desenho/ }),
    standings = page.getByRole("region", { name: "Classificação atual" });
  await expect(standings.getByRole("table").first()).toBeVisible();
  await expect(
    standings.getByRole("columnheader", { name: "Pontos de classificação" }),
  ).toBeVisible();
  // Equipes que ainda não jogaram não pedem desempate.
  await expect(page.getByText("Desempates administrativos")).toHaveCount(0);
  const row = (name: string) => page.locator("summary", { hasText: name });
  await expect(row("Transferências de atletas")).toContainText("Não definido");
  await expect(row("Regras de classificação")).toContainText("Padrão FIBA");
  if (!isMobile) {
    const [a, b, table] = await Promise.all([
      panel.boundingBox(),
      drawing.boundingBox(),
      standings.getByRole("table").first().boundingBox(),
    ]);
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
    expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width - 1);
    expect(table!.y + table!.height).toBeLessThan(945);
  }
  // Salvar continua à vista no fim da página.
  await row("Regras de classificação").click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(
    page.getByRole("button", { name: "Salvo", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  await scanAccessibility(page, info, "competition-setup-half");
});

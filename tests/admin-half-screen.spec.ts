import { chooseAction, setSheetPeriods } from "./fixtures/action-menu";
import { expect, test, type Page } from "@playwright/test";
import { chooseFive, desktopSheetFixture } from "./fixtures/sheet-desktop";
import { tid } from "./fixtures/text-import";

// Half a 1920px screen: the scoresheet photo takes the other half.
const games = `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos`;

async function open(page: Page, width = 936) {
  await page.setViewportSize({ width, height: 945 });
  const fixture = await desktopSheetFixture(page, 12, true);
  for (const side of ["home", "away"] as const)
    fixture.context.sides[side].roster.forEach((entry, i) => {
      entry.federationRegistration = String(204310 + i);
      if (i === 11)
        entry.person.name = "João Pedro de Albuquerque Nascimento Fernandes";
    });
  await page.goto(games);
  await expect(page.locator(".game-list-open")).toBeVisible();
  return fixture;
}
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("lista de jogos: confronto em um só azul abre a súmula, lápis edita", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  const fixture = await open(page);
  fixture.scores.set(tid(80), { home: 62, away: 71 });
  await page.reload();
  const matchup = page.getByRole("button", { name: /^Súmula de .*62 × 71$/ });
  await expect(matchup).toBeVisible();
  const styles = await matchup.evaluate((button) =>
    [button, button.querySelector(".game-list-score")!].map((element) => {
      const { color, fontWeight } = getComputedStyle(element);
      return `${color} ${fontWeight}`;
    }),
  );
  expect(new Set(styles).size).toBe(1);
  expect(styles[0]).toMatch(/ 400$/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: /^Editar jogo/ }).click();
  const dialog = page.getByRole("dialog", { name: "Editar jogo" });
  await expect(dialog.getByLabel("Inscrição mandante")).toBeFocused();
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Voltar à lista de jogos" }).click();
  await matchup.click();
  await expect(
    page.getByRole("group", { name: "Navegação da súmula" }),
  ).toBeVisible();
  await expect(page.locator(".competition-context-header")).toBeHidden();
});

test("salvar e abrir a súmula em um clique", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await open(page);
  await page.getByRole("button", { name: /^Editar jogo/ }).click();
  const dialog = page.getByRole("dialog", { name: "Editar jogo" });
  await expect(
    dialog.getByRole("button", { name: "Abrir súmula", exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("Número do jogo").fill("10");
  await dialog.getByRole("button", { name: "Salvar e abrir súmula" }).click();
  await expect(page.locator(".sheet-game-summary")).toContainText("Jogo 10");
});

test("preparação em meia tela: equipes lado a lado com o registro", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await open(page);
  await page.locator(".game-list-open").click();
  const cards = page.locator(".sheet-team-card");
  await expect(cards.nth(1)).toBeVisible();
  const [a, b] = await Promise.all([
    cards.nth(0).boundingBox(),
    cards.nth(1).boundingBox(),
  ]);
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
  expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width);
  const registrations = page.locator(".sheet-athlete-reg");
  await expect(registrations).toHaveCount(24);
  // The long name is shortened; the registration is whole and inside its cell.
  const fits = await registrations.evaluateAll((spans) =>
    spans.every((span) => {
      const cell = span.closest("td")!.getBoundingClientRect();
      const box = span.getBoundingClientRect();
      return (
        /^\d{6}$/.test(span.textContent ?? "") &&
        box.left >= cell.left &&
        box.right <= cell.right &&
        span.scrollWidth <= Math.ceil(box.width)
      );
    }),
  );
  expect(fits).toBe(true);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await chooseFive(page);
  await page
    .getByRole("button", { name: "Concluir preparação e lançar ações" })
    .click();
  const tables = page.locator(".sheet-live-table");
  await expect(tables.nth(1)).toBeVisible();
  const last = await tables.nth(1).boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(945);
  const row = await page
    .locator(".sheet-input .competition-fields > *")
    .evaluateAll(
      (items) =>
        new Set(items.map((i) => Math.round(i.getBoundingClientRect().bottom)))
          .size,
    );
  expect(row).toBe(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await setSheetPeriods(page, "5");
  await expect(page.getByLabel("Quarto ou prorrogação")).toContainText("PR");
});

test("jogos no celular: duas linhas por jogo e filtros no menu", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "mobile");
  await open(page, 390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const list = page.getByRole("region", { name: "Tabela de jogos" });
  expect(
    await list.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(0);
  const filters = page.getByRole("group", { name: "Filtros dos jogos" });
  await expect(
    filters.getByRole("combobox", {
      name: "Situação",
      exact: true,
      includeHidden: true,
    }),
  ).toBeHidden();
  await chooseAction(page, "Filtrar e ordenar");
  await expect(
    filters.getByRole("combobox", { name: "Situação", exact: true }),
  ).toBeVisible();
  await expect(filters.getByLabel("Ordenar por")).toBeVisible();
});

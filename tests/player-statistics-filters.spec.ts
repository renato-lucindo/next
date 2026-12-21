import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";
import { teamProfileBrowserFixture } from "./fixtures/team-profile";

// Painel "Filtrar" solicitado em 21/12/2026: um só lugar para Fase, Equipes,
// Jogos (titular/banco), Mínimo de jogos e Condições, com etiquetas removíveis.
test("Saindo do banco recalcula a tabela e vira etiqueta removível", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table.locator("tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  await page
    .getByRole("radio", { name: "Saindo do banco", exact: true })
    .check();
  await expect(page).toHaveURL(/role=bench/);
  const games = table.locator('tbody td[data-public-metric="games"]');
  await expect(games.first()).toBeVisible();
  for (const text of await games.allTextContents())
    expect(text).toMatch(/^\d+\/0$/);
  const chip = page.getByRole("button", {
    name: "Remover filtro Saindo do banco",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Filtrar (1)" })).toBeFocused();
  await chip.click();
  await expect(page).not.toHaveURL(/role=/);
  await expect(chip).toHaveCount(0);
});

test("condição por métrica funciona em disputa só com súmula", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table.locator("tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  const panel = page.getByRole("group", { name: "Filtros" });
  await panel
    .getByRole("combobox", { name: "Métrica" })
    .selectOption({ label: "PTS · Pontos" });
  await panel.getByRole("combobox", { name: "Condição" }).selectOption(">=");
  await panel.getByRole("textbox", { name: "Valor" }).fill("4");
  await panel.getByRole("button", { name: "Adicionar" }).click();
  await expect(page).toHaveURL(/filters=points%3A%3E%3D%3A4/);
  await expect(
    page.getByRole("button", { name: "Remover filtro PTS ≥ 4" }),
  ).toBeVisible();
  for (const text of await table
    .locator('tbody td[data-public-metric="points"]')
    .allTextContents())
    expect(Number(text.replace(",", "."))).toBeGreaterThanOrEqual(4);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Limpar todos" }).click();
  await expect(page).not.toHaveURL(/filters=/);
});

test("Filtrar e Colunas não ficam abertos ao mesmo tempo; painel sem violações de acessibilidade", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await expect(
    page.locator(".statistics-table tbody tr").first(),
  ).toBeVisible();
  const filter = page.getByRole("button", { name: /^Filtrar/ }),
    columns = page.getByRole("button", { name: /^Colunas/ });
  await filter.click();
  await expect(page.getByRole("group", { name: "Filtros" })).toBeVisible();
  await columns.click();
  await expect(page.getByRole("group", { name: "Filtros" })).toHaveCount(0);
  await filter.click();
  await expect(columns).toHaveAttribute("aria-expanded", "false");
  for (const section of ["Fase", "Equipes", "Jogos", "Condições"])
    await expect(
      page.getByRole("group", { name: new RegExp(`^${section}`) }),
    ).toBeVisible();
  await expect(page.getByLabel("Mínimo de jogos")).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .include("#filter-panel-popup")
    .analyze();
  expect(axe.violations).toEqual([]);
  const box = await page.locator("#filter-panel-popup").boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
});

test("opções do painel mantêm marcador compacto e rótulo em uma linha", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  const panel = page.getByRole("group", { name: "Filtros" });
  const choices = await panel
    .locator(".filter-panel-choices label")
    .evaluateAll((labels) =>
      labels.map((l) => {
        const input = l.querySelector("input")!.getBoundingClientRect();
        return {
          text: l.textContent,
          input: [input.width, input.height],
          height: l.getBoundingClientRect().height,
        };
      }),
    );
  expect(choices.length).toBeGreaterThanOrEqual(3);
  for (const c of choices) {
    // The site-wide 100%-wide text input rule must not reach radios.
    expect(c.input[0], c.text!).toBeLessThanOrEqual(24);
    expect(c.input[1], c.text!).toBeLessThanOrEqual(24);
    expect(c.height, c.text!).toBeLessThan(48);
  }
});

test("J/T não é condição: o mínimo de jogos já cobre esse recorte", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  const metric = page
    .getByRole("group", { name: "Filtros" })
    .getByRole("combobox", { name: "Métrica" });
  await expect(metric.locator('option[value="points"]')).toHaveCount(1);
  await expect(metric.locator('option[value="games"]')).toHaveCount(0);
  const team = await teamProfileBrowserFixture(page);
  await page.goto(team.url + "&secao=jogadores");
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  await expect(
    page
      .getByRole("group", { name: "Filtros" })
      .getByRole("combobox", { name: "Métrica" })
      .locator('option[value="games"]'),
  ).toHaveCount(0);
});

test("painel cabe no celular de 390px com texto em 200%", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await page.addStyleTag({ content: "html {font-size:200%}" });
  await page.getByRole("button", { name: /^Filtrar/ }).click();
  const panel = page.getByRole("group", { name: "Filtros" });
  const escaped = await panel.evaluate((popup) => {
    const box = popup.getBoundingClientRect();
    return [...popup.querySelectorAll("input, select, button")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(
        ({ r }) =>
          r.width < 24 || r.left < box.left - 1 || r.right > box.right + 1,
      )
      .map(
        ({ el, r }) =>
          `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent} ${Math.round(r.left)}-${Math.round(r.right)}`,
      );
  });
  expect(escaped).toEqual([]);
  expect(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(
    true,
  );
});

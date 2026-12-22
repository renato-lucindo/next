import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";
import { teamProfileBrowserFixture } from "./fixtures/team-profile";

// Painel "Filtros" (21/12/2026): um botão discreto que abre Jogos (titular/banco),
// Fase, Equipes, Mínimo de jogos e Condições, com etiquetas removíveis.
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
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page
    .getByRole("combobox", { name: "Jogos" })
    .selectOption({ label: "Saindo do banco" });
  await expect(page).toHaveURL(/role=bench/);
  const games = table.locator('tbody td[data-public-metric="games"]');
  await expect(games.first()).toBeVisible();
  for (const text of await games.allTextContents())
    expect(text).toMatch(/^\d+\/0$/);
  const chip = page.getByRole("button", {
    name: "Remover filtro Saindo do banco",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Filtros · 1" })).toBeFocused();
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
  await page.getByRole("button", { name: /^Filtros/ }).click();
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
  const filter = page.getByRole("button", { name: /^Filtros/ }),
    columns = page.getByRole("button", { name: /^Colunas/ });
  await filter.click();
  await expect(page.getByRole("group", { name: "Filtros" })).toBeVisible();
  await columns.click();
  await expect(page.getByRole("group", { name: "Filtros" })).toHaveCount(0);
  await filter.click();
  await expect(columns).toHaveAttribute("aria-expanded", "false");
  for (const field of ["Jogos", "Fase"])
    await expect(page.getByRole("combobox", { name: field })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Equipes/ })).toBeVisible();
  await expect(page.getByRole("group", { name: /^Condições/ })).toBeVisible();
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

test("Equipes ficam recolhidas até abrir o campo e o painel é curto", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  const panel = page.getByRole("group", { name: "Filtros" });
  // Nada de botões de rádio: cada opção vive num campo de seleção.
  await expect(panel.getByRole("radio")).toHaveCount(0);
  await expect(panel.locator("input[data-team]")).toHaveCount(0);
  const field = panel.getByRole("button", { name: /^Equipes/ });
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(field).toContainText(/^\d+ de \d+/);
  expect((await panel.boundingBox())!.height).toBeLessThan(460);
  await field.click();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  await expect(panel.locator("input[data-team]").first()).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Selecionar todas as equipes" }),
  ).toBeVisible();
  await field.click();
  await expect(panel.locator("input[data-team]")).toHaveCount(0);
});

test("botão Filtros é discreto fechado e azul com contador e etiqueta quando há filtro", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  const toggle = page.getByRole("button", { name: /^Filtros/ });
  await expect(toggle).toHaveText("Filtros");
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  const idle = await toggle.evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.color, css.backgroundColor];
  });
  await toggle.click();
  await page
    .getByRole("combobox", { name: "Jogos" })
    .selectOption({ label: "Saindo do banco" });
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveText("Filtros · 1");
  const active = await toggle.evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.color, css.backgroundColor];
  });
  expect(active).not.toEqual(idle);
  const chips = page.getByRole("list", { name: "Filtros ativos" });
  await expect(chips.getByRole("listitem")).toHaveText(["Saindo do banco×"]);
  await expect(page.getByText("Filtros:", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Limpar todos" }).click();
  await expect(toggle).toHaveText("Filtros");
  await expect(chips).toHaveCount(0);
});

test("J/T não é condição: o mínimo de jogos já cobre esse recorte", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  const metric = page
    .getByRole("group", { name: "Filtros" })
    .getByRole("combobox", { name: "Métrica" });
  await expect(metric.locator('option[value="points"]')).toHaveCount(1);
  await expect(metric.locator('option[value="games"]')).toHaveCount(0);
  const team = await teamProfileBrowserFixture(page);
  await page.goto(team.url + "&secao=jogadores");
  await page.getByRole("button", { name: /^Filtros/ }).click();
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
  await page.getByRole("button", { name: /^Filtros/ }).click();
  const panel = page.getByRole("group", { name: "Filtros" });
  const escaped = () =>
    panel.evaluate((popup) => {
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
  expect(await escaped()).toEqual([]);
  await panel.getByRole("button", { name: /^Equipes/ }).click();
  expect(await escaped()).toEqual([]);
  expect(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(
    true,
  );
});

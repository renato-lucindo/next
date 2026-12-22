import { expect, test, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";
import { teamPublicFixture } from "./fixtures/team-public-browser";
import { teamProfileBrowserFixture } from "./fixtures/team-profile";
import {
  addFilterCondition,
  closeFilters,
  openFilters,
} from "./fixtures/filter-panel";

// Painel "Filtros" (21/12/2026): um botão discreto que abre Jogos (titular/banco),
// Fase, Equipes e Condições, com etiquetas removíveis.
test("Vindo do banco recalcula a tabela e vira etiqueta removível", async ({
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
    .selectOption({ label: "Vindo do banco" });
  await expect(page).toHaveURL(/role=bench/);
  const games = table.locator('tbody td[data-public-metric="games"]');
  await expect(games.first()).toBeVisible();
  for (const text of await games.allTextContents())
    expect(text).toMatch(/^\d+\/0$/);
  const chip = page.getByRole("button", {
    name: "Remover filtro Vindo do banco",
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
  await panel.getByRole("button", { name: "Adicionar condição" }).click();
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
  await expect(page.getByLabel("Mínimo de jogos")).toHaveCount(0);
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
  expect((await panel.boundingBox())!.height).toBeLessThan(250);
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
    .selectOption({ label: "Vindo do banco" });
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveText("Filtros · 1");
  const active = await toggle.evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.color, css.backgroundColor];
  });
  expect(active).not.toEqual(idle);
  const chips = page.getByRole("list", { name: "Filtros ativos" });
  await expect(chips.getByRole("listitem")).toHaveText(["Vindo do banco×"]);
  await expect(page.getByText("Filtros:", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Limpar todos" }).click();
  await expect(toggle).toHaveText("Filtros");
  await expect(chips).toHaveCount(0);
});

test("jogos é uma condição como as outras, sem campo próprio de mínimo", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  const rows = page.locator(".statistics-table tbody tr");
  await expect(rows.first()).toBeVisible();
  await addFilterCondition(page, "J · Jogos", ">=", "99");
  await expect(page).toHaveURL(/filters=games%3A%3E%3D%3A99/);
  await expect(rows).toHaveCount(0);
  await closeFilters(page);
  await page.getByRole("button", { name: "Remover filtro J ≥ 99" }).click();
  await expect(rows.first()).toBeVisible();
  const team = await teamProfileBrowserFixture(page);
  await page.goto(team.url + "&secao=jogadores");
  const panel = await openFilters(page);
  await expect(panel.getByLabel("Mínimo de jogos")).toHaveCount(0);
  await expect(
    panel
      .getByRole("combobox", { name: "Métrica" })
      .locator('option[value="games"]'),
  ).toHaveText("J · Jogos");
});

for (const screen of ["atletas", "equipes", "jogadores da equipe"] as const)
  test(`botões, painel e etiquetas acompanham a fonte da tabela: ${screen}`, async ({
    page,
  }) => {
    const url =
      screen === "atletas"
        ? (await statisticsBrowserFixture(page)).url
        : screen === "equipes"
          ? (await teamPublicFixture(page)).listUrl
          : (await teamProfileBrowserFixture(page)).url + "&secao=jogadores";
    await page.goto(url);
    const mobile = page.viewportSize()!.width <= 600;
    const height = mobile ? 36 : 32;
    // 14px no computador desde 22/12/2026, junto com a fonte da tabela.
    const type = mobile ? 13 : 14;
    const box = (l: Locator) =>
      l.evaluate((e) => [
        Math.round(e.getBoundingClientRect().height),
        parseFloat(getComputedStyle(e).fontSize),
      ]);
    const toggle = page.getByRole("button", { name: /^Filtros/ });
    await expect(toggle).toBeVisible();
    expect(await box(toggle)).toEqual([height, type]);
    if (screen !== "equipes")
      expect(await box(page.getByRole("button", { name: /^Colunas/ }))).toEqual(
        [height, type],
      );
    if (screen === "equipes" && mobile)
      expect(await box(page.getByRole("combobox", { name: "Modo" }))).toEqual([
        height,
        16,
      ]);
    else {
      const total = page.getByRole("button", { name: "Total", exact: true });
      expect((await box(total))[1]).toBe(type);
      const group = await box(total.locator("xpath=.."));
      expect(Math.abs(group[0] - height)).toBeLessThanOrEqual(1);
    }
    const panel = await openFilters(page);
    const fields = ["Fase", "Métrica", "Condição"];
    for (const name of fields) {
      const select = panel.getByRole("combobox", { name });
      // iOS amplia a página ao focar um campo com menos de 16px: o select
      // nativo guarda 16px e o texto visível segue os botões.
      expect(await box(select), name).toEqual([height, 16]);
      expect(
        (await box(select.locator("xpath=preceding-sibling::span")))[1],
      ).toBe(type);
    }
    // Rótulo e campo na mesma linha.
    expect((await box(panel.locator(".filter-panel-row").first()))[0]).toBe(
      height,
    );
    expect(await box(panel.getByRole("textbox", { name: "Valor" }))).toEqual([
      height,
      mobile ? 16 : type,
    ]);
    await addFilterCondition(page, /^PTS ·/, ">=", "0");
    const [chipHeight, chipFont] = await box(
      page
        .getByRole("list", { name: "Filtros ativos" })
        .getByRole("listitem")
        .first(),
    );
    expect(chipHeight).toBeLessThanOrEqual(28);
    expect(chipFont).toBe(12);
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

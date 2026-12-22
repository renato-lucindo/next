import type { Page } from "@playwright/test";

/** Opens the shared "Filtros" panel (idempotent) and returns it. */
export async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Filtros/ });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  return page.getByRole("group", { name: "Filtros" });
}
export async function closeFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Filtros/ });
  if ((await toggle.getAttribute("aria-expanded")) === "true")
    await toggle.click();
}
/** Adds one metric condition through the panel editor. */
export async function addFilterCondition(
  page: Page,
  metricLabel: string | RegExp,
  operator: ">=" | ">" | "<=" | "<" | "=",
  value: string,
) {
  const panel = await openFilters(page);
  const metric = panel.getByRole("combobox", { name: "Métrica" });
  const option = await metric
    .locator("option")
    .filter({ hasText: metricLabel })
    .first()
    .getAttribute("value");
  await metric.selectOption(option!);
  await panel
    .getByRole("combobox", { name: "Condição" })
    .selectOption(operator);
  await panel.getByRole("textbox", { name: "Valor" }).fill(value);
  await panel.getByRole("button", { name: "Adicionar condição" }).click();
}
export async function chooseScope(
  page: Page,
  label: "Fase regular" | "Eliminatórias" | "Todas as fases",
) {
  const panel = await openFilters(page);
  await panel.getByRole("combobox", { name: "Fase" }).selectOption({ label });
}
export async function chooseRole(
  page: Page,
  label: "Todos" | "Como titular" | "Vindo do banco",
) {
  const panel = await openFilters(page);
  await panel.getByRole("combobox", { name: "Jogos" }).selectOption({ label });
}
/** Opens the Equipes field (idempotent); its checkboxes only exist while open. */
export async function openTeams(page: Page) {
  const panel = await openFilters(page);
  const field = panel.getByRole("button", { name: /^Equipes/ });
  if ((await field.getAttribute("aria-expanded")) !== "true")
    await field.click();
  return panel;
}
/** Turns on the optional Equipe column, hidden by default on phones. */
export async function showTeamColumn(page: Page) {
  const picker = page.getByRole("button", { name: /^Colunas/ });
  await picker.click();
  await page.getByRole("checkbox", { name: "Equipe", exact: true }).check();
  await picker.click();
}

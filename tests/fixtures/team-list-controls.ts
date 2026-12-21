import { expect, type Page } from "@playwright/test";
import { closeFilters, openFilters } from "./filter-panel";

export const compactTeams = (page: Page) =>
  page.locator(".team-list-mobile-controls");

export async function teamMode(
  page: Page,
  mode: "total" | "per-game",
  keyboard = false,
) {
  const select = compactTeams(page).getByRole("combobox", {
    name: "Modo",
    exact: true,
  });
  if (await select.count()) {
    await select.focus();
    if (keyboard) {
      // Native type-ahead changes the choice without opening an OS menu on macOS.
      await select.press(mode === "total" ? "t" : "p");
    } else await select.selectOption(mode);
    await expect(select).toHaveValue(mode);
    if (keyboard) await expect(select).toBeFocused();
  } else {
    const button = page.getByRole("button", {
      name: mode === "total" ? "Total" : "Por jogo",
      exact: true,
    });
    if (keyboard) {
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toBeFocused();
    } else await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
}

export async function expectTeamMode(page: Page, mode: "total" | "per-game") {
  const select = compactTeams(page).getByRole("combobox", {
    name: "Modo",
    exact: true,
  });
  if (await select.count()) await expect(select).toHaveValue(mode);
  else
    await expect(
      page.getByRole("button", {
        name: mode === "total" ? "Total" : "Por jogo",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
}

// Fase and Equipes live in the shared "Filtrar" panel since 21/12/2026.
export async function teamPhase(
  page: Page,
  scope: "all" | "regular" | "playoffs",
) {
  const panel = await openFilters(page);
  await panel
    .getByRole("radio", {
      name: {
        all: "Todas as fases",
        regular: "Fase regular",
        playoffs: "Eliminatórias",
      }[scope],
      exact: true,
    })
    .check();
  await closeFilters(page);
}

export async function teamOptions(page: Page, count: number) {
  const panel = await openFilters(page);
  await expect(panel.locator("input[data-team]")).toHaveCount(count);
  await closeFilters(page);
}

export async function noTeams(page: Page) {
  const panel = await openFilters(page);
  await panel
    .getByRole("button", { name: "Não selecionar nenhuma equipe", exact: true })
    .click();
  await closeFilters(page);
}

export async function selectTeam(page: Page, name: string) {
  const panel = await openFilters(page);
  await panel.getByRole("checkbox", { name, exact: true }).check();
  await closeFilters(page);
}

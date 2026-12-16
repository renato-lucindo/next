import { expect, type Page } from "@playwright/test";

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

export async function teamPhase(
  page: Page,
  scope: "all" | "regular" | "playoffs",
) {
  const select = compactTeams(page).getByRole("combobox", {
    name: "Fase",
    exact: true,
  });
  if (await select.count()) await select.selectOption(scope);
  else
    await page
      .getByRole("button", {
        name: {
          all: "Todos",
          regular: "Fase regular",
          playoffs: "Eliminatórias",
        }[scope],
        exact: true,
      })
      .click();
}

export async function teamOptions(page: Page, count: number) {
  const select = compactTeams(page).getByRole("listbox", {
    name: "Equipe",
    exact: true,
  });
  if (await select.count())
    await expect(
      select.locator('option:not([value="all"]):not([value="none"])'),
    ).toHaveCount(count);
  else {
    await page.locator("#team-filter-toggle").click();
    await expect(page.getByRole("checkbox")).toHaveCount(count);
  }
}

export async function noTeams(page: Page) {
  const select = compactTeams(page).getByRole("listbox", {
    name: "Equipe",
    exact: true,
  });
  if (await select.count()) await select.selectOption("none");
  else {
    const button = page.getByRole("button", {
      name: "Não selecionar nenhuma equipe",
      exact: true,
    });
    if (!(await button.isVisible()))
      await page.locator("#team-filter-toggle").click();
    await button.click();
  }
}

export async function selectTeam(page: Page, name: string) {
  const select = compactTeams(page).getByRole("listbox", {
    name: "Equipe",
    exact: true,
  });
  if (await select.count()) await select.selectOption({ label: name });
  else await page.getByRole("checkbox", { name, exact: true }).check();
}

import type { Locator, Page } from "@playwright/test";

const sheetActions =
  /^(?:Editar jogo|Revisar preparação|Períodos|Visualizar súmula \(PDF\)|Recarregar súmula)$/u;
const gameActions = /^(?:Importar PDFs|Filtrar e ordenar|Ocultar filtros)$/u;

/** The button whose menu holds this action. */
export function menuTrigger(page: Page, action: string): Locator {
  const athlete =
    /^(?:Perfil público de|Transferir ou retornar|Retornar ou transferir|Encerrar vínculo de) (.+)$/u.exec(
      action,
    )?.[1];
  const name = athlete
    ? `Mais ações de ${athlete}`
    : sheetActions.test(action)
      ? "Mais ações da súmula"
      : gameActions.test(action)
        ? "Mais ações dos jogos"
        : /^(Adicionar inscrição|Importar equipe e elenco)$/u.test(action)
          ? "Adicionar equipe"
          : /^Mais ações da equipe /u;
  return page.getByRole("button", { name, exact: true });
}
export async function chooseAction(page: Page, action: string) {
  await menuTrigger(page, action).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}
export async function setSheetPeriods(page: Page, periods: string) {
  await chooseAction(page, "Períodos");
  await page
    .getByRole("dialog", { name: "Períodos da súmula", exact: true })
    .getByLabel("Períodos da súmula")
    .selectOption(periods);
  await page.keyboard.press("Escape");
}

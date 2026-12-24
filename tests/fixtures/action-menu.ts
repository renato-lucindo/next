import type { Locator, Page } from "@playwright/test";

/** The button whose menu holds this action of Equipes e elencos. */
export function menuTrigger(page: Page, action: string): Locator {
  const athlete =
    /^(?:Perfil público de|Transferir ou retornar|Retornar ou transferir|Encerrar vínculo de) (.+)$/u.exec(
      action,
    )?.[1];
  const name = athlete
    ? `Mais ações de ${athlete}`
    : /^(Adicionar inscrição|Importar equipe e elenco)$/u.test(action)
      ? "Adicionar equipe"
      : /^Mais ações da equipe /u;
  return page.getByRole("button", { name, exact: true });
}
export async function chooseAction(page: Page, action: string) {
  await menuTrigger(page, action).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

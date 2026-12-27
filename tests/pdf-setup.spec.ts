import { expect, test } from "@playwright/test";
import { scanAccessibility as scan } from "./fixtures/accessibility";
import { pdfFixture, pdfPath } from "./fixtures/pdf";
import { tid } from "./fixtures/text-import";

const url = `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos/pdfs`;
test("cria jogo, equipes e atletas pela revisão, com a compatibilidade dos nomes", async ({
  page,
}, info) => {
  const f = await pdfFixture(page);
  f.people.push({
    id: tid(801),
    name: "João Vitor Martins",
    sex: "female",
    federationRegistration: "112491",
    entry: null,
    contexts: ["IVV/Cetaf A · Sub-22"],
  });
  f.pdfSetupUncertain();
  await page.goto(url);
  await page
    .getByLabel("Selecionar PDFs", { exact: true })
    .setInputFiles(pdfPath);
  await page
    .getByRole("button", { name: "Revisar Boxscore-site.pdf", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "Criar o que falta" });
  await expect(
    panel.getByLabel("Equipe no sistema de Instituto Viva Vida"),
  ).toHaveValue(`team:${tid(700)}`);
  await panel
    .getByLabel("Equipe no sistema de Saldanha da Gama")
    .selectOption("new");
  await expect(panel.getByLabel("Data do jogo")).toHaveValue("2026-05-13");
  const create = panel.getByRole("button", { name: "Criar e associar" });
  await expect(create).toBeDisabled();
  const player = panel.getByLabel("Cadastro de J. Martins, camisa 12");
  await expect(player).toHaveValue("");
  await expect(player.locator(`option[value="person:${tid(801)}"]`)).toHaveText(
    /^\d+% · João Vitor Martins · IVV\/Cetaf A · Sub-22 · reg\. 112491$/,
  );
  await panel
    .getByRole("button", { name: /^Usar João Vitor Martins \(\d+%\)$/ })
    .click();
  await expect(player).toHaveValue(`person:${tid(801)}`);
  await expect(panel.getByText(/^\d+% compatível$/)).toBeVisible();
  // The Site format abbreviates names, so a new athlete needs the full one.
  const zini = panel.getByLabel("Cadastro de A. Albuquerque Zini, camisa 10");
  await zini.selectOption("new");
  await expect(
    panel.getByText("O PDF abreviou o nome. Escreva o nome completo."),
  ).toBeVisible();
  await panel
    .getByLabel("Nome do atleta novo, camisa 10 de Saldanha da Gama")
    .fill("Arthur Albuquerque Zini");
  await scan(page, info, "admin-pdf-setup");
  for (const select of await panel
    .getByRole("combobox", { name: /^Cadastro de/ })
    .all())
    if ((await select.inputValue()) === "") await select.selectOption("skip");
  await expect(panel.getByRole("status")).toHaveText(
    "Será criado: 1 jogo, 1 equipe nova, 2 equipes inscritas, 1 atleta novo, 1 atleta já cadastrado entra no elenco.",
  );
  await create.click();
  await panel.getByRole("button", { name: "Repetir criação" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Criado a partir do PDF" }),
  ).toBeVisible();
  expect(f.setups).toHaveLength(2);
  expect(f.setups[1]).toEqual(f.setups[0]);
  expect(f.setups[0].persons.map((p) => p.person.name)).toEqual([
    "Arthur Albuquerque Zini",
  ]);
  expect(f.setups[0].game!.game).toMatchObject({
    date: "2026-05-13",
    time: "20:30",
    stageKind: "round_robin",
  });
});
for (const width of [390, 936])
  test(`criação pelo PDF cabe em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await pdfFixture(page);
    await page.goto(url);
    await page
      .getByLabel("Selecionar PDFs", { exact: true })
      .setInputFiles(pdfPath);
    await page
      .getByRole("button", { name: "Revisar Boxscore-site.pdf", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Criar o que falta" });
    await expect(panel.getByLabel("Jogo no sistema")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (process.env.SHOTS)
      await panel.screenshot({
        path: `${process.env.SHOTS}/setup-${width}.png`,
      });
  });

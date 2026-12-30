import { expect, test, type Page } from "@playwright/test";
import { scanAccessibility as scan } from "./fixtures/accessibility";
import { fibaPath, pdfPath, registeredPdfFixture } from "./fixtures/pdf";
import { tid } from "./fixtures/text-import";

const url = `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos/pdfs`;
async function enable(page: Page) {
  await page.route("**/foundation.html", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        "<head>",
        '<head><meta name="bb-flexible-competition" content="true">',
      ),
    });
  });
}
async function open(page: Page, path = fibaPath) {
  await enable(page);
  await page.goto(url);
  await page.getByLabel("Selecionar PDFs", { exact: true }).setInputFiles(path);
  return page.getByRole("region", { name: "Importação do PDF" });
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({
      path: `${process.env.SHOTS}/${name}.png`,
      fullPage: true,
    });
};

test("com tudo cadastrado, o PDF abre direto na prévia e publica em um clique", async ({
  page,
}, info) => {
  const f = await registeredPdfFixture(page);
  const panel = await open(page);
  await expect(
    panel.getByRole("heading", { name: "Prévia do jogo" }),
  ).toBeFocused();
  const { teams } = f.parsed;
  await expect(
    panel.getByRole("region", { name: "Parciais e placar final" }),
  ).toContainText(teams[0].name);
  await expect(panel.getByRole("combobox")).toHaveCount(0);
  await expect(panel.locator(".pdf-preview a[href]")).toHaveCount(0);
  await expect(panel.getByLabel("Avisos antes de publicar")).toContainText(
    "Técnico não informado no PDF",
  );
  await scan(page, info, "admin-pdf-import-preview");
  await shot(page, `previa-${info.project.name}`);
  f.answerConfirm(503, "Sem resposta.");
  await panel.getByRole("button", { name: "Confirmar e publicar" }).click();
  await panel.getByRole("button", { name: "Repetir publicação" }).click();
  await expect(
    panel.getByRole("heading", { name: "Resultado publicado" }),
  ).toBeVisible();
  expect(f.confirms).toHaveLength(2);
  expect(f.confirms[1]).toEqual(f.confirms[0]);
  const { setup, publication } = f.confirms[0];
  expect(setup).toMatchObject({ persons: [], entries: [], game: null });
  expect(publication.gameId).toBe(tid(8));
  expect(
    publication.supplement.rows.filter((r) => r.starter && r.played),
  ).toHaveLength(10);
  expect(publication.supplement.rows.filter((r) => r.captain)).toHaveLength(2);
  expect(publication.supplement.staff.home).toEqual({
    coachStaffEntryId: null,
    assistantStaffEntryId: null,
    coachUnknown: true,
  });
  await panel.getByRole("button", { name: "Voltar aos PDFs" }).click();
  await expect(page.getByText(/· Publicado$/)).toBeVisible();
});

test("só pergunta pelos atletas em dúvida e permite editar antes de publicar", async ({
  page,
}, info) => {
  const f = await registeredPdfFixture(page),
    unknown = f.people.pop()!,
    similar = f.people[0],
    original = similar.name;
  similar.name = `${original.split(" ")[0]} ${original.split(" ").at(-1)}`;
  similar.entry!.jersey = null;
  const panel = await open(page);
  await expect(
    panel.getByRole("heading", { name: "Conferir atletas" }),
  ).toBeFocused();
  const rows = panel.getByRole("combobox", { name: /^Cadastro de/ });
  await expect(rows).toHaveCount(2);
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  await expect(panel.getByLabel(`Nome do atleta novo, camisa`)).toHaveValue(
    unknown.name,
  );
  const preview = panel.getByRole("button", { name: "Ver prévia do jogo" });
  await expect(preview).toBeDisabled();
  await scan(page, info, "admin-pdf-import-check");
  await shot(page, `conferencia-${info.project.name}`);
  await panel
    .getByRole("button", { name: new RegExp(`^Usar ${similar.name}`) })
    .click();
  await preview.click();
  const notes = panel.getByLabel("Avisos antes de publicar");
  await expect(notes).toContainText("Será criado junto: 1 atleta novo.");
  await expect(notes).toContainText(`${original} → ${similar.name}`);

  await panel.getByRole("button", { name: "Editar", exact: true }).click();
  const home = f.parsed.teams[0];
  await panel
    .getByLabel(`Técnico de ${home.name}`, { exact: true })
    .selectOption(tid(900));
  const other = home.players.findIndex((p) => p.starter && !p.captain);
  await panel
    .getByLabel(
      `Capitão: ${home.players[other].name}, camisa ${home.players[other].jerseyNumber}`,
      { exact: true },
    )
    .check();
  const starter = panel.getByLabel(
    `Titular: ${home.players[other].name}, camisa ${home.players[other].jerseyNumber}`,
    { exact: true },
  );
  await starter.uncheck();
  await expect(preview).toBeDisabled();
  await expect(
    panel.getByText(`${home.name}: marque 5 titulares (4 agora).`),
  ).toBeVisible();
  await starter.check();
  await scan(page, info, "admin-pdf-import-edit");
  await shot(page, `edicao-${info.project.name}`);
  await preview.click();
  await expect(panel.locator(".pdf-preview")).toContainText("Técnica Ana");
  f.answerConfirm(409, "Os dados mudaram. Confira novamente.");
  await panel.getByRole("button", { name: "Confirmar e publicar" }).click();
  await expect(panel.getByRole("alert")).toHaveText(
    "Os dados mudaram. Confira novamente.",
  );
  // The choices are still there after comparing again.
  await preview.click();
  await expect(panel.locator(".pdf-preview")).toContainText("Técnica Ana");
  await panel.getByRole("button", { name: "Confirmar e publicar" }).click();
  await expect(
    panel.getByRole("heading", { name: "Resultado publicado" }),
  ).toBeVisible();
  const { setup, publication } = f.confirms.at(-1)!;
  expect(setup.persons.map((p) => p.person.name)).toEqual([unknown.name]);
  expect(publication.supplement.staff.home).toEqual({
    coachStaffEntryId: tid(900),
    assistantStaffEntryId: null,
  });
  expect(
    publication.supplement.rows.find((r) => r.sourceSide === 0 && r.captain)!
      .sourceIndex,
  ).toBe(other);
});

test("vários PDFs ficam na lista e seguem um após o outro", async ({
  page,
}) => {
  const f = await registeredPdfFixture(page);
  await enable(page);
  await page.goto(url);
  await page
    .getByLabel("Selecionar PDFs", { exact: true })
    .setInputFiles([fibaPath, pdfPath]);
  await expect(page.getByText("Arquivo lido.").first()).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Importação do PDF" }),
  ).toHaveCount(0);
  const { teams } = f.parsed;
  await expect(
    page
      .getByText(
        `${teams[0].name} ${teams[0].score} × ${teams[1].score} ${teams[1].name} · Falta conferir`,
      )
      .first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /^Conferir / })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Prévia do jogo" }),
  ).toBeVisible();
});

for (const width of [390, 936])
  test(`importação do PDF cabe em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await registeredPdfFixture(page);
    const panel = await open(page);
    const fits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
    await expect(
      panel.getByRole("button", { name: "Confirmar e publicar" }),
    ).toBeInViewport();
    expect(await fits()).toBe(true);
    await shot(page, `previa-${width}`);
    await panel.getByRole("button", { name: "Editar", exact: true }).click();
    await expect(panel.getByLabel("Jogo no sistema")).toBeVisible();
    expect(await fits()).toBe(true);
    await shot(page, `edicao-${width}`);
  });

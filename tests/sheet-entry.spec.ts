import { expect, test, type Page } from "@playwright/test";
import {
  chooseFive,
  desktopSheetFixture,
  openDesktopSheet,
} from "./fixtures/sheet-desktop";
import { tid } from "./fixtures/text-import";
test.skip(({ isMobile }) => isMobile, "Lançamento da súmula é de desktop.");

const target = (page: Page) =>
  page.getByLabel("Camisa ou alvo", { exact: true });
const action = (page: Page) => page.getByLabel("Ação", { exact: true });
const saveStatus = (page: Page, text: string | RegExp) =>
  expect(page.locator(".sheet-draft-status")).toContainText(text);

async function start(page: Page) {
  const f = await desktopSheetFixture(page);
  await openDesktopSheet(page);
  await chooseFive(page);
  await page
    .getByRole("button", { name: "Concluir preparação e lançar ações" })
    .click();
  await expect(target(page)).toBeFocused();
  return f;
}
/** Teclado puro: o cursor precisa estar sempre no campo certo. */
async function type(page: Page, shirt: string, code: string) {
  await page.keyboard.type(shirt);
  await page.keyboard.press("Enter");
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
}
const actions = (page: Page) => page.locator(".sheet-history tbody tr");

test("erro de lançamento fica ao lado do campo, ensina o código e mantém o cursor", async ({
  page,
}) => {
  await start(page);
  await page.keyboard.type("15");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "A camisa 15 não está relacionada na equipe A. Confira o número e a equipe ou inclua o atleta em Revisar preparação.",
  );
  await expect(target(page)).toBeFocused();
  await expect(target(page)).toHaveAttribute("aria-invalid", "true");
  // O texto recusado fica selecionado: basta digitar por cima.
  await type(page, "1", "T");
  await expect(page.getByRole("alert")).toContainText(
    "use T1 (1 lance livre) ou Tc (compensada)",
  );
  await expect(action(page)).toBeFocused();
  await expect(action(page)).toHaveAccessibleDescription(/falta técnica/u);
  await page.screenshot({ path: ".preview-artifacts/erro-lancamento.png" });
  await page.keyboard.type("T1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(actions(page)).toHaveCount(1);
  await expect(target(page)).toBeFocused();
});

test("salva o rascunho a cada 10 lançamentos sem interromper a digitação", async ({
  page,
}) => {
  const f = await start(page);
  const before = f.sheetAttempts.length;
  for (let n = 0; n < 9; n++) await type(page, "1", "2");
  await expect(actions(page)).toHaveCount(9);
  expect(f.sheetAttempts).toHaveLength(before);
  for (let n = 0; n < 3; n++) await type(page, "2", "1");
  await expect(actions(page)).toHaveCount(12);
  await expect(target(page)).toBeFocused();
  await saveStatus(page, /Súmula não salva · Rascunho salvo às \d\d:\d\d/u);
  expect(f.sheetAttempts).toHaveLength(before + 1);
  expect(f.snapshot()!.document.events).toHaveLength(10);
  // Desfazer continua valendo para o que já foi salvo sozinho.
  await page.getByRole("button", { name: "Desfazer ação ou ajuste" }).click();
  await expect(actions(page)).toHaveCount(11);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await saveStatus(page, "Rascunho da súmula salvo");
  expect(f.snapshot()!.document.events).toHaveLength(11);
});

test("lançamentos feitos durante um salvamento lento também são salvos", async ({
  page,
}) => {
  const f = await start(page);
  const before = f.sheetAttempts.length;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    /\/api\/games\/[^/]+\/sheet$/u,
    async (route) => {
      await held;
      await route.fallback();
    },
    { times: 1 },
  );
  for (let n = 0; n < 21; n++) await type(page, "1", "2");
  await expect(actions(page)).toHaveCount(21);
  expect(f.sheetAttempts).toHaveLength(before);
  release();
  // Sem nenhuma ação nova, o segundo envio leva o restante.
  await expect.poll(() => f.sheetAttempts.length).toBe(before + 2);
  await expect.poll(() => f.snapshot()!.document.events.length).toBe(21);
  await saveStatus(page, /Rascunho salvo às/u);
});

test("salvamento automático sem confirmação repete o mesmo envio", async ({
  page,
}) => {
  const f = await start(page);
  const before = f.sheetAttempts.length;
  f.loseNextSheetAck();
  for (let n = 0; n < 10; n++) await type(page, "1", "2");
  await saveStatus(page, "O salvamento automático falhou");
  await expect(
    page.getByRole("button", { name: "Salvar e publicar" }),
  ).toBeDisabled();
  await expect(target(page)).toBeFocused();
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await saveStatus(page, "Rascunho da súmula salvo");
  const [first, repeated] = f.sheetAttempts.slice(before);
  expect(repeated.requestId).toBe(first.requestId);
  await expect(
    page.getByRole("button", { name: "Salvar e publicar" }),
  ).toBeEnabled();
  expect(f.snapshot()!.document.events).toHaveLength(10);
});

test("correção de jogo encerrado não é salva sozinha", async ({ page }) => {
  const f = await desktopSheetFixture(page);
  const game = f.games.get(tid(80))!;
  f.games.set(tid(80), { ...game, state: "finished" });
  await openDesktopSheet(page);
  await chooseFive(page);
  await page
    .getByRole("button", { name: "Concluir preparação e lançar ações" })
    .click();
  await expect(target(page)).toBeFocused();
  const before = f.sheetAttempts.length;
  for (let n = 0; n < 11; n++) await type(page, "1", "2");
  await expect(actions(page)).toHaveCount(11);
  await saveStatus(page, "Súmula não salva");
  expect(f.sheetAttempts).toHaveLength(before);
});

test("a lista mostra Rascunho para súmula salva sem resultado", async ({
  page,
}) => {
  const f = await desktopSheetFixture(page);
  await page.route(/\/api\/games\?/u, (r) =>
    r.fulfill({
      json: {
        items: [{ ...f.games.get(tid(80))!, score: null, draft: true }],
        hasMore: false,
      },
    }),
  );
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos`,
  );
  await expect(
    page.getByRole("cell", { name: "Rascunho", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: ".preview-artifacts/lista-rascunho.png" });
});

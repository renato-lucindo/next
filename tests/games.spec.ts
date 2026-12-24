import { chooseAction } from "./fixtures/action-menu";
import { selectGameRegistration } from "./fixtures/games";
import { test, expect, type Page } from "@playwright/test";
import { tid } from "./fixtures/text-import";
import { gamesFixture as fixture } from "./fixtures/games";
test("lista jogos com horários reais adicionais e preserva horários ao editar local", async ({
  page,
}) => {
  const f = await fixture(page);
  const home = f.registrations.get(tid(5))!;
  const away = f.registrations.get(tid(6))!;
  f.games.set(tid(7), {
    id: tid(7),
    disputeId: tid(3),
    homeRegistrationId: home.id,
    awayRegistrationId: away.id,
    home,
    away,
    date: "2026-10-23",
    time: "15:30",
    startAt: "2026-10-23T15:35",
    endAt: "2026-10-23T17:07",
    venue: "Quadra de teste",
    number: "15",
    version: 1,
    savedAt: "2026-10-23T20:10:00Z",
    state: "scheduled",
    timeZone: "America/Sao_Paulo",
    scheduledAt: "2026-10-23T15:30:00-03:00",
  });
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos`,
  );
  await expect(
    page.getByRole("button", { name: "Súmula de Lobos × Lobos B" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Editar jogo Lobos × Lobos B", exact: true })
    .click();
  await expect(page.getByLabel("Hora de início", { exact: true })).toHaveValue(
    "15:35",
  );
  await expect(page.getByLabel("Hora de fim", { exact: true })).toHaveValue(
    "17:07",
  );
  await page.getByLabel("Local", { exact: true }).fill("Quadra revisada");
  const sent = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname.startsWith("/api/games"),
  );
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  const command = (await sent).postDataJSON();
  expect(command.game).toMatchObject({
    time: "15:30",
    startAt: "2026-10-23T15:35",
    endAt: "2026-10-23T17:07",
    venue: "Quadra revisada",
  });
  expect(f.games.get(tid(7))).toMatchObject(command.game);
});
async function open(page: Page) {
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos`,
  );
  await page.getByRole("button", { name: "Novo jogo", exact: true }).click();
  await selectGameRegistration(page, "mandante", "Lobos");
  await selectGameRegistration(page, "visitante", "Lobos B");
}

test("cria inscrição dentro do jogo e volta com agenda, seleção e foco preservados", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page.getByLabel("Data do jogo", { exact: true }).fill("2026-11-15");
  await page.getByLabel("Hora de início", { exact: true }).fill("15:30");
  await page.getByLabel("Local", { exact: true }).fill("Quadra preservada");
  await page
    .getByRole("button", {
      name: "Criar ou editar inscrição aqui",
      exact: true,
    })
    .click();
  await chooseAction(page, "Adicionar inscrição");
  await page
    .getByRole("button", { name: "Selecionar Lobos Clube", exact: true })
    .click();
  await page
    .getByLabel("Nome público da inscrição", { exact: true })
    .fill("Lobos Juvenil");
  await page
    .getByRole("button", { name: "Salvar inscrição", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Inscrição salva." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Voltar ao jogo", exact: true })
    .click();
  await expect(page.getByLabel("Data do jogo", { exact: true })).toHaveValue(
    "2026-11-15",
  );
  await expect(page.getByLabel("Hora de início", { exact: true })).toHaveValue(
    "15:30",
  );
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue(
    "Quadra preservada",
  );
  await expect(
    page.getByLabel("Inscrição mandante", { exact: true }),
  ).toHaveValue("Lobos");
  await expect(
    page.getByLabel("Inscrição visitante", { exact: true }),
  ).toHaveValue("Lobos B");
  await expect(
    page.getByRole("button", {
      name: "Criar ou editar inscrição aqui",
      exact: true,
    }),
  ).toBeFocused();
  const created = [...f.registrations.values()].find(
    (r) => r.name === "Lobos Juvenil",
  )!;
  await selectGameRegistration(page, "visitante", created.name);
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect([...f.games.values()][0]).toMatchObject({
    awayRegistrationId: created.id,
    venue: "Quadra preservada",
    scheduledAt: "2026-11-15T15:30:00-03:00",
  });
});

test("conserva inscrições selecionadas entre páginas e buscas", async ({
  page,
}) => {
  const f = await fixture(page);
  const template = f.registrations.get(tid(5))!;
  for (let i = 30; i < 53; i++)
    f.registrations.set(tid(i), {
      ...template,
      id: tid(i),
      name: `Equipe ${i}`,
    });
  await open(page);
  await page.getByLabel("Inscrição visitante", { exact: true }).fill("Equipe");
  await expect(
    page.getByRole("option", { name: "Equipe 30", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mais opções", exact: true }).click();
  await page.getByRole("option", { name: "Equipe 52", exact: true }).click();
  await expect(
    page.getByLabel("Inscrição mandante", { exact: true }),
  ).toHaveValue("Lobos");
  await selectGameRegistration(page, "mandante", "Equipe 30");
  await expect(
    page.getByLabel("Inscrição visitante", { exact: true }),
  ).toHaveValue("Equipe 52");
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect([...f.games.values()][0].awayRegistrationId).toBe(tid(52));
});
test("preserva cadastro do jogo após sessão expirada e bloqueia saída acidental", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page.getByLabel("Local", { exact: true }).fill("Quadra preservada");
  page.once("dialog", (d) => d.dismiss());
  await page
    .getByRole("button", { name: "Voltar à lista de jogos", exact: true })
    .click();
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue(
    "Quadra preservada",
  );
  f.expire();
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(page.getByLabel("Senha", { exact: true })).toBeVisible();
  await page.getByLabel("E-mail", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue(
    "Quadra preservada",
  );
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
});
test("cadastra partida diretamente, conserva data sem horário e retoma sem placar fictício", async ({
  page,
}, testInfo) => {
  const f = await fixture(page);
  await open(page);
  await page.getByLabel("Data do jogo", { exact: true }).fill("2026-10-23");
  await page.getByLabel("Local", { exact: true }).fill("Quadra Azul");
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect([...f.games.values()][0]).toMatchObject({
    date: "2026-10-23",
    time: null,
    scheduledAt: null,
  });
  await page.reload();
  await expect(page.getByText("Quadra Azul", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Sem resultado", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Editar jogo Lobos/ }).click();
  await expect(page.getByLabel("Data do jogo", { exact: true })).toHaveValue(
    "2026-10-23",
  );
  await page.screenshot({
    path: `.preview-artifacts/jogos-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `.preview-artifacts/jogos-320-${testInfo.project.name}.png`,
    fullPage: true,
  });
});
test("repete a mesma intenção e mantém edição até recarga explícita de conflito", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  f.uncertain();
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(page.getByLabel("Local", { exact: true })).toBeDisabled();
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect(f.attempts[0]).toBe(f.attempts[1]);
  await page.getByLabel("Local", { exact: true }).fill("Meu ajuste");
  f.conflict();
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue(
    "Meu ajuste",
  );
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Recarregar jogo", exact: true })
    .click();
  await expect(page.getByLabel("Local", { exact: true })).toHaveValue(
    "Servidor atualizado",
  );
});
test("registra horários reais, calcula duração com virada do dia e recupera a edição", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
  await expect(page.locator('input[type="date"]')).toHaveCount(1);
  await expect(page.locator('input[type="time"]')).toHaveCount(2);
  await expect(
    page.getByLabel("Hora de início", { exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel("Hora de fim", { exact: true })).toBeDisabled();
  await page.getByLabel("Data do jogo", { exact: true }).fill("2026-10-30");
  await page.getByLabel("Hora de início", { exact: true }).fill("23:15");
  await page.getByLabel("Hora de fim", { exact: true }).fill("00:47");
  await expect(
    page.getByRole("status").filter({ hasText: "1h32min" }),
  ).toBeVisible();
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByLabel("Hora de fim", { exact: true })).toBeVisible();
    await page.screenshot({
      path: `.preview-artifacts/jogos-horarios-${width}.png`,
    });
  }
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect([...f.games.values()][0]).toMatchObject({
    startAt: "2026-10-30T23:15",
    endAt: "2026-10-31T00:47",
  });
  await page.reload();
  await page.getByRole("button", { name: /Editar jogo Lobos/ }).click();
  await expect(page.getByLabel("Data do jogo", { exact: true })).toHaveValue(
    "2026-10-30",
  );
  await expect(page.getByLabel("Hora de início", { exact: true })).toHaveValue(
    "23:15",
  );
  await expect(page.getByLabel("Hora de fim", { exact: true })).toHaveValue(
    "00:47",
  );
  await page.getByLabel("Data do jogo", { exact: true }).fill("2026-11-01");
  await expect(
    page.getByRole("status").filter({ hasText: "1h32min" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Salvar jogo", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Jogo salvo" }),
  ).toBeVisible();
  expect([...f.games.values()][0]).toMatchObject({
    date: "2026-11-01",
    time: "23:15",
    startAt: "2026-11-01T23:15",
    endAt: "2026-11-02T00:47",
  });
});

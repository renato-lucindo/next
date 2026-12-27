import { expect, test, type Page } from "@playwright/test";
import type { PreviousPreparation } from "../src/games/preparation-contract";
import { emptyPerson, savePersonSchema } from "../src/people/contract";
import { saveRosterSchema } from "../src/people/roster-contract";
import { scanAccessibility as scan } from "./fixtures/accessibility";
import {
  desktopSheetFixture,
  openDesktopSheet,
} from "./fixtures/sheet-desktop";
import { tid } from "./fixtures/text-import";
test.skip(({ isMobile }) => isMobile, "Preparação da súmula é de desktop.");

type Fixture = Awaited<ReturnType<typeof desktopSheetFixture>>;
const team = (page: Page, letter: "A" | "B") =>
  page.getByRole("region", {
    name: `Preparação da equipe ${letter}`,
    exact: true,
  });
const jerseys = (page: Page, letter: "A" | "B") =>
  team(page, letter)
    .getByRole("textbox", { name: /^Camisa de/u })
    .evaluateAll((nodes) => nodes.map((n) => (n as HTMLInputElement).value));

function savedGame(
  f: Fixture,
  n: number,
  shift: number,
  starters: number[],
  captain: number,
): PreviousPreparation {
  const roster = f.context.sides.home.roster;
  return {
    gameId: tid(900 + n),
    version: 1,
    date: `2026-10-${20 - n}`,
    time: null,
    savedAt: "2026-10-20T20:00:00Z",
    players: roster.map((r, i) => ({
      personId: r.personId,
      jersey: String(i + shift),
      starter: starters.includes(i),
    })),
    captainPersonId: roster[captain].personId,
    coachPersonId: null,
    assistantPersonId: null,
  };
}

async function peopleRoutes(page: Page, f: Fixture, existing: object[] = []) {
  const people: unknown[] = [],
    links: unknown[] = [],
    fail = { roster: 0, homonym: false };
  const names = new Map<string, string>([[tid(700), "Pedro Existente"]]);
  await page.route(/\/api\/people(\?|$)/u, (r) => {
    if (r.request().method() === "GET")
      return r.fulfill({ json: { items: existing, hasMore: false } });
    const c = savePersonSchema.parse(r.request().postDataJSON());
    if (fail.homonym && !c.confirmHomonym)
      return r.fulfill({
        status: 409,
        json: {
          error: {
            code: "identity_confirmation_required",
            message: "Já existe pessoa com este nome.",
          },
        },
      });
    people.push(c);
    names.set(c.person.id, c.person.name);
    return r.fulfill({ json: { id: c.person.id, version: 1 } });
  });
  await page.route(/\/api\/roster$/u, (r) => {
    const c = saveRosterSchema.parse(r.request().postDataJSON());
    links.push(c);
    if (fail.roster) {
      const status = fail.roster;
      fail.roster = 0;
      return r.fulfill({
        status,
        json: {
          error: { code: "invalid_input", message: "Vínculo recusado." },
        },
      });
    }
    f.context.sides.home.roster.push({
      id: c.entry.id,
      registrationId: c.entry.registrationId,
      personId: c.entry.personId,
      jersey: c.entry.jersey,
      person: {
        id: c.entry.personId,
        name: names.get(c.entry.personId)!,
        nickname: null,
      },
    });
    return r.fulfill({ json: { id: c.entry.id, version: 1 } });
  });
  return { people, links, fail };
}

test("jogo sem W.O. não mostra nada de W.O. na preparação", async ({
  page,
}) => {
  await desktopSheetFixture(page);
  await openDesktopSheet(page);
  await expect(team(page, "A")).toBeVisible();
  await expect(page.getByText("W.O.")).toHaveCount(0);
  await expect(page.getByText("Equipe ausente")).toHaveCount(0);
});

test("preenche pela escalação mais usada e permite trocar para o último jogo", async ({
  page,
}, info) => {
  const f = await desktopSheetFixture(page),
    home = f.context.sides.home;
  home.recent = [
    savedGame(f, 0, 50, [5, 6, 7, 8, 9], 9),
    savedGame(f, 1, 10, [0, 1, 2, 3, 4], 2),
    savedGame(f, 2, 10, [0, 1, 2, 3, 4], 2),
  ];
  home.previous = home.recent[0];
  home.lastJerseys = Object.fromEntries(
    home.roster.map((r, i) => [r.id, String(i + 50)]),
  );
  await openDesktopSheet(page);
  const a = team(page, "A"),
    frequent = a.getByRole("button", { name: "Mais usada", exact: true }),
    last = a.getByRole("button", { name: "Último jogo", exact: true });
  await expect(frequent).toHaveAttribute("aria-pressed", "true");
  await expect(
    a.getByText("Sugestão da escalação mais usada em 3 jogos."),
  ).toBeVisible();
  await expect(a.getByText("Capitão: #12")).toBeVisible();
  expect((await jerseys(page, "A"))[0]).toBe("10");
  await expect(
    team(page, "B").getByRole("button", { name: "Mais usada", exact: true }),
  ).toHaveCount(0);

  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(
    a.getByText(/última súmula salva · 20\/10\/2026/u),
  ).toBeVisible();
  expect((await jerseys(page, "A"))[0]).toBe("50");
  await a.getByLabel("Titular Jogador A 6", { exact: true }).uncheck();
  await expect(last).toHaveAttribute("aria-pressed", "false");
  await expect(
    a.getByText("Preenchimento ajustado para este jogo."),
  ).toBeVisible();
  await frequent.click();
  await expect(a.getByText("Capitão: #12")).toBeVisible();
  await page
    .getByRole("button", { name: "Desfazer ajuste na preparação" })
    .click();
  expect((await jerseys(page, "A"))[0]).toBe("50");
  await scan(page, info, "preparacao");
});

test("cria atleta direto na vaga vazia em um só envio", async ({
  page,
}, info) => {
  const f = await desktopSheetFixture(page),
    api = await peopleRoutes(page, f);
  await openDesktopSheet(page);
  await page
    .getByRole("combobox", { name: "Atleta A vaga 12" })
    .fill("Caio Novo");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await expect(dialog.getByLabel("Nome do atleta")).toHaveValue("Caio Novo");
  await dialog.getByLabel("Camisa", { exact: true }).fill("1");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await expect(
    dialog.getByText("A camisa 1 já está em uso neste jogo."),
  ).toBeVisible();
  expect(api.people).toHaveLength(0);
  await dialog.getByLabel("Camisa", { exact: true }).fill("33");
  await scan(page, info, "preparacao");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Camisa de Caio Novo")).toHaveValue("33");
  await expect(team(page, "A").getByText("12/12 relacionados")).toBeVisible();
  expect(api.people).toHaveLength(1);
  expect(api.links).toHaveLength(1);
});

test("vínculo recusado permite corrigir sem criar a pessoa de novo; homônimo pede confirmação", async ({
  page,
}) => {
  const f = await desktopSheetFixture(page),
    api = await peopleRoutes(page, f);
  api.fail.roster = 400;
  api.fail.homonym = true;
  await openDesktopSheet(page);
  await page.getByRole("button", { name: "Adicionar atleta A" }).click();
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await dialog.getByLabel("Nome do atleta").fill("Caio Novo");
  await dialog.getByLabel("Camisa", { exact: true }).fill("33");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await dialog
    .getByRole("button", { name: "É outra pessoa: cadastrar" })
    .click();
  await expect(dialog.getByText("Vínculo recusado.")).toBeVisible();
  await dialog.getByLabel("Camisa", { exact: true }).fill("34");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Camisa de Caio Novo")).toHaveValue("34");
  expect(api.people).toHaveLength(1);
  expect(api.links).toHaveLength(2);
});

test("resposta perdida repete o mesmo envio", async ({ page }) => {
  const f = await desktopSheetFixture(page),
    api = await peopleRoutes(page, f);
  api.fail.roster = 503;
  await openDesktopSheet(page);
  await page.getByRole("button", { name: "Adicionar atleta A" }).click();
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await dialog.getByLabel("Nome do atleta").fill("Caio Novo");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await dialog.getByRole("button", { name: "Repetir envio" }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.links).toHaveLength(2);
  expect(api.links[1]).toEqual(api.links[0]);
});

test("usa atleta já cadastrado e, com 12 relacionados, só inclui no elenco", async ({
  page,
}) => {
  const f = await desktopSheetFixture(page, 12),
    api = await peopleRoutes(page, f, [
      {
        id: tid(700),
        name: "Pedro Existente",
        nickname: null,
        publicBirthYear: 2008,
        athlete: true,
        coach: false,
        contexts: [],
      },
    ]);
  await openDesktopSheet(page);
  await page.getByRole("button", { name: "Adicionar atleta A" }).click();
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await dialog.getByLabel("Nome do atleta").fill("Pedro");
  await dialog.getByRole("button", { name: "Usar Pedro Existente" }).click();
  await dialog.getByRole("button", { name: "Adicionar ao elenco" }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.people).toHaveLength(0);
  expect(api.links).toHaveLength(1);
  await expect(team(page, "A").getByText("12/12 relacionados")).toBeVisible();
  await team(page, "A")
    .getByRole("combobox", { name: "Atleta A vaga 12" })
    .fill("pedro");
  await expect(
    page.getByRole("option", { name: "Pedro Existente" }),
  ).toBeVisible();
});

const coach = {
  id: tid(701),
  name: "Fernanda Técnica",
  nickname: null,
  publicBirthYear: null,
  athlete: false,
  coach: true,
  contexts: [],
};

test("técnico já cadastrado aparece na busca e vira atleta sem duplicar a pessoa", async ({
  page,
}, info) => {
  const f = await desktopSheetFixture(page),
    api = await peopleRoutes(page, f, [coach]);
  await page.route(`**/api/people/${coach.id}`, (r) =>
    r.fulfill({
      json: {
        ...emptyPerson(coach.id),
        name: coach.name,
        dominantHand: "right",
        coach: true,
        version: 4,
        savedAt: "2026-10-20T20:00:00Z",
      },
    }),
  );
  api.fail.roster = 400;
  await openDesktopSheet(page);
  await page.getByRole("button", { name: "Adicionar atleta A" }).click();
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await dialog.getByLabel("Nome do atleta").fill("Fernanda");
  await expect(dialog.getByText("Técnico · Sem participação")).toBeVisible();
  await dialog.getByRole("button", { name: "Usar Fernanda Técnica" }).click();
  await expect(
    dialog.getByText("Será incluído também como atleta."),
  ).toBeVisible();
  await scan(page, info, "preparacao");
  await dialog.getByLabel("Camisa", { exact: true }).fill("33");
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await expect(dialog.getByText("Vínculo recusado.")).toBeVisible();
  await dialog.getByRole("button", { name: "Adicionar ao jogo" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Camisa de Fernanda Técnica")).toHaveValue("33");
  expect(api.people).toHaveLength(1);
  expect(api.people[0]).toMatchObject({
    expectedVersion: 4,
    person: {
      id: coach.id,
      coach: true,
      dominantHand: "right",
      athlete: { sex: "female" },
    },
  });
  expect(api.links).toHaveLength(2);
});

test("operador vê o técnico na busca, mas não muda o cadastro dele", async ({
  page,
}) => {
  const f = await desktopSheetFixture(page),
    api = await peopleRoutes(page, f, [coach]);
  await page.route("**/api/session", (r) =>
    r.fulfill({ json: { authenticated: true, role: "game_operator" } }),
  );
  await page.route("**/api/games/*/edit-access", (r) =>
    r.fulfill({
      json: {
        canEdit: true,
        canEditMatchup: true,
        lockedReason: null,
        editableUntil: null,
      },
    }),
  );
  await openDesktopSheet(page);
  await page.getByRole("button", { name: "Adicionar atleta A" }).click();
  const dialog = page.getByRole("dialog", { name: /^Adicionar atleta/u });
  await dialog.getByLabel("Nome do atleta").fill("Fernanda");
  await expect(
    dialog.getByText("Só o administrador pode incluir como atleta"),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Usar Fernanda Técnica" }),
  ).toBeDisabled();
  expect(api.people).toHaveLength(0);
});

test("operador registra o W.O. em uma única tela, do jogo à publicação", async ({
  page,
}) => {
  const f = await desktopSheetFixture(page);
  const home = f.context.sides.home,
    away = f.context.sides.away;
  const state = {
    disputeId: tid(3),
    gameId: tid(80),
    gameVersion: 1,
    publicationVersion: 0,
    regulationVersion: 0,
    contextFingerprint: "c".repeat(64),
    head: null as null | Record<string, unknown>,
    history: [] as object[],
    hasMore: false,
  };
  const sent: Record<string, unknown>[] = [];
  let missingRule = true;
  await page.route("**/api/session", (r) =>
    r.fulfill({ json: { authenticated: true, role: "game_operator" } }),
  );
  await page.route("**/api/games/*/edit-access", (r) =>
    r.fulfill({
      json: {
        canEdit: true,
        canEditMatchup: true,
        lockedReason: null,
        editableUntil: null,
      },
    }),
  );
  await page.route("**/api/games/*/occurrence", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: state });
    if (missingRule) {
      missingRule = false;
      return r.fulfill({
        status: 400,
        json: {
          error: {
            code: "wo_rule_required",
            message:
              "Este campeonato ainda não tem regra de W.O. O administrador precisa definir em Formato e classificação.",
          },
        },
      });
    }
    const c = r.request().postDataJSON() as Record<string, unknown>;
    sent.push(c);
    const version = Number(c.expectedVersion) + 1,
      savedAt = "2026-10-26T19:00:00Z";
    const { effect, reason } = c;
    const id = c.occurrenceId;
    state.head = {
      id,
      disputeId: tid(3),
      gameId: tid(80),
      version,
      gameVersion: 1,
      publicationVersion: 0,
      regulationVersion: 0,
      contextFingerprint: state.contextFingerprint,
      effect,
      reason,
      actorId: tid(9),
      savedAt,
    };
    state.history = [
      { id, version, reason, actorId: tid(9), savedAt, active: !!effect },
    ];
    return r.fulfill({
      json: {
        commandId: c.commandId,
        disputeId: tid(3),
        gameId: tid(80),
        occurrenceId: id,
        version,
        savedAt,
        contextFingerprint: state.contextFingerprint,
      },
    });
  });
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/jogos`,
  );
  await page
    .getByRole("button", { name: "Editar jogo Lobos × Lobos B" })
    .click();
  await page.getByRole("tab", { name: "Publicação e situação" }).click();
  await expect(
    page.getByRole("combobox", { name: "Tipo da ocorrência", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Registrar W.O." }).click();
  await expect(
    page.getByRole("heading", { name: "Registrar W.O." }),
  ).toBeVisible();
  await expect(team(page, "A")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Salvar e publicar" }),
  ).toBeHidden();
  const absent = page.getByLabel("Equipe que não compareceu");
  // Trocar a escolha recompõe a equipe presente.
  await absent.selectOption("home");
  await expect(team(page, "B").getByText("11/12 relacionados")).toBeVisible();
  await absent.selectOption("away");
  await expect(team(page, "A").getByText("11/12 relacionados")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Editar elenco/u }),
  ).toHaveCount(0);
  await page.screenshot({ path: ".preview-artifacts/wo-uma-tela.png" });
  await scan(page, test.info(), "registrar-wo");
  await page.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(
    page.getByRole("region", { name: "Publicar W.O." }).getByRole("alert"),
  ).toContainText("ainda não tem regra de W.O.");
  await expect(absent).toHaveValue("away");
  await page.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(page.getByText(/Jogo decidido por W\.O\./u)).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0].effect).toEqual({
    kind: "wo",
    winnerRegistrationId: home.registrationId,
  });
  const saved = f.snapshot()!.document.participants;
  expect(saved.length).toBe(11);
  expect(saved.every((p) => p.side === "home")).toBe(true);
  expect(away.roster.length).toBe(11);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Desfazer W.O." }).click();
  await expect(absent).toHaveValue("");
  expect(sent[1].effect).toBeNull();
});

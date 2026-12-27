import { scanAccessibility } from "./fixtures/accessibility";
import { chooseAction } from "./fixtures/action-menu";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { draftProfile } from "../src/player-profile/profile-card";
import {
  emptyPerson,
  type PersonSnapshot,
  type SavePerson,
} from "../src/people/contract";
import type { AgeWarning } from "../src/people/age-warning";
import type { SaveRoster } from "../src/people/roster-contract";
import type { SaveStaff } from "../src/people/staff-contract";
const id = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const timestamp = "2026-10-23T16:00:00Z";
async function fixture(page: Page, ageWarning?: AgeWarning) {
  const persons = new Map<string, PersonSnapshot>();
  const roster = new Map<string, SaveRoster["entry"] & { version: number }>();
  const staff = new Map<string, SaveStaff["entry"] & { version: number }>();
  const receipts = new Map<
    string,
    { id: string; version: number; ageWarning?: AgeWarning }
  >();
  const attempts: string[] = [];
  let authenticated = true,
    expireOnWrite = false,
    mode: "normal" | "uncertain" | "conflict" = "normal";
  const team = {
    id: id(4),
    name: "Lobos Clube",
    abbreviation: "LOB",
    version: 1,
    savedAt: timestamp,
  };
  const registrations = [
    { id: id(5), name: "Lobos" },
    { id: id(6), name: "Lobos B" },
  ].map((r) => ({
    ...r,
    disputeId: id(3),
    teamId: team.id,
    team,
    version: 1,
    savedAt: timestamp,
  }));
  const summary = (p: PersonSnapshot) => ({
    id: p.id,
    name: p.name,
    nickname: p.nickname,
    publicBirthYear: p.publicBirthYear,
  });
  const snapshot = (
    r: SaveRoster["entry"] | SaveStaff["entry"],
    version: number,
  ) => ({
    ...r,
    version,
    savedAt: timestamp,
    startedAt: timestamp,
    endedAt: r.active ? null : timestamp,
    person: summary(persons.get(r.personId)!),
    ...("jersey" in r ? { disputeId: id(3) } : {}),
  });
  await page.route("**/api/session", (route) => {
    const method = route.request().method();
    if (method === "POST") authenticated = true;
    if (method === "DELETE") {
      authenticated = false;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      status: authenticated ? 200 : 401,
      json: { authenticated },
    });
  });
  await page.route("**/api/competitions**", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).pathname === "/api/competitions"
          ? { items: [], recents: [], hasMore: false }
          : {
              id: id(1),
              name: "Liga C3",
              version: 1,
              savedAt: timestamp,
              seasons: [
                {
                  id: id(2),
                  year: 2026,
                  disputes: [
                    {
                      id: id(3),
                      gender: "feminino",
                      category: "Adulto",
                      division: null,
                    },
                  ],
                },
              ],
            },
    }),
  );
  await page.route("**/api/registrations**", (route) =>
    route.fulfill({ json: { items: registrations, hasMore: false } }),
  );
  const profileAttempts: unknown[] = [];
  const published = new Map<
    string,
    {
      version: number;
      confirmedPersonVersion: number;
      person: ReturnType<typeof draftProfile>["metadata"];
    }
  >();
  let profileFailure = 0;
  let priorProfileAck: object | null = null;
  await page.route(/\/api\/people\/[^/]+\/profile$/, (route) => {
    const request = route.request();
    const personId = new URL(request.url()).pathname.split("/")[3];
    const person = persons.get(personId);
    if (!person) return route.fulfill({ status: 404, json: {} });
    const card = draftProfile(person).metadata;
    const old = published.get(personId);
    if (request.method() === "GET")
      return route.fulfill({
        json: {
          proposal: { personId, personVersion: person.version, person: card },
          state: {
            personId,
            personVersion: person.version,
            version: old?.version ?? 0,
            confirmedPersonVersion: old?.confirmedPersonVersion ?? null,
            sourceChanged:
              !!old && old.confirmedPersonVersion !== person.version,
            published: old
              ? {
                  kind: "confirmed-player-profile-v1",
                  personId,
                  version: old.version,
                  confirmedAt: timestamp,
                  person: old.person,
                }
              : null,
            history: [],
            hasMore: false,
          },
        },
      });
    const command = request.postDataJSON();
    profileAttempts.push(command);
    if (profileFailure === 409) {
      profileFailure = 0;
      return route.fulfill({
        status: 409,
        json: { error: { message: "Cadastro mudou." } },
      });
    }
    if (
      priorProfileAck &&
      "commandId" in priorProfileAck &&
      priorProfileAck.commandId === command.commandId
    )
      return route.fulfill({ json: priorProfileAck });
    if (
      command.expectedPersonVersion !== person.version ||
      command.expectedPublicationVersion !== (old?.version ?? 0)
    )
      return route.fulfill({
        status: 409,
        json: { error: { message: "Versão mudou." } },
      });
    expect([...roster.values()].some((row) => row.personId === personId)).toBe(
      true,
    );
    const version = (old?.version ?? 0) + 1;
    published.set(personId, {
      version,
      confirmedPersonVersion: person.version,
      person: card,
    });
    priorProfileAck = {
      commandId: command.commandId,
      personId,
      version,
      personVersion: person.version,
      confirmedAt: timestamp,
    };
    if (profileFailure === 503) {
      profileFailure = 0;
      return route.fulfill({
        status: 503,
        json: { error: { message: "Resposta perdida." } },
      });
    }
    return route.fulfill({ json: priorProfileAck });
  });
  await page.route(/\/api\/(people|roster|staff)(\/|\?|$)/, async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      resource = url.pathname.split("/")[2],
      itemId = url.pathname.split("/")[3];
    if (url.pathname.endsWith("/profile")) return route.fallback();
    const error = (status: number, code: string, message: string) =>
      route.fulfill({ status, json: { error: { code, message } } });
    if (expireOnWrite && request.method() === "POST") {
      authenticated = false;
      expireOnWrite = false;
    }
    if (!authenticated)
      return error(401, "invalid_session", "Entre novamente.");
    if (request.method() === "POST") {
      const command = request.postDataJSON() as
        SavePerson | SaveRoster | SaveStaff;
      attempts.push(command.commandId);
      if (mode === "conflict") {
        mode = "normal";
        if ("person" in command) {
          const p = persons.get(command.person.id);
          if (p)
            persons.set(p.id, {
              ...p,
              name: "Outra sessão",
              version: p.version + 1,
            });
        } else if ("jersey" in command.entry) {
          const r = roster.get(command.entry.id);
          if (r)
            roster.set(r.id, { ...r, jersey: "7", version: r.version + 1 });
        }
        return error(
          409,
          "version_conflict",
          "Cadastro alterado em outra sessão. Recarregue antes de salvar.",
        );
      }
      if (!receipts.has(command.commandId)) {
        if ("person" in command) {
          const key = (name: string) =>
            name
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/gu, "")
              .trim()
              .toLowerCase();
          if (
            !persons.has(command.person.id) &&
            !command.confirmHomonym &&
            [...persons.values()].some(
              (p) => key(p.name) === key(command.person.name),
            )
          )
            return error(
              409,
              "identity_confirmation_required",
              "Já existe pessoa com este nome. Confirme outra identidade.",
            );
          const p = {
            ...command.person,
            version: command.expectedVersion + 1,
            savedAt: timestamp,
          };
          persons.set(p.id, p);
          receipts.set(command.commandId, { id: p.id, version: p.version });
        } else if ("jersey" in command.entry) {
          const entry = command.entry;
          if (
            entry.active &&
            [...roster.values()].some(
              (r) =>
                r.id !== entry.id &&
                r.active &&
                (r.personId === entry.personId ||
                  (r.registrationId === entry.registrationId &&
                    entry.jersey !== null &&
                    r.jersey === entry.jersey)),
            )
          )
            return error(
              400,
              "invalid_input",
              "Atleta já possui vínculo ativo neste campeonato ou camisa repetida.",
            );
          const value = { ...entry, version: command.expectedVersion + 1 };
          roster.set(entry.id, value);
          receipts.set(command.commandId, {
            id: entry.id,
            version: value.version,
            ...(ageWarning && command.expectedVersion === 0
              ? { ageWarning }
              : {}),
          });
        } else {
          const entry = command.entry;
          const value = { ...entry, version: command.expectedVersion + 1 };
          staff.set(entry.id, value);
          receipts.set(command.commandId, {
            id: entry.id,
            version: value.version,
          });
        }
      }
      if (mode === "uncertain") {
        mode = "normal";
        return error(
          503,
          "access_unavailable",
          "Não foi possível confirmar a resposta.",
        );
      }
      return route.fulfill({ json: receipts.get(command.commandId) });
    }
    if (resource === "people") {
      if (itemId) return route.fulfill({ json: persons.get(itemId) });
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const items = [...persons.values()]
        .filter((p) => p.name.toLowerCase().includes(q))
        .map((p) => ({
          ...summary(p),
          athlete: !!p.athlete,
          coach: p.coach,
          contexts: [...roster.values(), ...staff.values()]
            .filter((r) => r.personId === p.id)
            .filter(
              (r, i, all) =>
                all.findIndex((v) => v.registrationId === r.registrationId) ===
                i,
            )
            .map((r) => ({
              registrationId: r.registrationId,
              teamName: registrations.find((x) => x.id === r.registrationId)!
                .name,
              year: 2026,
              gender: "feminino",
              category: "Adulto",
              division: null,
              active: [...roster.values(), ...staff.values()].some(
                (v) =>
                  v.personId === p.id &&
                  v.registrationId === r.registrationId &&
                  v.active,
              ),
            })),
        }));
      const offset = Number(url.searchParams.get("offset") ?? "0");
      return route.fulfill({
        json: {
          items: items.slice(offset, offset + 20),
          hasMore: items.length > offset + 20,
        },
      });
    }
    const values =
      resource === "roster" ? [...roster.values()] : [...staff.values()];
    if (itemId) {
      const r = values.find((v) => v.id === itemId)!;
      if (!r)
        return error(
          404,
          "context_not_found",
          "Pessoa ou vínculo não encontrado.",
        );
      return route.fulfill({ json: snapshot(r, r.version) });
    }
    const activeOnly = url.searchParams.get("activeOnly") !== "0";
    const items = values
      .filter(
        (r) =>
          r.registrationId === url.searchParams.get("registrationId") &&
          (!activeOnly || r.active),
      )
      .sort((a, b) =>
        "jersey" in a && "jersey" in b
          ? a.jersey === null
            ? 1
            : b.jersey === null
              ? -1
              : Number(a.jersey) - Number(b.jersey) ||
                a.jersey.length - b.jersey.length
          : 0,
      )
      .map((r) => snapshot(r, r.version));
    return route.fulfill({ json: { items, hasMore: false } });
  });
  return {
    persons,
    published,
    profileAttempts,
    failProfile: (status: number) => {
      profileFailure = status;
    },
    roster,
    staff,
    attempts,
    setMode: (v: typeof mode) => {
      mode = v;
      attempts.length = 0;
    },
    expire: () => {
      expireOnWrite = true;
    },
  };
}
async function open(page: Page) {
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${id(1)}/${id(3)}/equipes`,
  );
  await page
    .getByRole("button", { name: "Expandir Lobos", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Elenco de Lobos", exact: true }),
  ).toBeVisible();
}
async function savePersonOnly(page: Page) {
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await page.getByRole("button", { name: "Só salvar", exact: true }).click();
}
async function newAthlete(
  page: Page,
  name: string,
  jersey: string,
  warning = false,
) {
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /^(Criar nova pessoa|Cadastrar novo atleta)$/,
      exact: true,
    })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill(name);
  await page.getByLabel("Camisa", { exact: true }).fill(jersey);
  await savePersonOnly(page);
  if (!warning)
    await expect(
      page.getByText("Vínculo salvo.", { exact: true }),
    ).toBeVisible();
}

test("aviso etário amarelo acompanha vínculo salvo e fecha por teclado", async ({
  page,
}) => {
  const f = await fixture(page, {
    code: "above_maximum",
    category: "Sub-17",
    age: 18,
  });
  await open(page);
  await newAthlete(page, "Ana Com Aviso", "00", true);
  const toast = page.getByRole("region", { name: "Notificação" });
  await expect(toast).toHaveAttribute("data-tone", "warning");
  await expect(toast).toContainText("Vínculo salvo. Atleta com 18 anos");
  await expect(toast.locator(".admin-toast-icon")).toHaveCSS(
    "border-top-color",
    "rgb(0, 0, 0)",
  );
  await toast.getByRole("button", { name: "Dispensar notificação" }).focus();
  await page.keyboard.press("Enter");
  await expect(toast).toHaveCount(0);
  expect(f.roster.size).toBe(1);
});

test("novo atleta informa camisa no primeiro diálogo e salva cadastro e elenco de uma vez", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Cadastro Único", "00");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.persons.size).toBe(1);
  expect(f.roster.size).toBe(1);
  expect([...f.roster.values()][0].jersey).toBe("00");
  await page
    .getByRole("button", {
      name: "Editar pessoa Ana Cadastro Único",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("00");
  await page.getByLabel("Camisa", { exact: true }).fill("0");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.persons.size).toBe(1);
  expect([...f.roster.values()][0].jersey).toBe("0");
});

test("adicionar atleta usa diálogo compacto, busca explícita e seleção por teclado", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop aprovado");
  const f = await fixture(page);
  f.persons.set(id(10), {
    ...emptyPerson(id(10)),
    coach: true,
    name: "Ana Silva",
    nickname: "Aninha",
    publicBirthYear: 2000,
    athlete: { sex: "female", birthDate: null, federationRegistration: null },
    version: 1,
    savedAt: timestamp,
  });
  const queries: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/people")
      queries.push(url.searchParams.get("q") ?? "");
  });
  await open(page);
  const before = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Adicionar atleta · Lobos",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole("combobox", {
    name: "Buscar pessoa",
    exact: true,
  });
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("option", { name: /Ana Silva/ })).toBeVisible();
  await search.fill("A");
  await expect(dialog.getByRole("option", { name: /Ana Silva/ })).toBeVisible();
  expect(queries.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(
    before,
  );
  await search.press("Enter");
  await expect(dialog.getByLabel("Camisa", { exact: true })).toBeVisible();
  await dialog.getByLabel("Camisa", { exact: true }).fill("00");
  await dialog
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Adicionar atleta", exact: true }),
  ).toBeFocused();
  expect(f.persons.size).toBe(1);
  await expect(page.getByTestId("roster-row")).toContainText("Ana Silva");
});

test("cadastro novo permanece acessível com resultados abertos e preserva nome digitado", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop aprovado");
  const f = await fixture(page);
  f.persons.set(id(10), {
    ...emptyPerson(id(10)),
    coach: true,
    name: "Ana Silva",
    version: 1,
    savedAt: timestamp,
  });
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Buscar pessoa", exact: true })
    .fill("Ana");
  await expect(dialog.getByRole("option", { name: /Ana Silva/ })).toBeVisible();
  await page.screenshot({
    path: ".preview-artifacts/member-dialog-before-overlay.png",
  });
  await dialog
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click({ timeout: 3000 });
  await expect(
    dialog.getByLabel("Nome da pessoa", { exact: true }),
  ).toHaveValue("Ana");
  await expect(dialog.getByLabel("Apelido", { exact: true })).toBeVisible();
});

test("busca de atleta pagina, mantém foco e apresenta dropdown acessível por mouse", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop aprovado");
  const f = await fixture(page);
  for (let n = 10; n < 35; n++)
    f.persons.set(id(n), {
      ...emptyPerson(id(n)),
      coach: true,
      name: `Ana ${String(n).padStart(2, "0")}`,
      version: 1,
      savedAt: timestamp,
    });
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const search = dialog.getByRole("combobox", {
    name: "Buscar pessoa",
    exact: true,
  });
  await search.fill("Ana");
  await expect(dialog.getByRole("option")).toHaveCount(20);
  const scroll = await page.evaluate(() => scrollY);
  await search.press("ArrowDown");
  for (let n = 0; n < 19; n++) await search.press("ArrowDown");
  await expect(search).toHaveAttribute("aria-activedescendant", /19$/);
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await dialog
    .getByRole("button", { name: "Próxima página", exact: true })
    .click();
  await expect(dialog.getByRole("option")).toHaveCount(5);
  const popup = await dialog.locator(".person-picker-options").boundingBox();
  expect(popup!.y).toBeGreaterThanOrEqual(0);
  expect(popup!.y + popup!.height).toBeLessThanOrEqual(768);
  const report = await new AxeBuilder({ page })
    .include("dialog[open]")
    .analyze();
  expect(report.violations).toEqual([]);
  await info.attach("dialog-axe", {
    body: JSON.stringify({
      violations: report.violations,
      incomplete: report.incomplete,
    }),
    contentType: "application/json",
  });
  await page.screenshot({
    path: ".preview-artifacts/member-dialog-search-desktop.png",
  });
  await dialog.getByRole("option", { name: /^Ana 30/ }).click();
  await expect(
    dialog.getByLabel("Nome da pessoa", { exact: true }),
  ).toHaveValue("Ana 30");
});

test("busca de pessoa falha e permite tentar novamente dentro do diálogo", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop aprovado");
  const f = await fixture(page);
  f.persons.set(id(10), {
    ...emptyPerson(id(10)),
    coach: true,
    name: "Ana Silva",
    version: 1,
    savedAt: timestamp,
  });
  let fail = true;
  await page.route(/\/api\/people\?/, (route) => {
    if (fail) {
      fail = false;
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "access_unavailable", message: "Busca indisponível" },
        },
      });
    }
    return route.fallback();
  });
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const search = dialog.getByRole("combobox", {
    name: "Buscar pessoa",
    exact: true,
  });
  await search.fill("Ana");
  await expect(dialog.getByRole("alert")).toContainText("Busca indisponível");
  await dialog
    .getByRole("button", { name: "Tentar novamente", exact: true })
    .click({ timeout: 3000 });
  await expect(dialog.getByRole("option", { name: /Ana Silva/ })).toBeVisible();
  await expect(search).toBeFocused();
});

test("ACK de pessoa seguido de GET falho retoma apenas leitura e não cadastra novamente", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop aprovado");
  const f = await fixture(page);
  let reads = 0,
    posts = 0;
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname === "/api/people" &&
      request.method() === "POST"
    )
      posts++;
  });
  await page.route(/\/api\/people\/[0-9a-f-]+$/, (route) => {
    reads++;
    return reads === 1
      ? route.fulfill({
          status: 503,
          json: {
            error: {
              code: "access_unavailable",
              message: "Leitura indisponível",
            },
          },
        })
      : route.fallback();
  });
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Ana Nova");
  await savePersonOnly(page);
  await expect(
    page.getByText("Envio não confirmado", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toBe(1);
  expect(reads).toBe(2);
  expect(f.persons.size).toBe(1);
  expect(f.roster.size).toBe(1);
});
test("elenco ordenado, técnico na mesma pessoa, assistente e retomada", async ({
  page,
}, info) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "00");
  await newAthlete(page, "Bia Souza", "0");
  const rows = page.getByTestId("roster-row");
  await expect(rows.first()).toContainText("Bia Souza");
  await expect(rows.nth(1)).toContainText("Ana Silva");
  await page
    .getByRole("button", { name: "Adicionar técnico", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Buscar pessoa", exact: true })
    .fill("Ana Silva");
  await page.getByRole("option", { name: /Ana Silva/ }).click();
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Ana Silva",
  );
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  expect(f.persons.size).toBe(2);
  expect(
    [...f.persons.values()].find((p) => p.name === "Ana Silva"),
  ).toMatchObject({ coach: true, athlete: { sex: "female" } });
  await page
    .getByRole("button", { name: "Adicionar assistente", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /^(Criar nova pessoa|Cadastrar novo atleta)$/,
      exact: true,
    })
    .click();
  await page
    .getByLabel("Nome da pessoa", { exact: true })
    .fill("Carla Técnica");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  expect(f.staff.size).toBe(2);
  await page.reload();
  await page
    .getByRole("button", { name: "Expandir Lobos", exact: true })
    .click();
  await expect(page.getByText("Carla Técnica", { exact: true })).toBeVisible();
  if (info.project.name === "mobile")
    await page
      .getByRole("button", { name: "Voltar às equipes", exact: true })
      .click();
  await page
    .getByRole("button", { name: "Expandir Lobos B", exact: true })
    .click();
  await expect(
    page.getByText("Nenhum atleta neste elenco.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Buscar pessoa", exact: true })
    .fill("Ana Silva");
  await page.getByRole("option", { name: /Ana Silva/ }).click();
  await page.getByLabel("Camisa", { exact: true }).fill("12");
  await page
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("vínculo ativo");
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Cancelar edição", exact: true })
    .click();
  if (info.project.name === "mobile")
    await page
      .getByRole("button", { name: "Voltar às equipes", exact: true })
      .click();
  await page
    .getByRole("button", { name: "Expandir Lobos", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Elenco de Lobos", exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("roster-row")).toHaveCount(2);
  if (info.project.name === "mobile")
    await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `.preview-artifacts/pessoas-${info.project.name}.png`,
    fullPage: true,
  });
  await chooseAction(page, "Encerrar vínculo de Bia Souza");
  await page
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  await expect(page.getByTestId("roster-row")).toHaveCount(1);
  await page.getByLabel("Mostrar vínculos encerrados", { exact: true }).check();
  await expect(
    page.getByTestId("roster-row").filter({ hasText: "Bia Souza" }),
  ).toContainText("Encerrado");
  await page.getByRole("button", { name: /^Encerrar assistente / }).click();
  await page
    .getByRole("button", { name: "Salvar vínculo", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Adicionar assistente", exact: true }),
  ).toBeEnabled();
  expect([...f.staff.values()].filter((s) => !s.active)).toHaveLength(1);
});
test("inscrição aceita vários técnicos e assistentes ativos", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Verificação desktop da comissão técnica",
  );
  const f = await fixture(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  const headButton = page.getByRole("button", {
    name: "Adicionar técnico",
    exact: true,
  });
  const assistantButton = page.getByRole("button", {
    name: "Adicionar assistente",
    exact: true,
  });
  const addStaff = async (role: "técnico" | "assistente", name: string) => {
    await page
      .getByRole("button", { name: `Adicionar ${role}`, exact: true })
      .click();
    await page
      .getByRole("button", {
        name: /^(Criar nova pessoa|Cadastrar novo atleta)$/,
        exact: true,
      })
      .click();
    await page.getByLabel("Nome da pessoa", { exact: true }).fill(name);
    await page
      .getByRole("button", { name: "Salvar pessoa", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Salvar vínculo", exact: true })
      .click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  };
  await addStaff("técnico", "Diego de Souza da Silva");
  await addStaff("assistente", "Vinícius Kunzendorff");
  await expect(headButton).toBeEnabled();
  await expect(assistantButton).toBeEnabled();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await addStaff("técnico", "Maria Almeida de Oliveira");
  await addStaff("assistente", "Carla Técnica");
  await expect(headButton).toBeEnabled();
  await expect(assistantButton).toBeEnabled();
  expect(
    [...f.staff.values()].filter((s) => s.active && s.role === "head"),
  ).toHaveLength(2);
  expect(
    [...f.staff.values()].filter((s) => s.active && s.role === "assistant"),
  ).toHaveLength(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("homônimos exigem nova identidade explícita sem renomear", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "1");
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /^(Criar nova pessoa|Cadastrar novo atleta)$/,
      exact: true,
    })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Ana Silva");
  await page.getByLabel("Camisa", { exact: true }).fill("2");
  await savePersonOnly(page);
  await expect(page.getByRole("alert")).toContainText(
    "Confirme outra identidade",
  );
  await page
    .getByLabel("Confirmo que é outra pessoa com o mesmo nome", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  expect([...f.persons.values()].map((p) => p.name)).toEqual([
    "Ana Silva",
    "Ana Silva",
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new Set([...f.roster.values()].map((r) => r.personId)).size).toBe(2);
});

test("vários atletas podem ficar sem camisa e números informados vêm primeiro", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  await newAthlete(page, "Ana sem número", "");
  await newAthlete(page, "Bia sem número", "");
  await newAthlete(page, "Carla com zero", "0");
  const rows = page.getByTestId("roster-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Carla com zero");
  await expect(rows.filter({ hasText: "Sem camisa" })).toHaveCount(2);
});
for (const width of [1366, 1920])
  test(`pessoa e camisa em formulário aberto e compacto ${width}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "Recorte desktop");
    const f = await fixture(page);
    await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
    await open(page);
    await newAthlete(page, "Ana Silva", "00");
    const originalRoster = [...f.roster.values()][0];
    f.roster.set(id(900), {
      ...originalRoster,
      id: id(900),
      active: false,
      jersey: "23",
    });
    await expect(
      page.getByRole("button", {
        name: "Editar camisa de Ana Silva",
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    for (const label of [
      "Apelido",
      "Altura (cm)",
      "Peso (kg)",
      "Data completa de nascimento",
      "Registro federativo",
      "Camisa",
    ])
      await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
    await expect(dialog.locator("details")).toHaveCount(0);
    const date = dialog.getByLabel("Data completa de nascimento", {
      exact: true,
    });
    const year = dialog.getByRole("spinbutton", {
      name: "Ano público de nascimento",
    });
    await year.fill("2004");
    await date.fill("2003-02-12");
    await expect(year).toHaveValue("2003");
    await expect(year).not.toBeEditable();
    await date.fill("");
    await expect(year).toBeEditable();
    await expect(year).toHaveValue("");
    await year.fill("2004");
    const height = await dialog
      .getByLabel("Altura (cm)", { exact: true })
      .boundingBox();
    const weight = await dialog
      .getByLabel("Peso (kg)", { exact: true })
      .boundingBox();
    expect(height!.width).toBeLessThan(200 * 1.5);
    expect(Math.abs(height!.y - weight!.y)).toBeLessThan(2);
    await dialog.getByLabel("Altura (cm)", { exact: true }).fill("180.5");
    await dialog.getByLabel("Camisa", { exact: true }).fill("0");
    const saveBox = await dialog
      .getByRole("button", { name: "Salvar pessoa", exact: true })
      .boundingBox();
    expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(
      width === 1366 ? 744 : 1056,
    );
    const cancelBox = await dialog
      .getByRole("button", { name: "Cancelar edição", exact: true })
      .boundingBox();
    expect(cancelBox!.y + cancelBox!.height).toBeLessThanOrEqual(
      width === 1366 ? 744 : 1056,
    );
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(scan.violations).toEqual([]);
    await page.screenshot({
      path: `.preview-artifacts/person-compact-${width}.png`,
      fullPage: true,
    });
    await page.route("**/api/roster", async (route) => {
      if (route.request().method() === "POST")
        await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fallback();
    });
    await savePersonOnly(page);
    await expect(
      page.getByText("Pessoa salva.", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "Ana Silva" })
        .getByRole("cell")
        .first(),
    ).toHaveText("0");
    expect([...f.persons.values()][0].heightCm).toBe(180.5);
    expect([...f.roster.values()][0].jersey).toBe("0");
    expect(f.roster.get(id(900))!.jersey).toBe("23");
  });

test("pessoa e camisa retomam falha parcial sem repetir POSTs já confirmados", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "00");
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("182");
  await page.getByLabel("Camisa", { exact: true }).fill("12");
  let rosterPosts = 0,
    personPosts = 0,
    failRead = true;
  const ids: string[] = [];
  await page.route("**/api/people", async (route) => {
    if (route.request().method() === "POST") personPosts++;
    await route.fallback();
  });
  await page.route("**/api/roster", async (route) => {
    if (route.request().method() === "POST") {
      rosterPosts++;
      ids.push(route.request().postDataJSON().commandId);
      if (rosterPosts === 1)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "access_unavailable",
              message: "Falha transitória da camisa",
            },
          },
        });
    }
    return route.fallback();
  });
  await page.route("**/api/roster/*", async (route) => {
    if (rosterPosts === 2 && failRead) {
      failRead = false;
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "access_unavailable",
            message: "Leitura temporariamente indisponível",
          },
        },
      });
    }
    return route.fallback();
  });
  await savePersonOnly(page);
  await expect(page.getByRole("alert")).toContainText(
    "dados globais da pessoa já foram salvos",
  );
  await expect(
    page.getByLabel("Nome da pessoa", { exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Leitura temporariamente indisponível",
  );
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByText("Pessoa salva.", { exact: true })).toBeVisible();
  expect(personPosts).toBe(1);
  expect(rosterPosts).toBe(2);
  expect(ids[0]).toBe(ids[1]);
  expect([...f.persons.values()][0].heightCm).toBe(182);
  expect([...f.roster.values()][0].jersey).toBe("12");
});

test("camisa duplicada preserva pessoa salva e corrige no mesmo formulário", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "00");
  await newAthlete(page, "Bia Silva", "1");
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("183");
  await page.getByLabel("Camisa", { exact: true }).fill("1");
  await savePersonOnly(page);
  await expect(page.getByRole("alert")).toContainText(
    "dados globais da pessoa já foram salvos",
  );
  await expect(
    page.getByRole("button", { name: "Repetir o mesmo envio", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Altura (cm)", { exact: true })).toHaveValue(
    "183",
  );
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("1");
  await page.getByLabel("Camisa", { exact: true }).fill("0");
  const version = [...f.persons.values()].find(
    (p) => p.name === "Ana Silva",
  )!.version;
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(page.getByText("Pessoa salva.", { exact: true })).toBeVisible();
  expect(
    [...f.persons.values()].find((p) => p.name === "Ana Silva")!.version,
  ).toBe(version);
});

test("reautenticação entre pessoa e camisa preserva a etapa pendente", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "00");
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("185");
  await page.getByLabel("Camisa", { exact: true }).fill("8");
  let personPosts = 0,
    rosterPosts = 0;
  const attempts: string[] = [];
  await page.route("**/api/people", async (r) => {
    if (r.request().method() === "POST") personPosts++;
    return r.fallback();
  });
  await page.route("**/api/roster", async (r) => {
    if (r.request().method() === "POST") {
      rosterPosts++;
      attempts.push(r.request().postDataJSON().commandId);
      if (rosterPosts === 1) f.expire();
    }
    return r.fallback();
  });
  await savePersonOnly(page);
  await expect(
    page.getByRole("heading", { name: "Acesso administrativo", exact: true }),
  ).toBeVisible();
  await page.getByLabel("E-mail", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("8");
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByText("Pessoa salva.", { exact: true })).toBeVisible();
  expect(personPosts).toBe(1);
  expect(rosterPosts).toBe(2);
  expect(attempts[0]).toBe(attempts[1]);
});

test("envio incerto e conflito mantêm edição e comandos corretos", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "00");
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page.getByLabel("Camisa", { exact: true }).fill("7");
  f.setMode("uncertain");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page.getByText("Envio não confirmado", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByText("Pessoa salva.", { exact: true })).toBeVisible();
  expect(f.attempts).toHaveLength(2);
  expect(f.attempts[0]).toBe(f.attempts[1]);
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page.getByLabel("Camisa", { exact: true }).fill("8");
  f.setMode("conflict");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("8");
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Recarregar cadastro", exact: true })
    .click();
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("7");
  await page
    .getByRole("button", { name: "Cancelar edição", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  await page
    .getByLabel("Nome da pessoa", { exact: true })
    .fill("Minha correção");
  f.setMode("conflict");
  await savePersonOnly(page);
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Minha correção",
  );
  await expect(
    page.getByRole("button", { name: "Salvar pessoa", exact: true }),
  ).toBeDisabled();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Recarregar cadastro", exact: true })
    .click();
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Outra sessão",
  );
});
test("guardas e reautenticação preservam cadastro contextual", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /^(Criar nova pessoa|Cadastrar novo atleta)$/,
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Sexo privado", { exact: true })).toHaveValue(
    "female",
  );
  await expect(
    page.getByRole("checkbox", { name: "Atleta", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Nome da pessoa", { exact: true })
    .fill("Trabalho pendente");
  page.once("dialog", (d) => d.dismiss());
  await page
    .getByRole("button", { name: "Fechar diálogo", exact: true })
    .click();
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Trabalho pendente",
  );
  f.expire();
  await savePersonOnly(page);
  await expect(page.getByLabel("Senha", { exact: true })).toBeVisible();
  await page.getByLabel("E-mail", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Trabalho pendente",
  );
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.persons.size).toBe(1);
  expect(f.roster.size).toBe(1);
});

test("cadastro único permite camisa vazia e recupera falha do vínculo sem repetir pessoa", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Sem Camisa", "");
  expect([...f.roster.values()][0].jersey).toBeNull();
  let peoplePosts = 0,
    rosterPosts = 0,
    failRead = true;
  const rosterCommands: string[] = [];
  await page.route("**/api/people", async (r) => {
    if (r.request().method() === "POST") peoplePosts++;
    return r.fallback();
  });
  await page.route("**/api/roster", async (r) => {
    if (r.request().method() === "POST") {
      rosterPosts++;
      rosterCommands.push(r.request().postDataJSON().commandId);
      if (rosterPosts === 1)
        return r.fulfill({
          status: 503,
          json: {
            error: { code: "access_unavailable", message: "Falha ao vincular" },
          },
        });
    }
    return r.fallback();
  });
  await page.route("**/api/roster/*", async (r) => {
    if (rosterPosts === 2 && failRead) {
      failRead = false;
      return r.fulfill({
        status: 503,
        json: {
          error: {
            code: "access_unavailable",
            message: "Leitura do vínculo indisponível",
          },
        },
      });
    }
    return r.fallback();
  });
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Bia Vínculo");
  await page.getByLabel("Camisa", { exact: true }).fill("00");
  await savePersonOnly(page);
  await expect(page.getByRole("alert")).toContainText(
    "dados globais da pessoa já foram salvos",
  );
  await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue("00");
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Leitura do vínculo indisponível",
  );
  await page
    .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(peoplePosts).toBe(1);
  expect(rosterPosts).toBe(2);
  expect(rosterCommands[0]).toBe(rosterCommands[1]);
  expect(f.persons.size).toBe(2);
  expect(f.roster.size).toBe(2);
});

test("camisa repetida no novo cadastro corrige no mesmo formulário sem duplicar pessoa", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Existente", "1");
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Bia Nova");
  await page.getByLabel("Camisa", { exact: true }).fill("1");
  await savePersonOnly(page);
  await expect(page.getByRole("alert")).toContainText("camisa repetida");
  const person = [...f.persons.values()].find((p) => p.name === "Bia Nova")!;
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Bia Nova",
  );
  await page.getByLabel("Camisa", { exact: true }).fill("0");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.persons.size).toBe(2);
  expect(f.persons.get(person.id)!.version).toBe(person.version);
  expect(
    [...f.roster.values()].find((r) => r.personId === person.id)!.jersey,
  ).toBe("0");
});

for (const [committed, expireDuringReload, failReadDuringReload] of [
  [true, false, false],
  [true, true, false],
  [false, false, false],
  [false, true, false],
  [true, false, true],
  [false, false, true],
]) {
  test(`recarga recupera vínculo ${committed ? "comitado" : "não comitado"} sem ACK${expireDuringReload ? " com reautenticação" : failReadDuringReload ? " após falha de leitura" : ""}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "Recorte desktop");
    const f = await fixture(page);
    let peoplePosts = 0;
    const rosterCommands: SaveRoster[] = [];
    await page.route("**/api/people", async (r) => {
      if (r.request().method() === "POST") peoplePosts++;
      return r.fallback();
    });
    await page.route("**/api/roster", async (r) => {
      if (r.request().method() === "POST") {
        rosterCommands.push(r.request().postDataJSON());
        if (rosterCommands.length === 1) {
          if (committed) f.setMode("uncertain");
          else
            return r.fulfill({
              status: 503,
              json: {
                error: {
                  code: "access_unavailable",
                  message: "Resposta indisponível",
                },
              },
            });
        }
      }
      return r.fallback();
    });
    await open(page);
    await page
      .getByRole("button", { name: "Adicionar atleta", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
      .click();
    await page
      .getByLabel("Nome da pessoa", { exact: true })
      .fill("Ana ACK perdido");
    await page.getByLabel("Camisa", { exact: true }).fill("00");
    await savePersonOnly(page);
    await expect(page.getByRole("alert")).toContainText(
      "dados globais da pessoa já foram salvos",
    );
    expect(f.roster.size).toBe(committed ? 1 : 0);
    const original = rosterCommands[0];
    if (expireDuringReload || failReadDuringReload) {
      let expireRead = true;
      await page.route(`**/api/roster/${original.entry.id}`, (r) => {
        if (expireRead) {
          expireRead = false;
          return r.fulfill({
            status: expireDuringReload ? 401 : 503,
            json: {
              error: {
                code: expireDuringReload
                  ? "invalid_session"
                  : "access_unavailable",
                message: "Falha na leitura durante recarga",
              },
            },
          });
        }
        return r.fallback();
      });
    }
    page.once("dialog", (d) => d.accept());
    await page
      .getByRole("button", { name: "Recarregar cadastro", exact: true })
      .click();
    if (failReadDuringReload) {
      await expect(page.getByRole("alert")).toContainText(
        "Falha na leitura durante recarga",
      );
      await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue(
        "00",
      );
      page.once("dialog", (d) => d.accept());
      await page
        .getByRole("button", { name: "Recarregar cadastro", exact: true })
        .click();
    }
    if (expireDuringReload) {
      await expect(page.getByLabel("Senha", { exact: true })).toBeVisible();
      await page
        .getByLabel("E-mail", { exact: true })
        .fill("admin@example.test");
      await page.getByLabel("Senha", { exact: true }).fill("fixture-password");
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue(
        "00",
      );
      await page
        .getByRole("button", { name: "Repetir o mesmo envio", exact: true })
        .click();
    } else {
      await expect(
        page.getByLabel("Nome da pessoa", { exact: true }),
      ).toBeEnabled();
      await expect(page.getByLabel("Camisa", { exact: true })).toHaveValue(
        "00",
      );
      await page
        .getByRole("button", { name: "Salvar pessoa", exact: true })
        .click();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(peoplePosts).toBe(1);
    expect(rosterCommands).toHaveLength(
      committed && !expireDuringReload ? 1 : 2,
    );
    expect(
      rosterCommands.every(
        (c) => JSON.stringify(c) === JSON.stringify(original),
      ),
    ).toBe(true);
    expect(f.persons.size).toBe(1);
    expect(f.roster.size).toBe(1);
    expect(f.roster.get(original.entry.id)!.version).toBe(1);
  });
}

test("ficha manual só publica após o vínculo e retoma o mesmo recibo", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Ana Ficha");
  await page.getByLabel("Altura (cm)", { exact: true }).fill("188");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  const review = page.getByRole("dialog", {
    name: "Publicar os dados do perfil?",
  });
  await expect(review.getByRole("button", { name: "Só salvar" })).toBeFocused();
  await expect(review).toContainText("188cm");
  await review.getByRole("button", { name: "Voltar à edição" }).click();
  expect(f.persons.size).toBe(0);
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  f.failProfile(503);
  await review.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(
    page.getByText("Cadastro salvo. Publicação pendente", { exact: true }),
  ).toBeVisible();
  expect(f.persons.size).toBe(1);
  expect(f.roster.size).toBe(1);
  expect(f.published.size).toBe(1);
  await page
    .getByRole("button", { name: "Retomar publicação", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Perfil publicado." }),
  ).toBeVisible();
  expect(f.profileAttempts).toHaveLength(2);
  expect(f.profileAttempts[0]).toEqual(f.profileAttempts[1]);

  await page
    .getByRole("button", { name: "Editar pessoa Ana Ficha", exact: true })
    .click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("190");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Cadastro salvo e ficha atualizada no site." }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect([...f.published.values()][0].person.heightCm).toBe(190);
  expect([...f.persons.values()][0].heightCm).toBe(190);

  await page
    .getByRole("button", { name: "Editar pessoa Ana Ficha", exact: true })
    .click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("191");
  f.failProfile(409);
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page.getByText("Cadastro salvo. Publicação pendente", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Conferir dados novamente" }).click();
  await expect(
    page.getByRole("heading", { name: "Publicação do perfil" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Dados públicos do perfil" }),
  ).toContainText("191");
  expect([...f.published.values()][0].person.heightCm).toBe(190);
});

test("lote retoma o mesmo recibo e separa cadastro que mudou", async ({
  page,
}) => {
  await fixture(page);
  const people = [91, 92, 93].map((n) => ({
    personId: id(n),
    personVersion: 3,
    person: draftProfile({
      ...emptyPerson(id(n)),
      name: "Ficha " + n,
      heightCm: 170 + (n % 10),
    }).metadata,
  }));
  await page.route("**/api/people/profile-batch", (route) =>
    route.fulfill({ json: { items: people, next: null } }),
  );
  const commands: {
    commandId: string;
    personId: string;
    initialBatch: boolean;
  }[] = [];
  await page.route("**/api/people/*/profile", (route) => {
    const command = route.request().postDataJSON();
    commands.push(command);
    expect(command.initialBatch).toBe(true);
    if (commands.length === 2)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Falha transitória" } },
      });
    if (command.personId === id(93))
      return route.fulfill({
        status: 409,
        json: { error: { message: "Cadastro mudou" } },
      });
    return route.fulfill({
      json: {
        commandId: command.commandId,
        personId: command.personId,
        personVersion: 3,
        version: 1,
        confirmedAt: timestamp,
      },
    });
  });
  await open(page);
  await chooseAction(page, "Publicar fichas de jogadores");
  const dialog = page.getByRole("dialog", {
    name: "Publicar fichas de jogadores",
  });
  await dialog
    .getByRole("button", { name: "Carregar fichas para conferência" })
    .click();
  await expect(dialog.locator("li")).toHaveCount(3);
  expect(commands).toHaveLength(0);
  await dialog.getByRole("button", { name: "Publicar 3 fichas" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Falha transitória");
  await expect(dialog.getByRole("status")).toContainText(
    "1 publicadas · 2 pendentes",
  );
  await dialog
    .getByRole("button", { name: "Retomar fichas pendentes" })
    .click();
  await expect(dialog.getByRole("status")).toContainText(
    "2 publicadas · 0 pendentes · 1 para nova conferência",
  );
  expect(commands.map((command) => command.personId)).toEqual([
    id(91),
    id(92),
    id(92),
    id(93),
  ]);
  expect(commands[1].commandId).toBe(commands[2].commandId);
});

test("recusa da camisa mantém a publicação escolhida no novo cadastro", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Existente", "1");
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Bia Nova");
  await page.getByLabel("Camisa", { exact: true }).fill("1");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await page.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(page.getByRole("alert")).toContainText("camisa repetida");
  expect(f.published.size).toBe(0);
  await page.getByLabel("Camisa", { exact: true }).fill("2");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Perfil publicado." }),
  ).toBeVisible();
  expect(f.persons.size).toBe(2);
  expect(f.published.size).toBe(1);
});

test("salvar sem mudanças atualiza a ficha publicada que ficou para trás", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  await page.getByLabel("Nome da pessoa", { exact: true }).fill("Ana Ficha");
  await page.getByLabel("Apelido", { exact: true }).fill("teste");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await page.getByRole("button", { name: "Salvar e publicar" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Perfil publicado." }),
  ).toBeVisible();
  const card = [...f.published.values()][0];
  card.person = { ...card.person, nickname: "antigo" };
  const attempts = f.attempts.length;
  const edit = page.getByRole("button", {
    name: "Editar pessoa Ana Ficha",
    exact: true,
  });
  await edit.click();
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Cadastro salvo e ficha atualizada no site." }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect([...f.published.values()][0].person.nickname).toBe("teste");
  expect(f.attempts).toHaveLength(attempts);

  await edit.click();
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Pessoa salva.", { exact: true })).toBeVisible();
  expect(f.profileAttempts).toHaveLength(2);

  const stale = [...f.published.values()][0];
  stale.person = { ...stale.person, nickname: "antigo" };
  await edit.click();
  await page.getByLabel(/Registro federativo/).fill("123456");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Cadastro salvo e ficha atualizada no site." }),
  ).toBeVisible();
  expect([...f.published.values()][0].person.nickname).toBe("teste");
  expect(f.attempts).toHaveLength(attempts + 1);
});

test("editar atleta sem ficha publicada pergunta e aceita só salvar", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Ficha", "1");
  const edit = page.getByRole("button", {
    name: "Editar pessoa Ana Ficha",
    exact: true,
  });
  await edit.click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("180");
  await savePersonOnly(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.profileAttempts).toHaveLength(0);
  expect([...f.persons.values()][0].heightCm).toBe(180);

  await page.route(/\/api\/people\/[^/]+\/profile$/, (route) =>
    route.fulfill({ status: 503, json: { error: { message: "Fora do ar." } } }),
  );
  await edit.click();
  await page.getByLabel("Altura (cm)", { exact: true }).fill("181");
  await page
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  const review = page.getByRole("dialog", {
    name: "Publicar os dados do perfil?",
  });
  await expect(review).toContainText("Publicação indisponível");
  await expect(
    review.getByRole("button", { name: "Salvar e publicar" }),
  ).toBeDisabled();
  await review.getByRole("button", { name: "Só salvar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect([...f.persons.values()][0].heightCm).toBe(181);
});

test("diálogo nomeia a ação e a busca avisa quem já está no elenco", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "1");
  await chooseAction(page, "Encerrar vínculo de Ana Silva");
  await expect(
    page.getByRole("dialog", { name: "Encerrar vínculo · Lobos" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancelar edição" }).click();
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page.getByRole("option", { name: /Ana Silva/ }).click();
  await expect(page.getByRole("alert")).toContainText("já está neste elenco");
});

test("trocar o nome desfaz a confirmação de homônimo", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte desktop");
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "1");
  await newAthlete(page, "Bia Souza", "2");
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cadastrar novo atleta", exact: true })
    .click();
  const name = page.getByLabel("Nome da pessoa", { exact: true });
  const confirm = page.getByLabel(
    "Confirmo que é outra pessoa com o mesmo nome",
    { exact: true },
  );
  await name.fill("Ana Silva");
  await savePersonOnly(page);
  await confirm.check();
  await expect(confirm).toBeFocused();
  await name.fill("Bia Souza");
  await expect(confirm).toHaveCount(0);
  await savePersonOnly(page);
  await expect(confirm).not.toBeChecked();
  expect(f.persons.size).toBe(2);
});

test("camisa muda na própria lista, com Enter, clique fora, Escape e recusa", async ({
  page,
}, info) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "4");
  await newAthlete(page, "Bia Souza", "5");
  const jersey = (name: string) =>
    [...f.roster.values()].find(
      (r) => f.persons.get(r.personId)!.name === name,
    )!.jersey;
  const cell = (name: string) =>
    page.getByRole("button", { name: `alterar camisa de ${name}` });
  const field = (name: string) =>
    page.getByRole("textbox", { name: `Camisa de ${name}`, exact: true });

  await cell("Ana Silva").click();
  await expect(field("Ana Silva")).toBeFocused();
  await field("Ana Silva").fill("00");
  await page.keyboard.press("Enter");
  await expect(cell("Ana Silva")).toHaveText("00");
  await expect(cell("Ana Silva")).toBeFocused();
  expect(jersey("Ana Silva")).toBe("00");

  // Clicking the next athlete saves this one and opens the other at once.
  await cell("Ana Silva").click();
  await field("Ana Silva").fill("12");
  await cell("Bia Souza").click();
  await expect(field("Bia Souza")).toBeFocused();
  await expect(cell("Ana Silva")).toHaveText("12");
  expect(jersey("Ana Silva")).toBe("12");

  // A repeated number stays open with the reason beside the athlete.
  await field("Bia Souza").fill("12");
  await page.keyboard.press("Enter");
  const row = page.getByTestId("roster-row").filter({ hasText: "Bia Souza" });
  await expect(row.getByRole("alert")).toContainText("camisa repetida");
  await expect(field("Bia Souza")).toHaveValue("12");
  await scanAccessibility(page, info, "roster-jersey-refused");
  await field("Bia Souza").focus();
  await page.keyboard.press("Escape");
  await expect(cell("Bia Souza")).toHaveText("5");
  await expect(row.getByRole("alert")).toHaveCount(0);
  expect(jersey("Bia Souza")).toBe("5");
});

test("camisa com resposta perdida repete o mesmo envio e conflito relê a lista", async ({
  page,
}) => {
  const f = await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "4");
  const cell = page.getByRole("button", {
    name: "alterar camisa de Ana Silva",
  });
  const field = page.getByRole("textbox", {
    name: "Camisa de Ana Silva",
    exact: true,
  });
  const alert = page.getByTestId("roster-row").getByRole("alert");
  f.setMode("uncertain");
  await cell.click();
  await field.fill("8");
  await field.press("Enter");
  await expect(alert).toContainText("Não salvo.");
  await field.press("Enter");
  await expect(cell).toHaveText("8");
  expect(f.attempts).toHaveLength(2);
  expect(f.attempts[0]).toBe(f.attempts[1]);

  f.setMode("conflict");
  await cell.click();
  await field.fill("9");
  await field.press("Enter");
  // The other session's number is shown, and a second Enter cannot replace it.
  await expect(alert).toContainText("Camisa 9 não salva.");
  await expect(alert).toContainText("alterado em outra sessão");
  await expect(field).toHaveCount(0);
  await expect(cell).toHaveText("7");
  await expect(cell).toBeFocused();
  expect(f.attempts).toHaveLength(1);
  await cell.click();
  await field.fill("9");
  await field.press("Enter");
  await expect(cell).toHaveText("9");
});

test("meia tela mantém equipes e elenco lado a lado com linhas compactas", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "Recorte de computador");
  await fixture(page);
  await open(page);
  await newAthlete(page, "Ana Silva", "4");
  for (const width of [936, 683]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(
      page.getByRole("button", { name: "Voltar às equipes", exact: true }),
    ).toBeHidden();
    const list = await page
      .getByRole("region", { name: "Equipes inscritas", exact: true })
      .boundingBox();
    const row = await page.getByTestId("roster-row").boundingBox();
    expect(row!.x).toBeGreaterThan(list!.x + list!.width);
    expect(row!.height).toBeLessThanOrEqual(34);
    expect(row!.y).toBeLessThan(330);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await scanAccessibility(page, info, `roster-half-screen-${width}`);
  }
  // Another team is one click away, without going back to the list.
  await page
    .getByRole("button", { name: "Expandir Lobos B", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Elenco de Lobos B", exact: true }),
  ).toBeVisible();
});

test("Enter cadastra o nome digitado quando ninguém é encontrado", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  await page
    .getByRole("button", { name: "Adicionar atleta", exact: true })
    .click();
  const search = page.getByRole("combobox", {
    name: "Buscar pessoa",
    exact: true,
  });
  await search.fill("Atleta Nova");
  await expect(
    page.getByRole("button", { name: "Cadastrar “Atleta Nova”", exact: true }),
  ).toBeVisible();
  await search.press("Enter");
  await expect(page.getByLabel("Nome da pessoa", { exact: true })).toHaveValue(
    "Atleta Nova",
  );
});

test("retirar o papel de técnico e recuperar os dados de atleta desmarcado", async ({
  page,
}) => {
  const f = await fixture(page);
  f.persons.set(id(10), {
    ...emptyPerson(id(10)),
    coach: true,
    name: "Ana Silva",
    athlete: {
      sex: "female",
      birthDate: "2000-02-29",
      federationRegistration: "123456",
    },
    version: 1,
    savedAt: timestamp,
  });
  f.roster.set(id(20), {
    id: id(20),
    registrationId: id(5),
    personId: id(10),
    jersey: "7",
    active: true,
    version: 1,
  });
  await open(page);
  await page
    .getByRole("button", { name: "Editar pessoa Ana Silva", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const athlete = dialog.getByLabel("Atleta", { exact: true });
  const coach = dialog.getByLabel("Técnico", { exact: true });
  await athlete.uncheck();
  await coach.uncheck();
  await dialog
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Marque ao menos um papel",
  );
  await athlete.check();
  await dialog
    .getByRole("button", { name: "Salvar pessoa", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(f.persons.get(id(10))).toMatchObject({
    coach: false,
    athlete: { birthDate: "2000-02-29", federationRegistration: "123456" },
  });
});

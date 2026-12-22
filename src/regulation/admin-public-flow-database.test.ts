import { afterAll, beforeAll, beforeEach, afterEach, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { sheetPrintSchema } from "../games/sheet-print-contract";
import { transferContextSchema } from "../people/transfer-contract";
import { previewTransfer } from "../people/transfer";
import { createDefaultDefinition } from "./defaults";
import { defaultCompetitionSetup } from "./format";
import { liveCompetitionSourceSchema } from "./setup-provider";
import { regulationContextSchema } from "./persistence-contract";
import { previewRegulationDefinition } from "./persistence-contract";
import { buildCompetitionDefinition } from "./format";

// Admin changes followed up to the public projections, in one database with the
// publication fixture and a dispute configured only by the flexible setup.
const id = (n: number) =>
  `f9200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dispute = id(3),
  published = id(8),
  other = id(9),
  home = id(5),
  away = id(6);
let db: PGlite,
  commands = 9000;
const command = () => id(++commands);

async function run(role: "authenticated" | "anon", sql: string, args: unknown) {
  await db.exec(
    `savepoint call; set local role ${role}; set local request.jwt.claim.sub='${role === "anon" ? "" : id(98)}';`,
  );
  try {
    const { rows } = await db.query<{ value: never }>(
      `select ${sql} as value`,
      Array.isArray(args) ? args : [args],
    );
    await db.exec("reset role; release savepoint call;");
    return rows[0].value as never;
  } catch (error) {
    await db.exec("rollback to savepoint call; reset role;");
    throw error;
  }
}
const admin = <T>(name: string, value: unknown) =>
  run("authenticated", `public.${name}($1::jsonb)`, [
    JSON.stringify(value),
  ]) as Promise<T>;
const anon = <T>(sql: string, ...args: unknown[]) =>
  run("anon", sql, args) as Promise<T>;
const one = async <T>(sql: string, ...args: unknown[]) =>
  (await db.query<{ value: T }>(sql, args)).rows[0].value;

const setup = (change: object = {}) =>
  one(
    "insert into private.competition_setups(dispute_id,version,document,actor_id,saved_at) values($1,1,$2::jsonb,$3,now()) on conflict(dispute_id) do update set document=excluded.document returning private.valid_competition_setup(document) as value",
    dispute,
    JSON.stringify({ ...defaultCompetitionSetup(), ...change }),
    id(98),
  );
const gameVersion = (game: string) =>
  one<number>("select version as value from public.games where id=$1", game);
const saveGame = async (game: string, change: object = {}) =>
  admin("save_game", {
    commandId: command(),
    expectedVersion: await gameVersion(game),
    game: {
      id: game,
      disputeId: dispute,
      homeRegistrationId: home,
      awayRegistrationId: away,
      date: null,
      time: null,
      venue: null,
      number: null,
      ...change,
    },
  });
type Occurrence = {
  head: { version: number; gameVersion: number; effect: unknown } | null;
  gameVersion: number;
  publicationVersion: number;
  contextFingerprint: string;
};
const occurrence = (game: string) =>
  run("authenticated", "public.get_game_occurrence_state($1)", [
    game,
  ]) as Promise<Occurrence>;
async function walkover(game: string) {
  const s = await occurrence(game);
  await admin("save_game_occurrence", {
    commandId: command(),
    disputeId: dispute,
    gameId: game,
    occurrenceId: id(700),
    expectedVersion: s.head?.version ?? 0,
    expectedGameVersion: s.gameVersion,
    expectedPublicationVersion: s.publicationVersion,
    expectedRegulationVersion: 0,
    expectedContextFingerprint: s.contextFingerprint,
    effect: { kind: "wo", winnerRegistrationId: home },
    reason: "Ausência da equipe",
    acknowledgeImpact: false,
  });
}
const publish = () =>
  run("authenticated", "public.publish_sheet_game(pg_temp.pu_command(1))", []);
const pending = () =>
  one<{ id: string }[]>(
    "select private.dispute_pending_games($1) as value",
    dispute,
  );

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(platform);
  for (const name of (await readdir("supabase/migrations"))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${name}`, "utf8"));
  const seed = await readFile("supabase/tests/publication.sql", "utf8");
  await db.exec(seed.slice(0, seed.indexOf("set local role anon;")));
  await db.exec(
    `insert into public.teams(id,name) values('${id(14)}','Away team'); update public.registrations set team_id='${id(14)}' where id='${away}';`,
  );
}, 30000);
afterAll(() => db.close());
beforeEach(() => db.exec("savepoint scenario"));
afterEach(() => db.exec("rollback to savepoint scenario"));

const membership = (change: object, version: number) =>
  admin("save_roster_entry", {
    commandId: command(),
    expectedVersion: version,
    entry: {
      id: id(111),
      registrationId: home,
      personId: id(211),
      jersey: "9",
      active: true,
      ...change,
    },
  });
async function transfer(destination: string) {
  const context = transferContextSchema.parse(
    await run("authenticated", "public.get_transfer_context($1,$2)", [
      id(111),
      destination,
    ]),
  );
  const value = {
    commandId: command(),
    disputeId: dispute,
    sourceEntryId: id(111),
    expectedSourceVersion: context.memberships.find((m) => m.id === id(111))!
      .version,
    destinationRegistrationId: destination,
    expectedDestinationVersion: context.registrations.find(
      (r) => r.id === destination,
    )!.version,
    expectedRegulationVersion: context.regulation.version,
    expectedContextFingerprint: context.contextFingerprint,
    newEntryId: command(),
    jersey: "9",
    reason: "Vínculo encerrado por engano",
    acknowledgeImpact: true,
  };
  return {
    preview: previewTransfer(value, context),
    save: () => admin<{ kind: string }>("transfer_roster_entry", value),
  };
}

it("reabre o vínculo encerrado na mesma equipe sem permissão de transferência", async () => {
  await membership({ active: false }, 1);
  const back = await transfer(home);
  expect(back.preview).toMatchObject({ ready: true, kind: "return" });
  expect(await back.save()).toMatchObject({ kind: "return" });
  const elsewhere = await transfer(away).catch((e) => e);
  expect(elsewhere.preview.ready).toBe(false);
});
it("libera a troca de equipe só quando o formato atual permite", async () => {
  expect(await setup()).toBe(true);
  const blocked = await transfer(away);
  expect(blocked.preview.needs).toBe("rule_required");
  await expect(blocked.save()).rejects.toThrow("transfer_not_allowed");
  expect(await setup({ transfers: "forbidden" })).toBe(true);
  expect((await transfer(away)).preview.needs).toBe("transfer_forbidden");
  expect(await setup({ transfers: "allowed" })).toBe(true);
  const allowed = await transfer(away);
  expect(allowed.preview).toMatchObject({ ready: true, kind: "transfer" });
  expect(await allowed.save()).toMatchObject({ kind: "transfer" });
  expect(await setup({ transfers: "sim" })).toBe(false);
});
it("não expõe a permissão de transferência na projeção pública estrita", async () => {
  await setup({ transfers: "allowed" });
  await publish();
  const source = await anon<{ configuration: object }>(
    "public.get_live_competition_source($1)",
    dispute,
  );
  expect(source.configuration).not.toHaveProperty("transfers");
  liveCompetitionSourceSchema.parse(source);
  expect(
    await setup({
      mode: "custom",
      customDefinition: { ...createDefaultDefinition(), transfers: "allowed" },
    }),
  ).toBe(true);
  const custom = await anon("public.get_live_competition_source($1)", dispute);
  expect(JSON.stringify(custom)).not.toContain("transfers");
  liveCompetitionSourceSchema.parse(custom);
});
it("mantém o W.O. ao editar o jogo, trocar o mando e concluir o campeonato", async () => {
  await setup();
  await walkover(other);
  await saveGame(other, {
    date: "2026-05-01",
    time: "10:00",
    venue: "Ginásio",
  });
  await saveGame(other, {
    homeRegistrationId: away,
    awayRegistrationId: home,
  });
  const state = await occurrence(other);
  expect(state.head).toMatchObject({
    version: 3,
    gameVersion: state.gameVersion,
    effect: { kind: "wo", winnerRegistrationId: home },
  });
  expect((await pending()).map((g) => g.id)).toEqual([published]);
  const context = regulationContextSchema.parse(
      await one("select private.regulation_context($1) as value", dispute),
    ),
    { definition } = await buildCompetitionDefinition(
      dispute,
      defaultCompetitionSetup(),
      { registrationIds: context.registrationIds, games: context.games },
    );
  expect(
    previewRegulationDefinition(definition, context, dispute, 1).games.find(
      (g) => g.gameId === other,
    )!.state,
  ).toBe("awarded");
  await publish();
  expect(await pending()).toEqual([]);
  // The structure in use decides: without a W.O. rule there, the game is open.
  const custom = createDefaultDefinition();
  await setup({
    mode: "custom",
    customDefinition: { ...custom, occurrenceRules: { wo: null } },
  });
  expect((await pending()).map((g) => g.id)).toEqual([other]);
  await setup({
    mode: "custom",
    occurrenceRules: { wo: null },
    customDefinition: {
      ...custom,
      occurrenceRules: defaultCompetitionSetup().occurrenceRules,
    },
  });
  expect(await pending()).toEqual([]);
});
it("não carrega a decisão que já estava desatualizada", async () => {
  await setup();
  await walkover(other);
  await db.exec(
    `update public.games set version=version+1 where id='${other}'`,
  );
  await saveGame(other, { venue: "Ginásio" });
  const state = await occurrence(other);
  expect(state.head!.version).toBe(1);
  expect(state.head!.gameVersion).toBeLessThan(state.gameVersion);
});
it("mantém no site a súmula publicada enquanto a correção é rascunho", async () => {
  await publish();
  const print = async () =>
    sheetPrintSchema.parse(
      await anon("public.get_public_game_sheet_print($1)", published),
    );
  const before = await print();
  const document = structuredClone(before.sheet.document);
  document.events[0].code = "3";
  await admin("save_flexible_game_sheet", {
    requestId: command(),
    gameId: published,
    gameVersion: await gameVersion(published),
    baseVersion: 1,
    document,
    confirm: false,
    reason: "",
  });
  const after = await print();
  expect(after.sheet.document).toEqual(before.sheet.document);
  expect(after.sheet.participants).toEqual(before.sheet.participants);
  expect(after.sheet.staff).toEqual(before.sheet.staff);
  expect(after.sheet.version).toBe(1);
});
it("leva nome e sigla novos à busca e às listas, sem mudar o jogo publicado", async () => {
  await publish();
  await admin("save_team", {
    commandId: command(),
    expectedVersion: 1,
    team: { id: id(4), name: "Clube Novo", abbreviation: "CNV" },
  });
  for (const term of ["Clube Novo", "CNV", "Global team"])
    expect(
      (
        await anon<{ results: object[] }>(
          "public.search_public_entities($1,'teams',1,$2)",
          term,
          id(4),
        )
      ).results,
      term,
    ).toMatchObject([{ id: id(4), name: "Clube Novo", abbreviation: "CNV" }]);
  const team = { id: id(4), name: "Clube Novo", abbreviation: "CNV" };
  expect(
    await anon("public.list_public_catalog_games($1,null)", dispute),
  ).toMatchObject([{ game: { home: { team } } }]);
  expect(
    await anon("public.get_public_statistics_page($1,1,null)", dispute),
  ).toMatchObject({ games: [{ snapshot: { game: { home: { team } } } }] });
  expect(
    await anon("public.get_player_career_source($1)", id(201)),
  ).toMatchObject({ participations: [{ fact: { registration: { team } } }] });
  expect(await anon("public.get_public_game($1)", published)).toMatchObject({
    game: { home: { team: { name: "Global team" } } },
  });
});
it("atualiza a fase das estatísticas ao marcar o jogo publicado como eliminatória", async () => {
  await publish();
  await saveGame(published, { stageKind: "knockout", knockoutStage: "Final" });
  expect(
    await one(
      "select phase as value from public.published_statistics_games where game_id=$1",
      published,
    ),
  ).toBe("knockout");
  expect(
    await one(
      "select bool_and(snapshot#>>'{fact,phase}'='knockout') as value from public.published_player_games where game_id=$1",
      published,
    ),
  ).toBe(true);
});
it("aceita no rascunho de conquistas a origem calculada pelo formato atual", async () => {
  await setup();
  const context = (await run(
    "authenticated",
    "public.get_achievement_context($1)",
    [dispute],
  )) as { contextFingerprint: string };
  expect(
    await admin("save_achievement_draft", {
      commandId: command(),
      expectedVersion: 0,
      expectedContextFingerprint: context.contextFingerprint,
      source: { kind: "group", phaseId: id(800), groupId: id(801) },
      draft: {
        disputeId: dispute,
        placements: [{ position: 1, registrationIds: [home] }],
        honors: [],
      },
    }),
  ).toMatchObject({ version: 1 });
});

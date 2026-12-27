import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { defaultCompetitionSetup } from "../regulation/format";
import { publicAchievementsSchema } from "./publication-contract";
import { completionSourceSchema } from "./completion";

const id = (n: number) =>
  `f9200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dispute = id(3),
  published = id(8),
  other = id(9),
  home = id(5),
  away = id(6);
let db: PGlite,
  commands = 9000;

async function run<T>(role: "authenticated" | "anon", sql: string) {
  await db.exec(
    `savepoint call; set local role ${role}; set local request.jwt.claim.sub='${role === "anon" ? "" : id(98)}';`,
  );
  try {
    const { rows } = await db.query<{ value: T }>(`select ${sql} as value`);
    await db.exec("reset role; release savepoint call;");
    return rows[0].value;
  } catch (error) {
    await db.exec("rollback to savepoint call; reset role;");
    throw error;
  }
}
const admin = <T>(sql: string) => run<T>("authenticated", sql);
const one = async <T>(sql: string) =>
  (await db.query<{ value: T }>(sql)).rows[0].value;
const source = async () =>
  completionSourceSchema.parse(
    await admin(`public.get_dispute_completion_source('${dispute}')`),
  );
const version = () =>
  one<number>(
    `select version as value from private.dispute_administration where dispute_id='${dispute}'`,
  );
async function command(change: object = {}) {
  const current = await source();
  return {
    commandId: id(++commands),
    disputeId: dispute,
    expectedVersion: await version(),
    expectedSetupVersion: current.setupVersion,
    expectedContextFingerprint: (
      await admin<{ contextFingerprint: string }>(
        `public.get_achievement_context('${dispute}')`,
      )
    ).contextFingerprint,
    placements: [
      { position: 1, registrationIds: [home] },
      { position: 2, registrationIds: [away] },
    ],
    topScorerIds: current.topScorers.athletes.map((a) => a.personId),
    ...change,
  };
}
const complete = (value: object) =>
  admin<{ status: string }>(
    `public.complete_dispute_with_achievements('${JSON.stringify(value)}'::jsonb)`,
  );
const achievements = () =>
  run<unknown>("anon", `public.get_public_achievements('${dispute}')`);
const reopen = async () =>
  admin(
    `public.save_dispute_administration('${JSON.stringify({ commandId: id(++commands), disputeId: dispute, expectedVersion: await version(), action: "reopen", visibility: null, reason: "Correção de resultado" })}'::jsonb)`,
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
  await admin("public.publish_sheet_game(pg_temp.pu_command(1))");
  await db.query(
    "insert into private.competition_setups(dispute_id,version,document,actor_id,saved_at) values($1,2,$2::jsonb,$3,now())",
    [dispute, JSON.stringify(defaultCompetitionSetup()), id(98)],
  );
  await db.exec(
    `update private.dispute_administration set status='in_progress' where dispute_id='${dispute}'`,
  );
}, 30000);
afterAll(() => db.close());
beforeEach(() => db.exec("savepoint scenario"));
afterEach(() => db.exec("rollback to savepoint scenario"));
const settleOther = () =>
  db.exec(`delete from public.games where id='${other}'`);

it("conclui e publica colocações e cestinha para a equipe e os atletas", async () => {
  await settleOther();
  const { topScorers } = await source();
  const best = await one<number>(
    `select max((snapshot#>>'{fact,scoring,points}')::int) as value from public.published_player_games where dispute_id='${dispute}'`,
  );
  expect(topScorers).toMatchObject({
    regularGames: 1,
    uncertainGames: 0,
    points: best,
  });
  expect(await achievements()).toBeNull();
  const value = await command();
  expect(await complete(value)).toMatchObject({ status: "completed" });
  // A lost response is resent with the same command.
  expect(await complete(value)).toMatchObject({ status: "completed" });
  const publicValue = publicAchievementsSchema.parse(await achievements());
  expect(publicValue).toMatchObject({
    version: 1,
    placements: [
      { position: 1, registrations: [{ registrationId: home }] },
      { position: 2, registrations: [{ registrationId: away }] },
    ],
    honors: [{ title: "Cestinha do campeonato" }],
  });
  expect(publicValue.honors[0].athletes.map((a) => a.personId)).toEqual(
    topScorers.athletes.map((a) => a.personId),
  );
  const career = await run<{ honors: unknown[]; teamPlacements: unknown[] }>(
    "anon",
    `public.get_player_career_source('${topScorers.athletes[0].personId}')`,
  );
  expect(career).toMatchObject({
    honors: [{ honor: { title: "Cestinha do campeonato" } }],
    teamPlacements: [{}],
  });
});
it("o cestinha ignora a eliminatória e não é escolhido sem fase confirmada", async () => {
  await settleOther();
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,phase}','"knockout"') where game_id='${published}'`,
  );
  expect((await source()).topScorers).toEqual({
    regularGames: 0,
    uncertainGames: 0,
    points: null,
    athletes: [],
  });
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,phase}','null') where game_id='${published}'`,
  );
  expect((await source()).topScorers).toMatchObject({
    uncertainGames: 1,
    points: null,
    athletes: [],
  });
});
it("premia todos os empatados na liderança", async () => {
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,scoring,points}','7') where (snapshot#>>'{fact,played}')::boolean`,
  );
  const { topScorers } = await source();
  expect(topScorers.points).toBe(7);
  expect(topScorers.athletes.length).toBeGreaterThan(1);
});
it("jogo pendente ou dado alterado desfaz tudo", async () => {
  await expect(complete(await command())).rejects.toMatchObject({
    message: "dispute_pending_games",
  });
  await settleOther();
  await expect(
    complete(await command({ expectedSetupVersion: 1 })),
  ).rejects.toMatchObject({ message: "completion_changed" });
  await expect(
    complete(await command({ topScorerIds: [id(201), id(202)] })),
  ).rejects.toMatchObject({ message: "completion_changed" });
  await expect(
    complete(await command({ expectedContextFingerprint: "b".repeat(64) })),
  ).rejects.toMatchObject({ message: "context_conflict" });
  await expect(
    complete(await command({ expectedVersion: 99 })),
  ).rejects.toMatchObject({ message: "version_conflict" });
  expect(await achievements()).toBeNull();
  expect(
    await one(
      "select count(*)::int as value from private.achievement_draft_versions",
    ),
  ).toBe(0);
});
it("nova conclusão após reabertura substitui o que estava publicado", async () => {
  await settleOther();
  await complete(await command());
  await reopen();
  await complete(
    await command({
      placements: [{ position: 1, registrationIds: [away] }],
    }),
  );
  expect(await achievements()).toMatchObject({
    version: 2,
    placements: [{ position: 1, registrations: [{ registrationId: away }] }],
  });
});
it("conclui sem conquistas quando nada pode ser calculado", async () => {
  await settleOther();
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,phase}','"knockout"')`,
  );
  expect(await complete(await command({ placements: [] }))).toMatchObject({
    status: "completed",
  });
  expect(await achievements()).toBeNull();
});
it("recusa quem não é administrador", async () => {
  const value = JSON.stringify(await command());
  await db.exec("update public.admin_access set enabled=false");
  await expect(source()).rejects.toMatchObject({ code: "PT403" });
  await expect(complete(JSON.parse(value))).rejects.toMatchObject({
    code: "PT403",
  });
  await expect(
    run("anon", `public.get_dispute_completion_source('${dispute}')`),
  ).rejects.toMatchObject({ code: "42501" });
});

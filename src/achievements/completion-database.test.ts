import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { defaultCompetitionSetup } from "../regulation/format";
import { publicAchievementsSchema } from "./publication-contract";
import { completionSourceSchema, leaderMetrics } from "./completion";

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
const leader = async (metric: (typeof leaderMetrics)[number] = "points") =>
  (await source()).statistics.leaders.find((l) => l.metric === metric)!;
const boxscore = (where = "true") =>
  db.exec(`update public.published_player_games p set snapshot=jsonb_set(p.snapshot,'{fact,advanced}',
   jsonb_build_object('statistics',jsonb_build_object('assists',n.i,'rebounds',2*n.i,'blocks',0,'steals',case when n.i>=3 then 3 else 1 end)))
   from (select person_id,row_number() over(order by person_id)::int i from public.published_player_games where (snapshot#>>'{fact,played}')::boolean) n
   where n.person_id=p.person_id and ${where}`);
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
    leaders: current.statistics.leaders
      .filter((l) => l.athletes.length)
      .map((l) => ({
        metric: l.metric,
        personIds: l.athletes.map((a) => a.personId),
      })),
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
  const topScorers = await leader();
  const best = await one<number>(
    `select max((snapshot#>>'{fact,scoring,points}')::int) as value from public.published_player_games where dispute_id='${dispute}'`,
  );
  expect(topScorers).toMatchObject({
    measuredGames: 1,
    missingGames: 0,
    value: best,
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
  expect((await source()).statistics).toMatchObject({
    regularGames: 0,
    unphasedGames: 0,
  });
  expect(await leader()).toMatchObject({ value: null, athletes: [] });
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,phase}','null') where game_id='${published}'`,
  );
  expect((await source()).statistics.unphasedGames).toBe(1);
  expect(await leader()).toMatchObject({ value: null, athletes: [] });
});
it("no empate leva quem jogou menos partidas da fase regular", async () => {
  const best = await leader(),
    winner = best.athletes[0].personId,
    rival = await one<string>(
      `select person_id as value from public.published_player_games where (snapshot#>>'{fact,played}')::boolean and person_id<>'${winner}' order by person_id limit 1`,
    );
  // Synthetic extra game: skips the publication foreign keys until the end.
  // The rival reaches the same total with one more game, played without scoring.
  await db.exec(`
    set session_replication_role=replica;
    update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,scoring,points}','${best.value}') where person_id='${rival}';
    insert into public.published_player_games(person_id,game_id,dispute_id,publication_version,statistics_version,snapshot)
    select person_id,'${other}',dispute_id,publication_version,statistics_version,jsonb_set(jsonb_set(snapshot,'{fact,scoring,points}','0'),'{fact,gameId}','"${other}"')
    from public.published_player_games where person_id='${rival}';`);
  const result = await leader();
  expect(result).toMatchObject({ value: best.value, games: 1 });
  expect(result.athletes.map((a) => a.personId)).toContain(winner);
  expect(result.athletes.map((a) => a.personId)).not.toContain(rival);
  // An elimination game is no extra game for the tie.
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,phase}','"knockout"') where person_id='${rival}' and game_id='${other}'`,
  );
  expect((await leader()).athletes.map((a) => a.personId)).toContain(rival);
  await db.exec("set session_replication_role=origin");
});
it("premia todos quando o empate continua no número de jogos", async () => {
  await db.exec(
    `update public.published_player_games set snapshot=jsonb_set(snapshot,'{fact,scoring,points}','7') where (snapshot#>>'{fact,played}')::boolean`,
  );
  const topScorers = await leader();
  expect(topScorers.value).toBe(7);
  expect(topScorers.athletes.length).toBeGreaterThan(1);
});
it("com boxscore premia também assistências, rebotes, tocos e roubos", async () => {
  await settleOther();
  expect(await leader("assists")).toMatchObject({
    measuredGames: 0,
    athletes: [],
  });
  await boxscore();
  expect((await leader("assists")).athletes).toHaveLength(1);
  // Nobody blocked a shot, and a tie awards everyone.
  expect(await leader("blocks")).toMatchObject({ value: null, athletes: [] });
  expect((await leader("steals")).value).toBe(3);
  expect((await leader("steals")).athletes.length).toBeGreaterThan(1);
  await complete(await command());
  expect(
    publicAchievementsSchema
      .parse(await achievements())
      .honors.map((h) => h.title),
  ).toEqual([
    "Cestinha do campeonato",
    "Líder em assistências",
    "Líder em rebotes",
    "Líder em roubos de bola",
  ]);
});
it("boxscore incompleto deixa só o cestinha", async () => {
  await boxscore("n.i>1");
  expect(await leader("assists")).toMatchObject({
    measuredGames: 1,
    missingGames: 1,
    value: null,
    athletes: [],
  });
  expect((await leader()).athletes.length).toBeGreaterThan(0);
});
it("recusa estatística desconhecida", async () => {
  await settleOther();
  await expect(
    complete(
      await command({
        leaders: [{ metric: "turnovers", personIds: [id(201)] }],
      }),
    ),
  ).rejects.toMatchObject({ code: "PT400" });
});
it("jogo pendente ou dado alterado desfaz tudo", async () => {
  await expect(complete(await command())).rejects.toMatchObject({
    message: "dispute_pending_games",
  });
  await settleOther();
  await expect(
    complete(await command({ expectedSetupVersion: 1 })),
  ).rejects.toMatchObject({ message: "completion_changed" });
  await expect(complete(await command({ leaders: [] }))).rejects.toMatchObject({
    message: "completion_changed",
  });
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

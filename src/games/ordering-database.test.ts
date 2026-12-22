import { expect, it, beforeAll, afterAll } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { gameListingSchema } from "./contract";
let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(platform);
  for (const file of (await readdir("supabase/migrations"))
    .filter((x) => x.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
});
afterAll(async () => {
  await db?.close();
});
it("ordena toda a disputa antes da pagina, com numeros naturais, ausentes ao fim e RLS", async () => {
  const fixture = await readFile("supabase/tests/games.sql", "utf8");
  await db.exec(fixture.slice(0, fixture.indexOf("set local role anon;")));
  await db.exec(`insert into public.games(id,dispute_id,home_registration_id,away_registration_id,game_number,scheduled_date,scheduled_time,venue)
   select pg_temp.g_id(1000+i),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),i::text,date '2026-01-01'+(30-i),time '08:00'+i*interval '1 minute',case when i=30 then null else 'Local '||lpad(i::text,2,'0') end from generate_series(1,30) i;
   insert into public.games(id,dispute_id,home_registration_id,away_registration_id,game_number) values
   (pg_temp.g_id(2000),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),null),
   (pg_temp.g_id(2001),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),'00'),
   (pg_temp.g_id(2002),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),'A10'),
   (pg_temp.g_id(2003),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),'A2'),
   (pg_temp.g_id(2004),pg_temp.g_id(92),pg_temp.g_id(95),pg_temp.g_id(96),'9999999999999999999999999999999999999999');
   set local role authenticated;set local request.jwt.claim.sub='d1000000-0000-4000-8000-000000000098';`);
  const list = async (sort = "number", direction = "asc", offset = 0, q = "") =>
    gameListingSchema.parse(
      (
        await db.query<{ r: unknown }>(
          "select public.list_games_ordered(pg_temp.g_id(92),$1,$2,$3,$4) r",
          [q, offset, sort, direction],
        )
      ).rows[0].r,
    );
  const first = await list();
  expect(first.items.map((g) => g.number)).toEqual([
    "00",
    ...Array.from({ length: 19 }, (_, i) => String(i + 1)),
  ]);
  expect(first.hasMore).toBe(true);
  const last = await list("number", "asc", 20);
  expect(last.items.map((g) => g.number)).toEqual([
    ...Array.from({ length: 11 }, (_, i) => String(i + 20)),
    "9999999999999999999999999999999999999999",
    "A2",
    "A10",
    null,
  ]);
  expect(
    (await list("number", "desc")).items.slice(0, 4).map((g) => g.number),
  ).toEqual(["A10", "A2", "9999999999999999999999999999999999999999", "30"]);
  expect((await list("number", "desc", 20)).items.at(-1)?.number).toBeNull();
  expect(
    (await list("number", "asc", 0, "30")).items.map((g) => g.number),
  ).toEqual(["30"]);
  for (const direction of ["asc", "desc"]) {
    const pages = [
      ...(await list("date", direction)).items,
      ...(await list("date", direction, 20)).items,
    ];
    expect(pages.slice(30).every((g) => g.date === null)).toBe(true);
    const v = [
      ...(await list("venue", direction)).items,
      ...(await list("venue", direction, 20)).items,
    ];
    expect(v.slice(29).every((g) => g.venue === null)).toBe(true);
    const times = [
      ...(await list("time", direction)).items,
      ...(await list("time", direction, 20)).items,
    ];
    expect(times.slice(30).every((g) => g.time === null)).toBe(true);
  }
  expect((await list("date", "asc")).items[0].number).toBe("30");
  expect((await list("time", "asc")).items[0].number).toBe("1");
  expect((await list("state", "asc")).items.map((g) => g.id)).toEqual(
    (await list("matchup", "desc")).items.map((g) => g.id),
  );
  // A saved sheet without a result is a draft; a finished game is not.
  await db.exec(
    `reset role;insert into public.game_sheets(game_id,document,staff_snapshot) values
     (pg_temp.g_id(1007),'{}','{}'),(pg_temp.g_id(1030),'{}','{}');
     update public.games set state='finished' where id=pg_temp.g_id(1030);set local role authenticated;`,
  );
  const drafts = gameListingSchema.parse(
    (
      await db.query<{ r: unknown }>(
        "select public.list_admin_games_with_scores(pg_temp.g_id(92),'',0,'state','asc') r",
      )
    ).rows[0].r,
  ).items;
  expect(drafts.slice(0, 3).map((g) => [g.number, g.draft])).toEqual([
    ["7", true],
    ["30", false],
    [expect.anything(), false],
  ]);
  expect((await list("state", "asc")).items[0].number).toBe("30");
  expect((await list("state", "desc")).items[0].state).toBe("scheduled");
  const filtered = async (
    team: number,
    state: string | null,
    date: string | null,
    offset = 0,
  ) =>
    gameListingSchema.parse(
      (
        await db.query<{ r: unknown }>(
          "select public.list_admin_games_filtered(pg_temp.g_id(92),'', $4,'number','asc',pg_temp.g_id($1),$2,$3) r",
          [team, state, date, offset],
        )
      ).rows[0].r,
    );
  expect((await filtered(96, "scheduled", null)).hasMore).toBe(true);
  expect(
    (await filtered(96, "scheduled", null, 20)).items.map((g) => g.number),
  ).not.toContain("30");
  // Game 29 falls outside the first unfiltered page and matches as a visitor.
  expect(
    (await filtered(96, "scheduled", "2026-01-02")).items.map((g) => g.number),
  ).toEqual(["29"]);
  expect(
    (await filtered(95, "finished", "2026-01-01")).items.map((g) => g.number),
  ).toEqual(["30"]);
  expect((await filtered(999, "finished", "2026-01-01")).items).toEqual([]);
  await db.exec(`select pg_temp.g_error($q$select public.list_games_ordered(pg_temp.g_id(92),'',0,'unsafe','asc')$q$,'PT400');
   select pg_temp.g_error($q$select public.list_games_ordered(pg_temp.g_id(92),'',0,'date','unsafe')$q$,'PT400');
   select pg_temp.g_error($q$select public.list_games_ordered(pg_temp.g_id(92),'',-1,'date','asc')$q$,'PT400');
   select pg_temp.g_error($q$select public.list_admin_games_filtered(pg_temp.g_id(92),'',0,'date','asc',null,'unsafe',null)$q$,'PT400');
   set local request.jwt.claim.sub='d1000000-0000-4000-8000-000000000099';`);
  expect((await list()).items).toEqual([]);
  await db.exec(
    `select pg_temp.g_error($q$select public.list_admin_games_filtered(pg_temp.g_id(92),'',0,'date','asc',pg_temp.g_id(95),null,null)$q$,'PT403');
    set local role anon;select pg_temp.g_error($q$select public.list_games_ordered(pg_temp.g_id(92))$q$,'42501');reset role;`,
  );
});

it("returns a confirmed score for a hidden game, preserves zero and rejects non-admins", async () => {
  await db.exec("rollback;");
  const fixture = await readFile("supabase/tests/publication.sql", "utf8");
  await db.exec(fixture.slice(0, fixture.indexOf("set local role anon;")));
  await db.exec(`
    set local role authenticated;
    set local request.jwt.claim.sub='f9200000-0000-4000-8000-000000000098';
    select public.publish_sheet_game(pg_temp.pu_command());
    reset role;
    update private.dispute_administration set visibility='private'
      where dispute_id=pg_temp.pu_id(3);
    set local role authenticated;
  `);
  const { rows } = await db.query<{ result: unknown }>(`
    select public.list_admin_games_with_scores(pg_temp.pu_id(3),'',0,'date','asc') result
  `);
  const { items } = gameListingSchema.parse(rows[0].result);
  expect(items).toHaveLength(2);
  expect(items.find((game) => game.id.endsWith("000000000008"))?.score).toEqual(
    { home: 2, away: 0 },
  );
  expect(
    items.find((game) => game.id.endsWith("000000000009"))?.score,
  ).toBeNull();
  await db.exec(`
    set local request.jwt.claim.sub='f9200000-0000-4000-8000-000000000099';
    select pg_temp.pu_error($q$select public.list_admin_games_with_scores(pg_temp.pu_id(3),'',0,'date','asc')$q$,'PT403');
    set local role anon;
    select pg_temp.pu_error($q$select public.list_admin_games_with_scores(pg_temp.pu_id(3),'',0,'date','asc')$q$,'42501');
    rollback;
  `);
});

it("shows W.O. score, decision status and finished filter from flexible setup without publishing played facts", async () => {
  const fixture = await readFile("supabase/tests/publication.sql", "utf8");
  await db.exec(fixture.slice(0, fixture.indexOf("set local role anon;")));
  await db.exec(`
    insert into private.competition_setups(dispute_id,version,document,actor_id,saved_at)
    values(pg_temp.pu_id(3),1,'{"occurrenceRules":{"wo":{"winnerLeaguePoints":2,"loserLeaguePoints":0,"score":{"winner":20,"loser":0}}}}',pg_temp.pu_id(98),now());
    set local role authenticated;
    set local request.jwt.claim.sub='f9200000-0000-4000-8000-000000000098';
  `);
  const { rows: stateRows } = await db.query<{
    s: {
      disputeId: string;
      gameVersion: number;
      publicationVersion: number;
      regulationVersion: number;
      contextFingerprint: string;
    };
  }>("select public.get_game_occurrence_state(pg_temp.pu_id(9)) s");
  const st = stateRows[0].s;
  const cmd = {
    commandId: "f9200000-0000-4000-8000-000000009001",
    disputeId: st.disputeId,
    gameId: "f9200000-0000-4000-8000-000000000009",
    occurrenceId: "f9200000-0000-4000-8000-000000009002",
    expectedVersion: 0,
    expectedGameVersion: st.gameVersion,
    expectedPublicationVersion: st.publicationVersion,
    expectedRegulationVersion: st.regulationVersion,
    expectedContextFingerprint: st.contextFingerprint,
    effect: {
      kind: "wo",
      winnerRegistrationId: "f9200000-0000-4000-8000-000000000006",
    },
    reason: "W.O.: equipe A ausente.",
    acknowledgeImpact: false,
  };
  await db.query("select public.save_game_occurrence($1::jsonb)", [
    JSON.stringify(cmd),
  ]);
  const all = gameListingSchema.parse(
    (
      await db.query<{ r: unknown }>(
        "select public.list_admin_games_with_scores(pg_temp.pu_id(3),'',0,'date','asc') r",
      )
    ).rows[0].r,
  );
  const woGame = all.items.find((g) => g.id.endsWith("000000000009"));
  expect(woGame).toMatchObject({
    decision: "wo",
    score: { home: 0, away: 20 },
  });
  const finished = gameListingSchema.parse(
    (
      await db.query<{ r: unknown }>(
        "select public.list_admin_games_filtered(pg_temp.pu_id(3),'',0,'date','asc',null,'finished',null) r",
      )
    ).rows[0].r,
  );
  expect(finished.items.map((g) => g.id)).toContain(woGame!.id);
  const scheduled = gameListingSchema.parse(
    (
      await db.query<{ r: unknown }>(
        "select public.list_admin_games_filtered(pg_temp.pu_id(3),'',0,'date','asc',null,'scheduled',null) r",
      )
    ).rows[0].r,
  );
  expect(scheduled.items.map((g) => g.id)).not.toContain(woGame!.id);
  expect(
    (
      await db.query<{ n: number }>(
        "select count(*)::int n from public.published_games where game_id=pg_temp.pu_id(9)",
      )
    ).rows,
  ).toEqual([{ n: 0 }]);
  await db.exec("rollback;");
});

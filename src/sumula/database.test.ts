import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { publicationVersionSchema } from "../publication/data-contract";
import { playerCareerSourceSchema } from "../player-profile/career-source";
import { publicResultSchema } from "../publication/pdf-contract";
import { selectStatisticsFacts } from "../statistics/source";
import { readPublicStatisticsSource } from "../statistics/source-provider";
import type { SumulaGame } from "./contract";
import { acceptSumulaGame, SumulaIntake } from "./integration";

const id = (n: number) =>
  `f9200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dispute = id(3),
  home = id(5),
  away = id(6),
  existing = id(8),
  sheet = "a1000000-0000-4000-8000-000000000001",
  secret = "chave-de-teste";
let db: PGlite;

/** PostgREST in miniature: the intake talks to the real functions as `anon`. */
const send = (async (url: string, init: RequestInit) => {
  const name = url.split("/").at(-1)!;
  const args = JSON.parse(init.body as string) as Record<string, unknown>;
  const keys = Object.keys(args);
  await db.exec("savepoint call; set local role anon;");
  try {
    const { rows } = await db.query<{ value: unknown }>(
      `select public.${name}(${keys.map((k, i) => `${k}=>$${i + 1}`).join(",")}) as value`,
      keys.map((k) =>
        args[k] && typeof args[k] === "object"
          ? JSON.stringify(args[k])
          : args[k],
      ),
    );
    await db.exec("reset role; release savepoint call;");
    return Response.json(rows[0].value);
  } catch (error) {
    await db.exec("rollback to savepoint call; reset role;");
    const { message, detail } = error as { message: string; detail?: string };
    return Response.json({ message, details: detail }, { status: 400 });
  }
}) as unknown as typeof fetch;
const intake = (key = secret) =>
  new SumulaIntake(
    { url: "https://base.test", key: "public", secret: key },
    send,
  );
const one = async <T>(sql: string, ...args: unknown[]) =>
  (await db.query<{ value: T }>(sql, args)).rows[0]?.value;

type Side = "home" | "away";
const person = (side: Side, n: number) =>
  id(200 + (side === "home" ? 0 : 5) + n);
/** 5 × 5; the home captain scores everything, two points in the last quarter. */
function game(change: Partial<SumulaGame> = {}): SumulaGame {
  const team = (points: number, fouls: number) => ({
    points,
    periods: [0, 0, 0, points],
    freeMade: 0,
    freeTaken: 0,
    freeConceded: 0,
    coachC: 0,
    coachB: 0,
    coachStatus: "eligible" as const,
    foulsByPeriod: [fouls, 0, 0, 0],
    teamStatistics: {
      version: 1 as const,
      technicalFouls: 0,
      disqualifications: 0,
      foulsReceived: fouls ? 0 : 1,
    },
  });
  const players = (["home", "away"] as const).flatMap((side) =>
    [1, 2, 3, 4, 5].map((n) => {
      const scores = side === "home" && n === 1,
        fouls = side === "away" && n === 1 ? 1 : 0;
      return {
        personId: person(side, n),
        side,
        jersey: String(n + 3),
        played: true,
        starter: true,
        captain: n === 1,
        two: scores ? 1 : 0,
        three: 0,
        free: 0,
        points: scores ? 2 : 0,
        fouls,
        technical: 0,
        unsportsmanlike: fouls,
        status: "eligible" as const,
      };
    }),
  );
  return {
    contract: 1,
    id: sheet,
    version: 40,
    baseGameId: existing,
    disputeId: dispute,
    homeRegistrationId: home,
    awayRegistrationId: away,
    date: "2026-12-20",
    time: "19:30",
    venue: "Ginásio de Teste",
    number: "7",
    stageKind: "round_robin",
    round: 1,
    knockoutStage: null,
    url: "https://sumula.test/ao-vivo/1",
    reason: "",
    periods: 4,
    teams: { home: team(2, 0), away: team(0, 1) },
    staff: {
      home: {
        coach: { personId: null, name: "Técnica Fictícia" },
        assistant: null,
      },
      away: { coach: null, assistant: null },
    },
    players,
    details: {
      periods: [0, 1, 2, 3].map((period) => ({
        players: players.map((p) => {
          const points = period === 3 ? p.points : 0,
            fouls = period === 0 ? p.fouls : 0;
          return {
            side: p.side,
            jersey: p.jersey,
            played: true,
            points,
            two: points / 2,
            three: 0,
            free: 0,
            fouls,
            technical: 0,
            unsportsmanlike: fouls,
            status: "eligible" as const,
          };
        }),
        teams: {
          home: {
            points: period === 3 ? 2 : 0,
            freeMade: 0,
            freeTaken: 0,
            fouls: 0,
          },
          away: {
            points: 0,
            freeMade: 0,
            freeTaken: 0,
            fouls: period === 0 ? 1 : 0,
          },
        },
      })),
      fouls: [{ side: "away", jersey: "4", period: 1, code: "FL2" }],
    },
    ...change,
  };
}
const published = async (gameId: string) =>
  publicResultSchema.parse(
    await one("select public.get_public_game_detail($1) as value", gameId),
  );

const newcomer = {
  id: id(9000),
  name: "João da Silva Fictício",
  nickname: null,
  sex: "male",
  birthYear: 2010,
  confirmed: false,
};
/** Points of the home captain in the career the public page reads. */
const career = async () => {
  const source = playerCareerSourceSchema.parse(
    await one(
      "select public.get_player_career_source($1) as value",
      person("home", 1),
    ),
  );
  return source.participations.map((p) => p.fact.scoring?.points);
};

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(platform);
  for (const name of (await readdir("supabase/migrations"))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${name}`, "utf8"));
  // Same championship, teams and roster as the publication contract, before any result.
  const seed = await readFile("supabase/tests/publication.sql", "utf8");
  await db.exec(seed.slice(0, seed.indexOf("set local role anon;")));
  await db.query(
    "insert into private.sumula_keys(hash) values(encode(sha256(convert_to($1,'UTF8')),'hex'))",
    [secret],
  );
}, 30000);
afterAll(() => db.close());
beforeEach(() => db.exec("savepoint scenario"));
afterEach(() => db.exec("rollback to savepoint scenario"));

it("publica o jogo oficial com placar, elenco, técnica e faltas por período", async () => {
  expect(await intake().receiveGame(game())).toEqual({
    ok: true,
    gameId: existing,
    version: 40,
    repeated: false,
  });
  const result = await published(existing);
  expect(result).toMatchObject({
    source: { kind: "sheet", version: 40, rulesVersion: "FIBA_2026" },
    sheetUrl: "https://sumula.test/ao-vivo/1",
    game: { date: "2026-12-20", time: "19:30", number: "7" },
    facts: { teams: { home: { points: 2 }, away: { points: 0 } } },
    staff: {
      home: { coach: { id: null, name: "Técnica Fictícia" } },
      away: { captainIsCoach: true },
    },
  });
  expect(result.details?.fouls).toEqual([
    { side: "away", jersey: "4", period: 1, code: "FL2" },
  ]);
  expect(
    await one("select state as value from public.games where id=$1", existing),
  ).toBe("finished");
  // The player's own page reads the same result.
  expect(await career()).toEqual([2]);
  const statistics = await readPublicStatisticsSource(
    { url: "https://base.test", key: "public" },
    send,
    dispute,
  );
  expect(
    selectStatisticsFacts(statistics, "all").facts.find(
      (f) => f.person.id === person("away", 1),
    ),
  ).toMatchObject({ unsportsmanlikeFouls: 1, foulsCommitted: { value: 1 } });
});

it("reenviar não duplica; a correção atualiza o perfil; o que chega atrasado é ignorado", async () => {
  await intake().receiveGame(game());
  expect(await intake().receiveGame(game())).toMatchObject({ repeated: true });
  const versions = () =>
    one<number>(
      "select count(*)::integer as value from private.game_publication_versions where game_id=$1",
      existing,
    );
  expect(await versions()).toBe(1);

  const fixed = game({ version: 55, reason: "Cesta de três", details: null });
  fixed.teams.home.points = 3;
  fixed.teams.home.periods = [0, 0, 0, 3];
  fixed.players[0] = { ...fixed.players[0], two: 0, three: 1, points: 3 };
  expect(await intake().receiveGame(fixed)).toMatchObject({ version: 55 });
  expect(await career()).toEqual([3]);
  expect(await versions()).toBe(2);
  expect(await intake().receiveGame(game())).toMatchObject({
    version: 55,
    repeated: true,
  });
  expect(await career()).toEqual([3]);

  await db.exec(
    `set local role authenticated; set local request.jwt.claim.sub='${id(98)}';`,
  );
  const version = await one(
    "select public.get_game_publication_version($1,2) as value",
    existing,
  );
  await db.exec("reset role");
  expect(publicationVersionSchema.parse(version)).toMatchObject({
    sourceKind: "sumula",
    actorId: null,
    reason: "Cesta de três",
  });
});

it("cria o jogo que a Base não tinha e põe o atleta novo no elenco", async () => {
  const created = await intake().registerAthlete(newcomer);
  expect(created).toEqual({ ok: true, id: newcomer.id, similar: [] });
  const fresh = game({ baseGameId: null, round: 2 });
  fresh.players[4] = {
    ...fresh.players[4],
    personId: newcomer.id,
    jersey: "77",
  };
  for (const period of fresh.details!.periods) period.players[4].jersey = "77";
  expect(await intake().receiveGame(fresh)).toMatchObject({ gameId: sheet });
  expect((await published(sheet)).facts.players[4].person.name).toBe(
    newcomer.name,
  );
  expect(
    await one(
      "select jersey as value from public.roster_entries where person_id=$1",
      newcomer.id,
    ),
  ).toBe("77");
});

it("recusa e nada grava quando a Base já tem resultado ou o atleta não é da equipe", async () => {
  const swapped = game();
  swapped.players[1] = { ...swapped.players[1], personId: person("away", 2) };
  swapped.players[6] = { ...swapped.players[6], personId: person("home", 2) };
  expect(await intake().receiveGame(swapped)).toMatchObject({
    ok: false,
    code: "sumula_athlete_other_team",
    message: "Player 7 está em outra equipe deste campeonato na Base.",
  });
  expect(
    await one("select state as value from public.games where id=$1", existing),
  ).toBe("scheduled");

  await db.exec(`set local role authenticated; set local request.jwt.claim.sub='${id(98)}';
    select public.publish_sheet_game(pg_temp.pu_command(1)); reset role;`);
  expect(await intake().receiveGame(game())).toMatchObject({
    code: "sumula_already_published",
  });
  expect(
    await intake().receiveGame(game({ disputeId: id(77), baseGameId: null })),
  ).toMatchObject({ code: "sumula_context" });
});

it("o painel não edita o jogo que veio da súmula", async () => {
  await intake().receiveGame(game());
  await db.exec(
    `set local role authenticated; set local request.jwt.claim.sub='${id(98)}';`,
  );
  await expect(
    db.query("select public.save_game_sheet($1::jsonb)", [
      JSON.stringify({
        requestId: id(9100),
        gameId: existing,
        gameVersion: 2,
        baseVersion: 0,
        document: await one("select pg_temp.pu_doc() as value"),
        confirm: false,
        reason: "",
      }),
    ]),
  ).rejects.toThrow("sumula_game_locked");
});

it("sem a chave certa, ninguém envia, busca nem cadastra", async () => {
  const wrong = intake("outra");
  await expect(wrong.receiveGame(game())).rejects.toThrow();
  await expect(
    wrong.searchAthletes({ query: "player", sex: "male" }),
  ).rejects.toThrow();
  await expect(wrong.registerAthlete(newcomer)).rejects.toThrow();
  await db.exec("savepoint direct; set local role anon;");
  await expect(
    db.query("select * from private.sumula_games"),
  ).rejects.toThrow();
  await db.exec("rollback to savepoint direct");
});

it("busca por nome e avisa sobre nomes parecidos antes de criar", async () => {
  await intake().registerAthlete(newcomer);
  const found = await intake().searchAthletes({
    query: "ficticio joao",
    sex: "male",
  });
  expect(found).toMatchObject({
    athletes: [{ id: newcomer.id, birthYear: 2010, teams: [] }],
  });
  expect(
    await intake().searchAthletes({ query: "ficticio joao", sex: "female" }),
  ).toMatchObject({ athletes: [] });

  const twin = { ...newcomer, id: id(9001), name: "Joao da Silva Ficticio" };
  expect(await intake().registerAthlete(twin)).toMatchObject({
    id: null,
    similar: [{ id: newcomer.id }],
  });
  expect(
    await intake().registerAthlete({ ...twin, confirmed: true }),
  ).toMatchObject({ id: twin.id });
  // Asking again with the same id creates nobody.
  expect(await intake().registerAthlete(newcomer)).toMatchObject({
    id: newcomer.id,
  });
});

it("confere as contas antes de aceitar e dispensa só o recorte por período", () => {
  const wrong = game();
  wrong.teams.home.points = 9;
  expect(acceptSumulaGame(wrong)).toBeNull();
  expect(acceptSumulaGame({ ...game(), extra: 1 })).toBeNull();
  const odd = game();
  odd.details!.fouls = [];
  expect(acceptSumulaGame(odd)).toMatchObject({ details: null });
});

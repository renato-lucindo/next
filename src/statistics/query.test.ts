import { expect, it } from "vitest";
import {
  parseStatisticsQuery,
  serializeStatisticsQuery,
  updateStatisticsQuery,
  buildStatisticsPage,
  compareStatisticsRows,
  compareGamesStarted,
} from "./query";
import { SCORESHEET_PLAYER_COLUMNS, scoresheetColumns } from "./query-contract";
import {
  confirmedManualFixture,
  confirmedPdfFixture,
} from "../../tests/fixtures/statistics-publications";
import { pubId } from "../../tests/fixtures/publication";
function sourceFixture() {
  return {
    kind: "confirmed-statistics-v1" as const,
    disputeId: pubId(801),
    version: 7,
    confirmedAt: "2026-10-25T16:00:00Z",
    minimumSeconds: 600,
    games: [0, 1, 2].map((i) => {
      const snapshot = confirmedManualFixture();
      snapshot.id = pubId(900 + i);
      for (const p of snapshot.facts.players) {
        p.person.id = pubId(10000 + i * 100 + Number(p.person.id.slice(-3)));
        p.person.name = `Atleta ${i}-${p.jersey}`;
      }
      for (const side of ["home", "away"] as const) {
        const captain = snapshot.facts.players.find(
          (p) => p.side === side && p.captain,
        )!.person;
        snapshot.staff[side] = {
          captain,
          coach: captain,
          assistant: null,
          captainIsCoach: true,
        };
      }
      return {
        snapshot,
        phase:
          i === 0
            ? ("round_robin" as const)
            : i === 1
              ? ("knockout" as const)
              : null,
      };
    }),
  };
}
it("consulta normaliza allowlist, cinco filtros,80caracteres,32equipes e doisUUIDs canônicos", () => {
  const p = new URLSearchParams({
    mode: "per-30",
    scope: "all",
    sort: "minutes",
    dir: "bad",
    page: "99999999999999999",
    q: "á".repeat(90),
    filters:
      "minutes:>:10;points:>=:5;drop:>:1;points:=:;games:>=:0;rebounds:>:2",
    compare: `${pubId(2).toUpperCase()},${pubId(2)},${pubId(3)},${pubId(4)}`,
    columns: "minutes,points,drop,points",
  });
  for (let i = 0; i < 34; i++) p.append("team", pubId(100 + i));
  const query = parseStatisticsQuery(p);
  expect(query).toMatchObject({
    mode: "per-30",
    scope: "all",
    sort: "points",
    direction: "desc",
    page: 1,
    compare: [pubId(2), pubId(3)],
    columns: ["minutes", "points"],
  });
  expect(query.search).toHaveLength(80);
  expect(query.teams).toHaveLength(32);
  expect(query.filters).toEqual([
    { metric: "points", operator: ">=", value: 5 },
    { metric: "games", operator: ">=", value: 0 },
  ]);
  expect(parseStatisticsQuery(serializeStatisticsQuery(query))).toEqual(query);
});
it("seleção vazia explícita difere de nenhuma restrição e MIN é restaurada na troca de modo", () => {
  expect(parseStatisticsQuery(new URLSearchParams()).teams).toBeNull();
  expect(parseStatisticsQuery(new URLSearchParams("team=")).teams).toEqual([]);
  const initial = parseStatisticsQuery(
    new URLSearchParams(
      "scope=all&page=3&columns=games,minutes,points&sort=minutes",
    ),
  );
  const per30 = updateStatisticsQuery(initial, { mode: "per-30" });
  expect(per30.page).toBe(1);
  expect(per30.sort).toBe("points");
  const page = buildStatisticsPage(sourceFixture(), per30);
  expect(page.columns).toEqual(["games", "points"]);
  expect(updateStatisticsQuery(per30, { mode: "total" }).columns).toEqual([
    "games",
    "minutes",
    "points",
  ]);
  expect(updateStatisticsQuery(initial, { scope: "regular" }).page).toBe(1);
});
it("líderes consideram conjunto filtrado antes da página e preservam empates por inscrição", () => {
  const source = sourceFixture(),
    query = parseStatisticsQuery(
      new URLSearchParams("mode=total&scope=all&sort=player&dir=asc&page=2"),
    );
  const result = buildStatisticsPage(source, query);
  expect(result.total).toBe(30);
  expect(result.rows).toHaveLength(10);
  expect(result.pageSize).toBe(20);
  expect(result.leaders.points).toHaveLength(3);
  expect(result.leaders.points).toContainEqual({
    personId: pubId(10201),
    registrationId: pubId(5),
  });
  const none = buildStatisticsPage(source, { ...query, teams: [] });
  expect(none.total).toBe(0);
  expect(none.page).toBe(1);
  expect(none.leaders).toEqual({});
});
it("comparação recupera todas as inscrições dos dois atletas fora da página/filtro, sem primeiro vínculo", () => {
  const source = sourceFixture(),
    first = source.games[0].snapshot.facts.players[0],
    third = source.games[2].snapshot;
  third.facts.players[0].person.id = first.person.id;
  third.game.home.registrationId = pubId(55);
  for (const p of third.facts.players.filter((p) => p.side === "home"))
    p.registrationId = pubId(55);
  third.staff.home.captain = third.facts.players[0].person;
  third.staff.home.coach = third.facts.players[0].person;
  const query = parseStatisticsQuery(
    new URLSearchParams(
      `scope=all&mode=total&q=sem-correspondencia&compare=${first.person.id},${pubId(10101)}`,
    ),
  );
  const result = buildStatisticsPage(source, query);
  expect(result.rows).toEqual([]);
  expect(result.compared.map((r) => [r.personId, r.registrationId])).toEqual([
    [first.person.id, pubId(5)],
    [first.person.id, pubId(55)],
    [pubId(10101), pubId(5)],
  ]);
  expect(
    result.comparisonSummaries.map((r) => [
      r.personId,
      r.gamesPlayed,
      r.metrics.points.value,
    ]),
  ).toEqual([
    [first.person.id, 2, 4],
    [pubId(10101), 1, 2],
  ]);
  expect(result.comparisonStates.points).toEqual({
    left: "better",
    right: "worse",
  });
  expect(result.comparisonStates.minutes).toEqual({
    left: "unavailable",
    right: "unavailable",
  });
});
it("busca ignora acentos incluindo apelido/equipe e filtro só considera células disponíveis", () => {
  const source = sourceFixture();
  source.games[0].snapshot.facts.players[0].person.nickname = "João";
  const query = parseStatisticsQuery(
    new URLSearchParams("scope=all&q=joao&filters=points:>=:2"),
  );
  expect(buildStatisticsPage(source, query).total).toBe(1);
  expect(
    buildStatisticsPage(source, {
      ...query,
      filters: [{ metric: "fieldGoalPercentage", operator: ">=", value: 0 }],
    }).total,
  ).toBe(0);
  expect(buildStatisticsPage(source, { ...query, search: "Lobos" }).total).toBe(
    3,
  );
});
it("ausentes ordenam por último nas duas direções, amostra insuficiente fica visível sem liderar", async () => {
  const source = sourceFixture(),
    pdf = await confirmedPdfFixture();
  pdf.id = pubId(999);
  for (const p of pdf.facts.players)
    p.person.id = pubId(20000 + Number(p.person.id.slice(-3)));
  for (const side of ["home", "away"] as const) {
    const captain = pdf.facts.players.find(
      (p) => p.side === side && p.captain,
    )!.person;
    pdf.staff[side] = {
      captain,
      coach: captain,
      assistant: null,
      captainIsCoach: true,
    };
  }
  const mixed = {
    ...source,
    games: [...source.games, { snapshot: pdf, phase: null }],
  };
  for (const dir of ["asc", "desc"] as const) {
    const result = buildStatisticsPage(
      mixed,
      parseStatisticsQuery(
        new URLSearchParams(`scope=all&sort=rebounds&dir=${dir}`),
      ),
    );
    expect(result.rows[0].metrics.rebounds.status).toBe("available");
  }
  const per30 = buildStatisticsPage(
    { ...mixed, minimumSeconds: 2147483647 },
    parseStatisticsQuery(new URLSearchParams("mode=per-30&scope=all")),
  );
  expect(per30.total).toBeGreaterThan(30);
  expect(per30.leaders.points).toBeUndefined();
  expect(
    buildStatisticsPage(
      { ...mixed, minimumSeconds: 2147483647 },
      parseStatisticsQuery(
        new URLSearchParams("mode=per-30&scope=all&filters=points:>=:0"),
      ),
    ).total,
  ).toBe(0);
});
it("comparação usa direção de melhor valor e não inventa empate com ausência", () => {
  const result = buildStatisticsPage(
    sourceFixture(),
    parseStatisticsQuery(new URLSearchParams("scope=all")),
  );
  const a = structuredClone(result.rows[0]),
    b = structuredClone(a);
  a.metrics.turnovers = { status: "available", value: 1 };
  b.metrics.turnovers = { status: "available", value: 3 };
  expect(compareStatisticsRows(a, b, "turnovers")).toEqual({
    left: "better",
    right: "worse",
  });
  b.metrics.turnovers = { status: "unavailable", value: null };
  expect(compareStatisticsRows(a, b, "turnovers")).toEqual({
    left: "unavailable",
    right: "unavailable",
  });
});
it("padrão mobile seleciona todas as métricas sem substituir seleção explícita", () => {
  const desktop = parseStatisticsQuery(new URLSearchParams());
  const mobile = parseStatisticsQuery(new URLSearchParams(), "all");

  expect(desktop.preset).toBe("essentials");
  expect(mobile.preset).toBe("all");
  expect(mobile.columns).toEqual(
    parseStatisticsQuery(new URLSearchParams("preset=all")).columns,
  );
  expect(mobile.columns.length).toBeGreaterThan(desktop.columns.length);

  const explicitPreset = parseStatisticsQuery(
    new URLSearchParams("preset=essentials"),
    "all",
  );
  const explicitColumns = parseStatisticsQuery(
    new URLSearchParams("columns=games,points"),
    "all",
  );
  const empty = parseStatisticsQuery(
    new URLSearchParams("preset=custom&columns="),
    "all",
  );
  expect(explicitPreset.columns).toEqual(desktop.columns);
  expect(explicitColumns.columns).toEqual(["games", "points"]);
  expect(empty.columns).toEqual([]);
});

it("preset de súmula exibe apenas dados simples e compartilha a preferência na URL", () => {
  const query = parseStatisticsQuery(
    new URLSearchParams("preset=simple&scope=all"),
  );
  expect(query.columns).toEqual([
    "games",
    "points",
    "pointsPerGame",
    "twoMade",
    "threeMade",
    "freeMade",
    "foulsCommitted",
    "disqualifications",
  ]);
  expect(parseStatisticsQuery(serializeStatisticsQuery(query))).toEqual(query);
});

it("ordena PPJ por valores exatos antes de atribuir posições", () => {
  const source = sourceFixture();
  const groups = [
    { personId: pubId(700), name: "Ranking A", scores: [10, 10, 11] },
    {
      personId: pubId(710),
      name: "Ranking B",
      scores: [10, 10, 10, 10, 10, 10, 10, 11, 11, 11],
    },
  ];
  source.games = groups.flatMap((group, groupIndex) =>
    group.scores.map((points, index) => {
      const snapshot = confirmedManualFixture();
      snapshot.id = pubId(7000 + groupIndex * 100 + index);
      const player = snapshot.facts.players[0];
      player.person.id = group.personId;
      player.person.name = group.name;
      snapshot.staff.home.captain = player.person;
      snapshot.staff.home.coach = player.person;
      const delta = points - player.points;
      player.points += delta;
      player.free += delta;
      const team = snapshot.facts.teams.home;
      team.points += delta;
      team.periods[0] += delta;
      team.freeMade += delta;
      team.freeTaken += delta;
      return { snapshot, phase: null };
    }),
  );
  const result = buildStatisticsPage(
    source,
    parseStatisticsQuery(
      new URLSearchParams("scope=all&q=Ranking&sort=pointsPerGame&dir=desc"),
    ),
  );
  expect(result.total).toBe(2);
  expect(result.rows.map((r) => [r.personId, r.rank])).toEqual([
    [pubId(700), 1],
    [pubId(710), 2],
  ]);
  expect(result.rows[0].metrics.pointsPerGame.value).toBeCloseTo(31 / 3);
  expect(result.rows[1].metrics.pointsPerGame.value).toBe(10.3);
});

it("colunas ignoram gamesStarted vindo de links antigos", () => {
  expect(
    parseStatisticsQuery(
      new URLSearchParams("preset=custom&columns=games,gamesStarted,points"),
    ).columns,
  ).toEqual(["games", "points"]);
  expect(
    parseStatisticsQuery(new URLSearchParams("sort=gamesStarted")).sort,
  ).toBe("points");
  for (const preset of ["essentials", "simple", "all"])
    expect(
      parseStatisticsQuery(new URLSearchParams({ preset })).columns,
    ).not.toContain("gamesStarted");
});

it("ordenar por J desempata por titularidades", () => {
  const source = sourceFixture();
  const [g0, g1] = source.games.map((g) => g.snapshot);
  const home = (s: typeof g0, jersey: string) =>
    s.facts.players.find((p) => p.side === "home" && p.jersey === jersey)!;
  // X: titular nos jogos 0 e 1 (2/2).
  home(g1, "0").person = structuredClone(home(g0, "0").person);
  // Z: titular no jogo 0 e reserva que jogou no jogo 1 (2/1).
  const bench = structuredClone(home(g1, "2"));
  Object.assign(bench, { jersey: "9", starter: false, captain: false });
  Object.assign(bench, { points: 0, two: 0, three: 0, free: 0 });
  bench.person = structuredClone(home(g0, "2").person);
  g1.facts.players.push(bench);
  const captain = g1.facts.players.find(
    (p) => p.side === "home" && p.captain,
  )!.person;
  g1.staff.home = { ...g1.staff.home, captain, coach: captain };
  for (const dir of ["desc", "asc"]) {
    const page = buildStatisticsPage(
      source,
      parseStatisticsQuery(
        new URLSearchParams(`sort=games&dir=${dir}&scope=all&pageSize=30`),
      ),
    );
    const rows = dir === "desc" ? page.rows : [...page.rows].reverse();
    expect(rows.slice(0, 2).map((r) => r.personId)).toEqual([
      home(g0, "0").person.id,
      home(g0, "2").person.id,
    ]);
  }
});

it("desempate de J deixa T desconhecido por último nas duas direções", () => {
  const known = { status: "available" as const, value: 1 },
    unknown = { status: "unavailable" as const, value: null };
  for (const direction of ["asc", "desc"] as const) {
    expect(compareGamesStarted(known, unknown, direction)).toBeLessThan(0);
    expect(compareGamesStarted(unknown, known, direction)).toBeGreaterThan(0);
  }
  expect(
    compareGamesStarted(known, { ...known, value: 0 }, "desc"),
  ).toBeLessThan(0);
});

it("papel Todos/Como titular/Saindo do banco vive na URL e volta para a página 1", () => {
  const bench = parseStatisticsQuery(new URLSearchParams("role=bench&page=3"));
  expect(bench.role).toBe("bench");
  expect(parseStatisticsQuery(serializeStatisticsQuery(bench)).role).toBe(
    "bench",
  );
  expect(parseStatisticsQuery(new URLSearchParams("role=xyz")).role).toBe(
    "all",
  );
  expect(
    serializeStatisticsQuery(parseStatisticsQuery(new URLSearchParams())).has(
      "role",
    ),
  ).toBe(false);
  const all = parseStatisticsQuery(new URLSearchParams("page=3"));
  expect(updateStatisticsQuery(all, { role: "bench" }).page).toBe(1);
});

it("página informa se a disputa tem titularidade conhecida", () => {
  const page = buildStatisticsPage(
    sourceFixture(),
    parseStatisticsQuery(
      new URLSearchParams("scope=all&pageSize=30&role=starter"),
    ),
  );
  expect(page.hasKnownStarters).toBe(true);
  expect(
    page.rows.every(
      (r) => r.metrics.gamesStarted.value === r.metrics.games.value,
    ),
  ).toBe(true);
});

it("essenciais do boxscore trazem dados do boxscore e viram súmula sem ele", () => {
  const { columns } = parseStatisticsQuery(
    new URLSearchParams("preset=essentials"),
  );
  expect(columns).toEqual(
    expect.arrayContaining(["rebounds", "assists", "steals", "blocks"]),
  );
  expect(scoresheetColumns(columns)).toEqual(SCORESHEET_PLAYER_COLUMNS);
  expect(scoresheetColumns(columns.filter((c) => c !== "minutes"))).toEqual(
    SCORESHEET_PLAYER_COLUMNS,
  );
  expect(scoresheetColumns(["points", "assists", "games"])).toEqual([
    "games",
    "points",
  ]);
});

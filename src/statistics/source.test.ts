import { expect, it } from "vitest";
import { statisticsSourceSchema, selectStatisticsFacts } from "./source";
import { aggregateConfirmedStatistics } from "./aggregate";
import { confirmedManualFixture } from "../../tests/fixtures/statistics-publications";
import { pubId } from "../../tests/fixtures/publication";
import { buildStatisticsPage, parseStatisticsQuery } from "./query";
function sourceFixture() {
  const games = (["round_robin", "knockout", null] as const).map((phase, i) => {
    const snapshot = confirmedManualFixture();
    snapshot.id = pubId(900 + i);
    return { phase, snapshot };
  });
  return {
    kind: "confirmed-statistics-v1" as const,
    disputeId: pubId(801),
    version: 1,
    confirmedAt: "2026-10-25T16:00:00Z",
    minimumSeconds: 600,
    games,
  };
}
it("correção do nome substitui grafias antigas inclusive em fases anteriores e na comparação", () => {
  const input = sourceFixture();
  const personId = input.games[0].snapshot.facts.players[0].person.id;
  for (const game of input.games)
    game.snapshot.facts.players[0].person.name = "Nome anterior";
  input.games[1].snapshot.publishedAt = "2026-10-26T13:00:00Z";
  input.games[1].snapshot.facts.players[0].person.name = "Nome corrigido";
  const before = structuredClone(input);
  for (const games of [input.games, [...input.games].reverse()]) {
    const page = buildStatisticsPage(
      { ...input, games },
      parseStatisticsQuery(
        new URLSearchParams({
          scope: "regular",
          q: "Nome corrigido",
          compare: personId,
        }),
      ),
    );
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0].names).toEqual(["Nome corrigido"]);
    expect(page.rows[0].metrics.points.value).toBe(2);
    expect(page.comparisonSummaries[0].names).toEqual(["Nome corrigido"]);
  }
  expect(
    buildStatisticsPage(
      input,
      parseStatisticsQuery(new URLSearchParams({ q: "Nome anterior" })),
    ).rows,
  ).toEqual([]);
  expect(input).toEqual(before);
});
it("apelido publicado mais recente substitui o antigo mesmo no recorte de jogos anteriores", () => {
  const input = sourceFixture();
  const personId = input.games[0].snapshot.facts.players[0].person.id;
  for (const game of input.games)
    game.snapshot.facts.players[0].person.nickname = null;
  input.games[1].snapshot.publishedAt = "2026-10-27T13:00:00Z";
  input.games[1].snapshot.facts.players[0].person.nickname = "Pedro Pessoti";
  const before = structuredClone(input);
  const page = buildStatisticsPage(
    input,
    parseStatisticsQuery(
      new URLSearchParams({
        scope: "regular",
        q: "Pedro Pessoti",
        compare: personId,
      }),
    ),
  );
  expect(page.rows).toHaveLength(1);
  expect(page.rows[0].nicknames).toEqual(["Pedro Pessoti"]);
  expect(page.comparisonSummaries[0].nicknames).toEqual(["Pedro Pessoti"]);
  expect(input).toEqual(before);
});
it("nove cruzamentos modo/escopo contam só fases congeladas, desconhecidas sóall", () => {
  const input = sourceFixture(),
    before = structuredClone(input);
  for (const mode of ["total", "per-game", "per-30"] as const)
    for (const scope of ["regular", "playoffs", "all"] as const) {
      const selected = selectStatisticsFacts(input, scope);
      const [row] = aggregateConfirmedStatistics(selected.facts, {
        mode,
        minimumSeconds: selected.minimumSeconds,
      });
      expect(row.gamesPlayed).toBe(scope === "all" ? 3 : 1);
      expect(selected.coverage).toEqual({
        regularGames: 1,
        playoffGames: 1,
        unclassifiedGames: 1,
      });
      expect(row.metrics.points.value).toBe(
        mode === "per-30" ? null : mode === "total" && scope === "all" ? 6 : 2,
      );
    }
  expect(input).toEqual(before);
});
it("não adivinha fase por nome final/data e conserva mínimo/versionamento da fonte", () => {
  const input = sourceFixture();
  input.minimumSeconds = 1200;
  input.version = 8;
  for (const g of input.games) g.phase = null;
  expect(selectStatisticsFacts(input, "regular").facts).toEqual([]);
  expect(selectStatisticsFacts(input, "playoffs").facts).toEqual([]);
  expect(selectStatisticsFacts(input, "all")).toMatchObject({
    version: 8,
    minimumSeconds: 1200,
  });
});
it("valida toda a fonte antes de filtrar, impedindo revisão duplicada/contexto adulterado/privacidade", () => {
  const input = sourceFixture();
  expect(
    statisticsSourceSchema.safeParse({ ...input, actorId: pubId(50) }).success,
  ).toBe(false);
  const duplicate = structuredClone(input);
  duplicate.games[1].snapshot.id = duplicate.games[0].snapshot.id.toUpperCase();
  expect(() => selectStatisticsFacts(duplicate, "regular")).toThrow();
  const context = structuredClone(input);
  context.games[1].snapshot.disputeId = pubId(999);
  expect(() => selectStatisticsFacts(context, "regular")).toThrow();
  const hidden = structuredClone(input);
  Object.assign(hidden.games[2].snapshot.facts.players[0].person, {
    birthDate: "2000-01-01",
  });
  expect(() => selectStatisticsFacts(hidden, "regular")).toThrow();
  expect(
    statisticsSourceSchema.safeParse({ ...input, minimumSeconds: 0 }).success,
  ).toBe(false);
});
it("perfil confirmado depois dos jogos publica o apelido sem reescrever snapshots", () => {
  const input = sourceFixture();
  const person = input.games[0].snapshot.facts.players[0].person;
  for (const game of input.games)
    game.snapshot.facts.players[0].person.nickname = null;
  const before = structuredClone(input);
  const identity = {
    personId: person.id,
    name: "Nome Completo Atual",
    nickname: "Apelido Atual",
    confirmedAt: "2026-12-21T11:49:55Z",
  };
  const page = buildStatisticsPage(
    { ...input, identities: [identity] },
    parseStatisticsQuery(new URLSearchParams({ q: "Apelido Atual" })),
  );
  expect(page.rows).toHaveLength(1);
  expect(page.rows[0].names).toEqual(["Nome Completo Atual"]);
  expect(page.rows[0].nicknames).toEqual(["Apelido Atual"]);
  expect(input).toEqual(before);
});
it("perfil antigo não apaga apelido publicado depois em jogo; sem apelido segue nome completo", () => {
  const input = sourceFixture();
  const person = input.games[0].snapshot.facts.players[0].person;
  for (const game of input.games)
    game.snapshot.facts.players[0].person.nickname = null;
  input.games[2].snapshot.publishedAt = "2026-12-19T05:00:00Z";
  input.games[2].snapshot.facts.players[0].person.nickname = "Apelido do Jogo";
  const old = {
    personId: person.id,
    name: person.name,
    nickname: null,
    confirmedAt: "2026-11-16T11:00:00Z",
  };
  const kept = buildStatisticsPage(
    { ...input, identities: [old] },
    parseStatisticsQuery(new URLSearchParams()),
  ).rows.find((r) => r.personId === person.id);
  expect(kept?.nicknames).toEqual(["Apelido do Jogo"]);
  // A later profile that removes the nickname is also respected.
  const removed = buildStatisticsPage(
    {
      ...input,
      identities: [{ ...old, confirmedAt: "2026-12-20T00:00:00Z" }],
    },
    parseStatisticsQuery(new URLSearchParams()),
  ).rows.find((r) => r.personId === person.id);
  expect(removed?.nicknames).toEqual([null]);
  expect(removed?.names).toEqual([person.name]);
  // Other athletes without profile keep their published full names.
  const others = buildStatisticsPage(
    { ...input, identities: [old] },
    parseStatisticsQuery(new URLSearchParams()),
  ).rows.filter((r) => r.personId !== person.id);
  expect(others.length).toBeGreaterThan(0);
  for (const r of others) expect(r.nicknames).toEqual([null]);
});
it("identidade de quem não jogou na disputa é ignorada e repetida é rejeitada", () => {
  const input = sourceFixture();
  const stranger = {
    personId: pubId(77777),
    name: "Outra Pessoa",
    nickname: "Outro",
    confirmedAt: "2026-12-21T00:00:00Z",
  };
  expect(
    buildStatisticsPage(
      { ...input, identities: [stranger] },
      parseStatisticsQuery(new URLSearchParams()),
    ).rows.some((r) => r.personId === stranger.personId),
  ).toBe(false);
  expect(() =>
    statisticsSourceSchema.parse({
      ...input,
      identities: [stranger, stranger],
    }),
  ).toThrow();
});

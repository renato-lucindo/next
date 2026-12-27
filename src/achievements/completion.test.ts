import { expect, it, vi } from "vitest";
import {
  buildCompetitionDefinition,
  defaultCompetitionSetup,
} from "../regulation/format";
import type { SupabaseCompetitionSetups } from "../regulation/setup-provider";
import { achievementBackendFixture } from "../../tests/fixtures/achievement-backend";
import {
  achievementId as id,
  podiumFixture,
} from "../../tests/fixtures/achievements";
import {
  completionPlacementSource,
  completionPlacements,
  completionLeaders,
  leaderMetrics,
  sameCompletion,
} from "./completion";
import { SupabaseAchievements } from "./provider";

const standard = async (change: object) =>
  (
    await buildCompetitionDefinition(
      id(1),
      { ...defaultCompetitionSetup(), ...change },
      { registrationIds: [], games: [] },
    )
  ).definition;

it("usa a única final do formato, sem disputa de 3º lugar", async () => {
  const definition = await standard({ knockoutSize: 8 }),
    final = definition.series.find((s) => s.name === "Final")!;
  expect(completionPlacementSource(definition)).toEqual({
    kind: "series",
    finalSeriesId: final.id,
    bronzeSeriesId: null,
  });
});
it("usa a classificação quando há só um grupo e nenhuma eliminatória", async () => {
  const definition = await standard({ knockoutSize: 0 });
  expect(completionPlacementSource(definition)).toEqual({
    kind: "group",
    phaseId: definition.groupPhases[0].phaseId,
    groupId: definition.groupPhases[0].groups[0].id,
  });
});
it("não escolhe entre vários grupos nem entre duas finais", async () => {
  expect(completionPlacementSource(null)).toBeNull();
  expect(
    completionPlacementSource(
      await standard({ knockoutSize: 0, groupCount: 2 }),
    ),
  ).toBeNull();
  expect(
    completionPlacementSource(podiumFixture().state.definition),
  ).toBeNull();
});
it("reconhece a disputa de 3º lugar entre os perdedores das semifinais", async () => {
  const definition = await standard({ knockoutSize: 4 }),
    [semi1, semi2, final] = definition.series,
    bronze = {
      ...final,
      id: id(900),
      name: "Outro nome",
      home: { kind: "series_loser" as const, seriesId: semi1.id },
      away: { kind: "series_loser" as const, seriesId: semi2.id },
    };
  expect(
    completionPlacementSource({
      ...definition,
      series: [bronze, ...definition.series],
    }),
  ).toEqual({
    kind: "series",
    finalSeriesId: final.id,
    bronzeSeriesId: bronze.id,
  });
});

function backend(setupVersion = 3) {
  const f = achievementBackendFixture(),
    athlete = {
      personId: id(500),
      name: "Atleta",
      nickname: null,
      team: "Equipe 1",
    },
    statistics = {
      regularGames: 1,
      unphasedGames: 0,
      leaders: leaderMetrics.map((metric) => ({
        metric,
        measuredGames: 1,
        missingGames: 0,
        value: metric === "blocks" ? null : 30,
        games: metric === "blocks" ? null : 1,
        athletes: metric === "blocks" ? [] : [athlete],
      })),
    },
    setups = {
      get: vi.fn(async () => ({
        version: setupVersion,
        contextFingerprint: f.source.regulation.contextFingerprint,
        definition: f.source.regulation.definition,
        savedAt: f.stamp,
      })),
    } as unknown as Pick<SupabaseCompetitionSetups, "get">,
    db = new SupabaseAchievements(
      { url: "https://db.example.test", key: "fixture-publishable" },
      async (url) =>
        Response.json(
          url.endsWith("get_achievement_context")
            ? f.source
            : {
                disputeId: f.source.disputeId,
                setupVersion: 3,
                statistics,
              },
        ),
      setups,
    );
  return { f, db };
}
it("calcula colocações e cestinha para conferência e recusa qualquer diferença", async () => {
  const { f, db } = backend(),
    view = await db.completion("fixture-jwt", f.source.disputeId);
  expect(view).toMatchObject({
    needs: null,
    placements: [
      { position: 1, registrations: [{ id: id(1), name: "Equipe 1" }] },
      { position: 2, registrations: [{ id: id(2), name: "Equipe 2" }] },
    ],
  });
  const command = {
    commandId: id(950),
    disputeId: view.disputeId,
    expectedVersion: 1,
    expectedSetupVersion: view.setupVersion,
    expectedContextFingerprint: view.contextFingerprint,
    placements: completionPlacements(view),
    leaders: completionLeaders(view),
  };
  expect(command.leaders.map((l) => l.metric)).toEqual([
    "points",
    "assists",
    "rebounds",
    "steals",
  ]);
  expect(sameCompletion(command, view)).toBe(true);
  for (const change of [
    { leaders: [] },
    { leaders: command.leaders.slice(1) },
    { placements: command.placements.slice(1) },
    { expectedSetupVersion: 2 },
    { expectedContextFingerprint: "b".repeat(64) },
  ])
    expect(sameCompletion({ ...command, ...change }, view)).toBe(false);
});
it("recusa formato alterado entre as leituras", async () => {
  const { f, db } = backend(4);
  await expect(
    db.completion("fixture-jwt", f.source.disputeId),
  ).rejects.toMatchObject({ status: 409 });
});

import { describe, expect, it } from "vitest";
import {
  buildCompetitionDefinition,
  competitionSetupSchema,
  defaultCompetitionSetup,
} from "./format";
import { previewRegulationDefinition } from "./persistence-contract";
import { completionPlacementSource } from "../achievements/completion";
import {
  availableSources,
  distribute,
  newPhase,
  phasesSchema,
  planPhases,
  type Match,
  type Phase,
} from "./phases";

const id = (n: number) =>
  `f1910000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const disputeId = id(999999);
const teams = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));
const strength = (team: string) => -Number(team.slice(-6));
type Game = {
  id: string;
  disputeId: string;
  version: number;
  homeRegistrationId: string;
  awayRegistrationId: string;
  stageKind: "round_robin" | "knockout";
  date: string | null;
  number: string;
};

/** A championship played to the end, as the operator would register it. */
function championship(
  phases: Phase[],
  registrationIds: string[],
  wins: (a: string, b: string) => boolean = (a, b) => strength(a) > strength(b),
) {
  const games: Game[] = [],
    scores = new Map<string, [number, number]>(),
    setup = { ...defaultCompetitionSetup(), phases };
  const facts = () => ({
    registrationIds,
    games: games.map(
      ({ id, disputeId, version, homeRegistrationId, awayRegistrationId }) => ({
        id,
        disputeId,
        version,
        homeRegistrationId,
        awayRegistrationId,
      }),
    ),
    publishedGames: games.map((g) => ({
      gameId: g.id,
      disputeId,
      homeRegistrationId: g.homeRegistrationId,
      awayRegistrationId: g.awayRegistrationId,
      homePoints: scores.get(g.id)![0],
      awayPoints: scores.get(g.id)![1],
      publicationVersion: 1,
      status: "played" as const,
      pointsSource: { kind: "sheet" as const, version: 1 },
    })),
    occurrences: [],
    withdrawals: [],
  });
  const calculate = async (document = setup) => {
    const context = facts(),
      preview = (d: unknown) =>
        previewRegulationDefinition(d, context, disputeId, 1),
      built = await buildCompetitionDefinition(
        disputeId,
        document,
        { registrationIds, games },
        preview,
      );
    return { ...built, projection: preview(built.definition) };
  };
  const play = (home: string, away: string, stageKind: Game["stageKind"]) => {
    const n = games.length + 1,
      margin = 1 + Math.abs(strength(home) - strength(away)),
      homeWon = wins(home, away);
    games.push({
      id: id(1000 + n),
      disputeId,
      version: 1,
      homeRegistrationId: home,
      awayRegistrationId: away,
      stageKind,
      date: `2026-${String(1 + Math.floor(n / 28)).padStart(2, "0")}-${String(1 + (n % 28)).padStart(2, "0")}`,
      number: String(n),
    });
    scores.set(id(1000 + n), homeWon ? [60 + margin, 60] : [60, 60 + margin]);
  };
  async function finish() {
    for (let turn = 0; turn < 60; turn++) {
      const { definition, projection } = await calculate();
      let played = 0;
      for (const phase of definition.groupPhases)
        for (const group of phase.groups) {
          group.registrationIds.forEach((a, i) =>
            group.registrationIds.slice(i + 1).forEach((b) => {
              const met = games.filter(
                (g) =>
                  group.gameIds.includes(g.id) &&
                  [a, b].includes(g.homeRegistrationId) &&
                  [a, b].includes(g.awayRegistrationId),
              ).length;
              for (let n = met; n < (phase.rules.turns ?? 1); n++, played++)
                play(n % 2 ? b : a, n % 2 ? a : b, "round_robin");
            }),
          );
        }
      for (const s of projection.series)
        if (
          s.home.registrationId &&
          s.away.registrationId &&
          s.status !== "complete"
        ) {
          play(s.home.registrationId, s.away.registrationId, "knockout");
          played++;
        }
      if (!played) return calculate();
    }
    throw Error("O campeonato não terminou.");
  }
  return { games, scores, play, calculate, finish, setup };
}
const from = (
  phase: string,
  who: "qualified" | "rest" | "winners" | "losers",
) => ({
  phase,
  who,
});
const problems = (phases: Phase[], n: number) =>
  planPhases(phases, teams(n)).phases.flatMap((p) =>
    p.problem ? [p.problem.title] : [],
  );
const formats: Record<string, [number, Phase[]]> = {
  "pontos corridos": [6, [newPhase("a", "league", null, { turns: 2 })]],
  "classificatória e playoffs": [
    12,
    [
      newPhase("a", "league", null, { advance: 8 }),
      newPhase("b", "knockout", from("a", "qualified"), {
        thirdPlace: true,
        formats: { "8": "best_of_3", "4": "best_of_5", "2": "two_leg" },
      }),
    ],
  ],
  "3 grupos com os 2 melhores terceiros": [
    12,
    [
      newPhase("a", "groups", null, {
        teams: distribute(teams(12), 3),
        advance: 2,
        best: 2,
      }),
      newPhase("b", "knockout", from("a", "qualified")),
    ],
  ],
  "duas fases de grupos e cruzamento": [
    16,
    [
      newPhase("a", "groups", null, {
        teams: distribute(teams(16), 4),
        advance: 2,
      }),
      newPhase("b", "groups", from("a", "qualified"), {
        groups: 2,
        advance: 2,
      }),
      newPhase("c", "knockout", from("b", "qualified"), { crossed: true }),
    ],
  ],
  "grupos e quadrangular final": [
    8,
    [
      newPhase("a", "groups", null, {
        teams: distribute(teams(8), 2),
        advance: 2,
      }),
      newPhase("b", "league", from("a", "qualified")),
    ],
  ],
  "Ouro e Prata pelas quartas": [
    12,
    [
      newPhase("a", "league", null, { advance: 8 }),
      newPhase("b", "knockout", from("a", "qualified"), { until: 1 }),
      newPhase("c", "league", from("b", "winners"), { name: "Série Ouro" }),
      newPhase("d", "league", from("b", "losers"), { name: "Série Prata" }),
    ],
  ],
  "não classificados em outra chave": [
    12,
    [
      newPhase("a", "league", null, { advance: 8 }),
      newPhase("b", "knockout", from("a", "qualified")),
      newPhase("c", "knockout", from("a", "rest"), { thirdPlace: true }),
    ],
  ],
  "mata-mata direto com 11": [
    11,
    [newPhase("a", "knockout", null, { teams: [teams(11)] })],
  ],
  "dupla eliminação com 12": [
    12,
    [
      newPhase("a", "double", null, {
        teams: [teams(12)],
        formats: { final: "best_of_3" },
      }),
    ],
  ],
};

describe("phases played to the end", () => {
  it.each(Object.entries(formats))("%s", async (_, [count, phases]) => {
    expect(problems(phases, count)).toEqual([]);
    expect(phasesSchema.safeParse(phases).success).toBe(true);
    const c = championship(phases, teams(count)),
      end = await c.finish(),
      plan = planPhases(phases, teams(count)),
      fewest = plan.phases.reduce((n, p) => n + p.games[0], 0);
    expect(end.organizationPendingGameIds).toEqual([]);
    expect(end.warnings).toEqual([]);
    // The favourite always wins, so every series is as short as possible.
    expect(c.games).toHaveLength(fewest);
    expect(end.projection.series.every((s) => s.status === "complete")).toBe(
      true,
    );
    const source = completionPlacementSource(end.definition)!;
    const champion =
      source.kind === "series"
        ? end.projection.series.find((s) => s.id === source.finalSeriesId)!
            .result!.winnerRegistrationId
        : end.projection.groupPhases
            .find((p) => p.phaseId === source.phaseId)!
            .groups[0].standings.rows.find((r) => r.position === 1)!
            .registrationId;
    expect(champion).toBe(id(1));
  });

  it.each([3, 4, 5, 6, 7, 8, 9, 13, 16, 31, 64])(
    "dupla eliminação com %i equipes: só sai quem perde duas vezes",
    async (count) => {
      const phases = [newPhase("a", "double", null, { teams: [teams(count)] })],
        plan = planPhases(phases, teams(count)).phases[0];
      const { bracket } = plan;
      if (bracket?.kind !== "double") throw Error("chave");
      // Results that do not follow the seeds.
      const surprise = (a: string, b: string) =>
        (strength(a) * 7919) % 101 > (strength(b) * 7919) % 101;
      const losses = new Map<string, number>(),
        winners = new Map<number, string>(),
        losers = new Map<number, string>();
      const team = (side: Match["home"]): string =>
        "from" in side
          ? winners.get(side.from.key)!
          : "lost" in side
            ? losers.get(side.lost.key)!
            : side.kind === "team"
              ? side.id
              : "";
      for (const m of bracket.matches) {
        const [a, b] = [team(m.home), team(m.away)];
        expect(a && b && a !== b).toBeTruthy();
        const homeWon = surprise(a, b);
        winners.set(m.key, homeWon ? a : b);
        losers.set(m.key, homeWon ? b : a);
        losses.set(homeWon ? b : a, (losses.get(homeWon ? b : a) ?? 0) + 1);
      }
      expect(bracket.matches).toHaveLength(2 * count - 2);
      const champion = winners.get(bracket.final.key)!,
        second = losers.get(bracket.final.key)!;
      for (const t of teams(count))
        if (t !== champion && t !== second) expect(losses.get(t)).toBe(2);
      expect(losses.get(champion) ?? 0).toBeLessThan(2);
    },
  );
});

describe("filling in the phases", () => {
  const two = (options: Partial<Phase> = {}) => [
    newPhase("a", "groups", null, {
      teams: [
        [id(1), id(4), id(5)],
        [id(2), id(3), id(6)],
      ],
      advance: 2,
    }),
    newPhase("b", "league", from("a", "qualified"), options),
  ];
  it("keeps later phases open until the previous one ends", async () => {
    const c = championship(two(), teams(6));
    c.play(id(1), id(4), "round_robin");
    const partial = await c.calculate();
    expect(partial.definition.groupPhases[1].groups[0].registrationIds).toEqual(
      [],
    );
    const end = await c.finish();
    expect(
      [...end.definition.groupPhases[1].groups[0].registrationIds].sort(),
    ).toEqual([id(1), id(2), id(3), id(4)].sort());
  });
  it("separates the games of teams that meet again in a later phase", async () => {
    const c = championship(two(), teams(6)),
      end = await c.finish(),
      [first, second] = end.definition.groupPhases;
    // 1 × 4 and 2 × 3 are played in both phases.
    expect(first.groups.map((g) => g.gameIds.length)).toEqual([3, 3]);
    expect(second.groups[0].gameIds).toHaveLength(6);
  });
  it("respects a game placed by hand and one kept out", async () => {
    const c = championship(
      [newPhase("a", "knockout", null, { teams: [teams(4)] })],
      teams(4),
    );
    const { definition } = await c.calculate(),
      final = definition.series.at(-1)!;
    c.play(id(1), id(4), "knockout");
    c.play(id(2), id(3), "knockout");
    const out = await c.calculate({
      ...c.setup,
      assignments: [
        { gameId: c.games[0].id, kind: "unassigned" },
        { gameId: c.games[1].id, kind: "series", seriesId: final.id, slot: 1 },
      ],
    });
    expect(out.organizationPendingGameIds).toEqual([c.games[0].id]);
    expect(out.definition.series.at(-1)!.games).toEqual([
      { gameId: c.games[1].id, slot: 1 },
    ]);
    expect(out.definition.series[1].games).toEqual([]);
  });
  it("uses the order defined by hand when the comparison ties", async () => {
    const c = championship(
      [
        newPhase("a", "groups", null, {
          teams: [
            [id(1), id(3)],
            [id(2), id(4)],
          ],
          advance: 1,
          manualOrder: [id(4), id(1)],
        }),
        newPhase("b", "knockout", from("a", "qualified")),
      ],
      teams(4),
    );
    const { projection } = await c.calculate();
    expect(projection.series[0]).toMatchObject({
      home: { registrationId: id(4) },
      away: { registrationId: id(1) },
    });
  });
  it("keeps the identifiers of formats saved before the phases", async () => {
    const before = await buildCompetitionDefinition(
        disputeId,
        defaultCompetitionSetup(),
        { registrationIds: teams(6), games: [] },
      ),
      after = await buildCompetitionDefinition(
        disputeId,
        {
          ...defaultCompetitionSetup(),
          phases: [
            newPhase("grupos-1", "league", null, { advance: 4 }),
            newPhase("mata-1", "knockout", from("grupos-1", "qualified")),
          ],
        },
        { registrationIds: teams(6), games: [] },
      );
    const { title, ...definition } = after.definition;
    expect(title).toMatchObject({ kind: "series" });
    expect(definition).toEqual({
      ...before.definition,
      qualificationPools: before.definition.qualificationPools!.map((pool) => ({
        ...pool,
        manualOrder: undefined,
      })),
    });
  });
});

describe("limits and problems", () => {
  it("points out what would leave the format without an end", () => {
    const cases: [number, Phase[], string][] = [
      [
        8,
        [newPhase("a", "groups", null, { teams: distribute(teams(8), 2) })],
        "4 classificados sem próxima fase",
      ],
      [
        8,
        [
          newPhase("a", "league", null, { advance: 4 }),
          newPhase("b", "knockout", from("a", "qualified"), { until: 1 }),
        ],
        "2 vencedores sem próxima fase",
      ],
      [
        8,
        [
          newPhase("a", "league", null, { advance: 8 }),
          newPhase("b", "league", from("a", "rest")),
        ],
        "Nenhuma equipe chega a esta fase",
      ],
      [
        3,
        [newPhase("a", "groups", null, { teams: [teams(3)] })],
        "Grupos pede pelo menos 4 equipes",
      ],
      [
        8,
        [
          newPhase("a", "league", null, { advance: 4, name: "Final" }),
          newPhase("b", "knockout", from("a", "qualified"), { name: "final" }),
        ],
        "Já existe uma fase com este nome",
      ],
      [
        70,
        [newPhase("a", "knockout", null, { teams: [teams(70)] })],
        "Mata-mata aceita até 64 equipes",
      ],
    ];
    for (const [count, phases, title] of cases)
      expect(problems(phases, count)).toContain(title);
  });
  it("rejects phases out of order, repeated or fed twice by the same teams", () => {
    const a = newPhase("a", "league", null, { advance: 4 }),
      b = newPhase("b", "knockout", from("a", "qualified"));
    expect(phasesSchema.safeParse([a, b]).success).toBe(true);
    expect(phasesSchema.safeParse([b, a]).success).toBe(false);
    expect(phasesSchema.safeParse([a, a]).success).toBe(false);
    expect(phasesSchema.safeParse([a, b, { ...b, id: "c" }]).success).toBe(
      false,
    );
    expect(
      phasesSchema.safeParse([{ ...a, teams: [[id(1)], [id(1)]] }]).success,
    ).toBe(false);
    expect(
      competitionSetupSchema.safeParse({
        ...defaultCompetitionSetup(),
        phases: [],
      }).success,
    ).toBe(false);
  });
  it("offers each destination once and names what is left", () => {
    const phases = [
        newPhase("a", "league", null, { advance: 8 }),
        newPhase("b", "knockout", from("a", "qualified")),
      ],
      plan = planPhases(phases, teams(12));
    expect(availableSources(plan)).toMatchObject([
      { phase: "a", who: "rest", count: 4 },
    ]);
    const all = planPhases(
      [...phases, newPhase("c", "knockout", from("a", "rest"))],
      teams(12),
    );
    expect(all.phases.map((p) => p.name)).toEqual([
      "Classificatória",
      "Mata-mata",
      "9º ao 12º lugar",
    ]);
  });
  it("calculates a saved format even when teams are missing now", async () => {
    for (const [, phases] of Object.values(formats))
      for (const count of [0, 1, 3, 5]) {
        const c = championship(phases, teams(count));
        await expect(c.calculate()).resolves.toBeTruthy();
      }
  });
});

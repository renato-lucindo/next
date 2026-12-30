import { expect, it } from "vitest";
import {
  buildCompetitionDefinition,
  competitionSetupSchema,
  defaultCompetitionSetup,
  type CompetitionSetup,
} from "./format";
import {
  addPhase,
  advanceSuggestion,
  applied,
  applyModel,
  changeType,
  drawTeams,
  includeTeams,
  phaseModels,
  phasesFromSetup,
  removePhase,
  setGroups,
  suggestedSource,
  swapTeams,
  teamOrder,
  typeRefusal,
} from "./phase-edits";
import {
  availableSources,
  distribute,
  phasesSchema,
  phaseTypes,
  planPhases,
  type Phase,
} from "./phases";

const id = (n: number) =>
  `f1920000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const teams = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));

it.each(phaseModels.map((m, i) => [m.name, i] as const))(
  "modelo %s: pronto para salvar com 8 a 24 equipes",
  (_, index) => {
    for (let count = 8; count <= 24; count++) {
      const phases = applyModel(index, teams(count)),
        plan = planPhases(phases, teams(count));
      expect(phasesSchema.safeParse(phases).success).toBe(true);
      if (index === 5 && count === 8) continue; // Ouro e Prata: all advance.
      expect(plan.phases.map((p) => p.problem)).toEqual(
        plan.phases.map(() => null),
      );
    }
  },
);
it("recovers the order that formed the groups", () => {
  for (const [count, groups] of [
    [12, 3],
    [11, 4],
    [7, 2],
  ]) {
    const { phases } = addPhase([], "groups", null, teams(count), { groups });
    expect(phases[0].teams).toEqual(distribute(teams(count), groups));
    expect(teamOrder(phases[0], [])).toEqual(teams(count));
    expect(teamOrder(setGroups(phases, phases[0].id, 2, [])[0], [])).toEqual(
      teams(count),
    );
  }
});
it("swaps, draws and includes teams without losing or repeating any", () => {
  const { phases } = addPhase([], "groups", null, teams(9), { groups: 2 }),
    swapped = swapTeams(phases, id(1), id(2));
  expect(swapped[0].teams![0][0]).toBe(id(2));
  expect(swapped[0].teams![1][0]).toBe(id(1));
  const more = includeTeams(swapped, [id(10), id(11)]);
  expect(more[0].teams!.map((g) => g.length)).toEqual([6, 5]);
  expect(more[0].teams!.flat().sort()).toEqual(teams(11).sort());
  expect(drawTeams(more, teams(11).reverse())[0].teams!.flat()).toHaveLength(
    11,
  );
});
it("removes a phase with the ones that depended on it", () => {
  const phases = applyModel(5, teams(12));
  expect(removePhase(phases, phases[1].id)).toHaveLength(1);
  expect(removePhase(phases, phases[3].id)).toHaveLength(3);
});
it("suggests who goes on after a league that ends by itself", () => {
  for (const [count, expected] of [
    [12, 8],
    [8, 4],
    [4, 2],
  ]) {
    const { phases, id: only } = addPhase([], "league", null, teams(count)),
      plan = planPhases(phases, teams(count));
    expect(suggestedSource(plan)).toBeNull();
    expect(advanceSuggestion(plan)).toEqual({ id: only, count: expected });
  }
});
it("opens formats saved before the phases exactly as they were applied", async () => {
  const cases: Partial<CompetitionSetup>[] = [
    { turns: 2 },
    { seriesFormat: "best_of_3", roundFormats: { "2": "best_of_5" } },
    { knockoutSize: 0, directPerGroup: 0 },
    { memberships: { [id(8)]: null } },
    {
      groupCount: 2,
      directPerGroup: 2,
      memberships: Object.fromEntries(teams(8).map((t, i) => [t, i % 2])),
    },
    {
      groupCount: 3,
      directPerGroup: 2,
      extras: [{ position: 3, count: 2 }],
      knockoutSize: 8,
      memberships: Object.fromEntries(teams(9).map((t, i) => [t, i % 3])),
    },
    { groupCount: 0, manualOrder: [id(3), id(1), id(2), id(4)] },
  ];
  for (const change of cases) {
    const setup = { ...defaultCompetitionSetup(), ...change },
      count = change.groupCount === 3 ? 9 : 8,
      context = { registrationIds: teams(count), games: [] },
      phases = phasesFromSetup(setup, teams(count));
    const before = (await buildCompetitionDefinition(id(900), setup, context))
        .definition,
      after = (
        await buildCompetitionDefinition(
          id(900),
          competitionSetupSchema.parse({ ...setup, phases }),
          context,
        )
      ).definition;
    expect(
      planPhases(phases, teams(count)).phases.flatMap((p) =>
        p.problem ? [p.problem.title] : [],
      ),
    ).toEqual([]);
    const shape = (d: typeof before) => ({
      groups: d.groupPhases.map((p) => ({
        id: p.phaseId,
        turns: p.rules.turns,
        groups: p.groups,
      })),
      phases: d.knockoutPhases,
      series: d.series.map(({ id, phaseId, name, format }) => ({
        id,
        phaseId,
        name,
        format,
      })),
    });
    expect(shape(after)).toEqual(shape(before));
  }
});

/** Random use of the screen: whatever is accepted must be calculable. */
it("never leaves an accepted format that cannot be applied", async () => {
  let seed = 20261230;
  const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    },
    pick = <T>(list: readonly T[]) => list[random(list.length)];
  const accepted = new Set<string>();
  for (let run = 0; run < 250; run++) {
    const count = 2 + random(18),
      ids = teams(count);
    let phases: Phase[] = [];
    for (let step = 0; step < 14; step++) {
      const plan = planPhases(phases, ids),
        target = phases.length ? pick(plan.phases) : null;
      if (!target) phases = addPhase([], pick(phaseTypes), null, ids).phases;
      else {
        const action = random(9),
          phase = target.phase,
          edit = (change: Partial<Phase>) =>
            (phases = applied(plan).map((p) =>
              p.id === phase.id ? { ...p, ...change } : p,
            ));
        if (action <= 1) {
          const source = pick(availableSources(plan));
          if (source && phases.length < 8)
            phases = addPhase(
              applied(plan),
              pick(phaseTypes),
              { phase: source.phase, who: source.who },
              ids,
            ).phases;
        } else if (action === 2) {
          const type = pick(phaseTypes);
          if (type !== phase.type && !typeRefusal(plan, phase.id, type))
            phases = changeType(plan, phase.id, type, ids);
        } else if (action === 3)
          phases = setGroups(applied(plan), phase.id, 2 + random(6), ids);
        else if (action === 4) edit({ advance: random(count + 1) });
        else if (action === 5) edit({ best: random(4), until: random(4) });
        else if (action === 6)
          edit({ thirdPlace: !phase.thirdPlace, crossed: !phase.crossed });
        else if (action === 7) edit({ turns: pick([1, 2] as const) });
        else if (random(4) === 0) phases = removePhase(applied(plan), phase.id);
      }
      phases = applied(planPhases(phases, ids));
      const settled = planPhases(phases, ids);
      // The limits are stable: applying them again changes nothing.
      expect(applied(settled)).toEqual(phases);
      if (!phases.length || settled.phases.some((p) => p.problem)) continue;
      const key = JSON.stringify(phases.map((p) => p.type));
      accepted.add(key + count);
      const parsed = competitionSetupSchema.parse({
          ...defaultCompetitionSetup(),
          phases,
        }),
        { definition, warnings } = await buildCompetitionDefinition(
          id(900),
          parsed,
          { registrationIds: ids, games: [] },
        );
      expect(warnings).toEqual([]);
      // Every accepted format says where the champion comes from.
      expect(definition.title).toBeTruthy();
    }
  }
  expect(accepted.size).toBeGreaterThan(80);
});

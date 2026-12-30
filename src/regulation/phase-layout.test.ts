import { describe, expect, it } from "vitest";
import { applyModel, phaseModels } from "./phase-edits";
import { layoutPhases, matchHeight } from "./phase-layout";
import { planPhases } from "./phases";

const teams = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `f1910000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
  );
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

describe("desenho das fases", () => {
  for (const [index, { name }] of phaseModels.entries())
    for (const count of [8, 12, 13, 16])
      it(`${name} com ${count} equipes não sobrepõe jogos nem fases`, () => {
        const ids = teams(count),
          plan = planPhases(applyModel(index, ids), ids),
          { phases } = layoutPhases(
            plan,
            { team: (id) => id.slice(-2), known: new Map() },
            27,
          );
        expect(phases).toHaveLength(plan.phases.length);
        for (const list of [
          phases,
          ...phases.map((p) =>
            p.matches.map((m) => ({
              ...m,
              y: m.y - matchHeight / 2,
              height: matchHeight,
            })),
          ),
        ])
          list.forEach((a, i) =>
            list.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)),
          );
        for (const p of phases)
          for (const m of p.matches) {
            expect(m.x + m.width).toBeLessThanOrEqual(p.width);
            expect(m.y + matchHeight / 2).toBeLessThanOrEqual(p.height);
          }
      });
  it("liga em linha reta o confronto que recebe um só vencedor", () => {
    const ids = teams(8),
      double = phaseModels.findIndex((m) => m.name === "Dupla eliminação"),
      { phases } = layoutPhases(
        planPhases(applyModel(double, ids), ids),
        { team: () => "Equipe", known: new Map() },
        27,
      );
    // Lower: the second round receives one winner and one loser of the upper.
    const straight = phases[0].lines.filter((l) => /^M\S+ \S+H\S+$/u.test(l));
    expect(straight.length).toBeGreaterThanOrEqual(3);
  });
});

import { expect, it } from "vitest";
import {
  addCondition,
  countActiveFilters,
  describeActiveFilters,
  type FilterPanelState,
} from "./filter-panel-model";

const teams = ["a", "b", "c", "d", "e"].map((id) => ({
  id,
  name: `Equipe ${id}`,
}));
const label = (m: string) => ({ points: "PTS", games: "J" })[m] ?? m;
const base: FilterPanelState<string> = {
  scope: "all",
  teams: { options: teams, selected: null },
  role: "all",
  conditions: [],
};

it("estado padrão não conta filtros nem mostra etiquetas", () => {
  expect(countActiveFilters(base)).toBe(0);
  expect(describeActiveFilters(base, label)).toEqual([]);
});

it("cada filtro ativo vira uma etiqueta que limpa só aquele item", () => {
  const state: FilterPanelState<string> = {
    scope: "playoffs",
    teams: { options: teams, selected: ["a", "b"] },
    role: "bench",
    conditions: [
      { metric: "games", operator: ">=", value: 3 },
      { metric: "points", operator: ">=", value: 10 },
    ],
  };
  expect(countActiveFilters(state)).toBe(5);
  const chips = describeActiveFilters(state, label);
  expect(chips.map((c) => c.label)).toEqual([
    "Eliminatórias",
    "Equipes · 2 de 5",
    "Vindo do banco",
    "J ≥ 3",
    "PTS ≥ 10",
  ]);
  expect(chips.map((c) => c.clear)).toEqual([
    { scope: "all" },
    { teams: { options: teams, selected: null } },
    { role: "all" },
    { conditions: [{ metric: "points", operator: ">=", value: 10 }] },
    { conditions: [{ metric: "games", operator: ">=", value: 3 }] },
  ]);
  expect(
    describeActiveFilters(
      { ...state, teams: { options: teams, selected: [] } },
      label,
    )[1].label,
  ).toBe("Nenhuma equipe");
});

it("seções ausentes não contam", () => {
  const { teams: _t, role: _r, ...rest } = base;
  void _t;
  void _r;
  expect(countActiveFilters({ ...rest, scope: "regular" })).toBe(1);
});

it("condição repetida troca o valor e a sexta é recusada", () => {
  const five = [1, 2, 3, 4, 5].map((value) => ({
    metric: `m${value}`,
    operator: ">=" as const,
    value,
  }));
  expect(addCondition(five, { metric: "x", operator: ">", value: 1 })).toEqual(
    five,
  );
  expect(
    addCondition(five, { metric: "m2", operator: ">=", value: 9 })[1],
  ).toEqual({ metric: "m2", operator: ">=", value: 9 });
});

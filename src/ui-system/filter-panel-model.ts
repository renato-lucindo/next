import type { FilterOperator, PlayerRole } from "../statistics/query-contract";

export interface FilterCondition<M extends string> {
  metric: M;
  operator: FilterOperator;
  value: number;
}
export type FilterScope = "regular" | "playoffs" | "all";
export interface FilterPanelState<M extends string> {
  scope: FilterScope;
  /** `selected: null` means every team. */
  teams?: {
    options: { id: string; name: string }[];
    selected: string[] | null;
  };
  /** Absent sections are hidden. */
  role?: PlayerRole;
  conditions: FilterCondition<M>[];
}
export type FilterPanelPatch<M extends string> = Partial<FilterPanelState<M>>;

export const MAX_CONDITIONS = 5;
export const SCOPE_LABELS: Record<FilterScope, string> = {
  regular: "Fase regular",
  playoffs: "Eliminatórias",
  all: "Todas as fases",
};
export const ROLE_LABELS: Record<PlayerRole, string> = {
  all: "Todos",
  starter: "Como titular",
  bench: "Vindo do banco",
};
export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  ">=": "≥",
  ">": ">",
  "<=": "≤",
  "<": "<",
  "=": "=",
};
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

export function conditionLabel<M extends string>(
  c: FilterCondition<M>,
  metricLabel: (m: M) => string,
) {
  return `${metricLabel(c.metric)} ${OPERATOR_LABELS[c.operator]} ${number.format(c.value)}`;
}

export function describeActiveFilters<M extends string>(
  s: FilterPanelState<M>,
  metricLabel: (m: M) => string,
): { id: string; label: string; clear: FilterPanelPatch<M> }[] {
  const chips: { id: string; label: string; clear: FilterPanelPatch<M> }[] = [];
  if (s.scope !== "all")
    chips.push({
      id: "scope",
      label: SCOPE_LABELS[s.scope],
      clear: { scope: "all" },
    });
  if (s.teams && s.teams.selected !== null)
    chips.push({
      id: "teams",
      label: s.teams.selected.length
        ? `Equipes · ${s.teams.selected.length} de ${s.teams.options.length}`
        : "Nenhuma equipe",
      clear: { teams: { ...s.teams, selected: null } },
    });
  if (s.role && s.role !== "all")
    chips.push({
      id: "role",
      label: ROLE_LABELS[s.role],
      clear: { role: "all" },
    });
  s.conditions.forEach((c, index) =>
    chips.push({
      id: `condition-${index}`,
      label: conditionLabel(c, metricLabel),
      clear: { conditions: s.conditions.filter((_, i) => i !== index) },
    }),
  );
  return chips;
}

export function countActiveFilters<M extends string>(
  s: FilterPanelState<M>,
): number {
  return describeActiveFilters(s, String).length;
}

/** Same metric and operator replace the value; past the limit the list is unchanged. */
export function addCondition<M extends string>(
  list: FilterCondition<M>[],
  c: FilterCondition<M>,
): FilterCondition<M>[] {
  const index = list.findIndex(
    (f) => f.metric === c.metric && f.operator === c.operator,
  );
  if (index >= 0) return list.map((f, i) => (i === index ? c : f));
  return list.length >= MAX_CONDITIONS ? list : [...list, c];
}

/** Default state of every section the screen shows. */
export function clearedFilters<M extends string>(
  s: FilterPanelState<M>,
): FilterPanelPatch<M> {
  return {
    scope: "all",
    conditions: [],
    ...(s.teams ? { teams: { ...s.teams, selected: null } } : {}),
    ...(s.role ? { role: "all" as const } : {}),
  };
}

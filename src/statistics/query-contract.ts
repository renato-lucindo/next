import { z } from "zod";
import {
  STATISTICS_COLUMN_KEYS,
  STATISTICS_METRICS,
  type StatisticsMetric,
} from "./metrics";
import {
  parseBoxscoreGameScope,
  parseBoxscoreStatisticsMode,
  type BoxscoreGameScope,
  type BoxscoreStatisticsMode,
} from "../../especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/modulos/source/app/modules/statistics/boxscore-statistics-contract";
export type FilterOperator = ">=" | ">" | "<=" | "<" | "=";
export type PlayerRole = "all" | "starter" | "bench";
export interface StatisticsQuery {
  registrationId?: string;
  dataset: "all" | "boxscore";
  mode: BoxscoreStatisticsMode;
  scope: BoxscoreGameScope;
  role: PlayerRole;
  sort: StatisticsMetric | "player" | "team";
  direction: "asc" | "desc";
  search: string;
  teams: string[] | null;
  filters: {
    metric: StatisticsMetric;
    operator: FilterOperator;
    value: number;
  }[];
  page: number;
  pageSize: 20 | 30 | 50 | 100;
  compare: string[];
  preset: "essentials" | "simple" | "all" | "custom";
  /** Remembered preference: MIN is hidden, not removed, in per-30. */
  columns: StatisticsMetric[];
}
const isMetric = (value: string): value is StatisticsMetric =>
  Object.hasOwn(STATISTICS_METRICS, value);
const isColumn = (value: string): value is StatisticsMetric =>
  isMetric(value) && value !== "gamesStarted";
export const SCORESHEET_PLAYER_COLUMNS: StatisticsMetric[] = [
  "games",
  "points",
  "pointsPerGame",
  "pointsShare",
  "twoMade",
  "threeMade",
  "freeMade",
  "foulsCommitted",
  "technicalFouls",
  "unsportsmanlikeFouls",
  "fiveFouls",
  "disqualifications",
];
export const STATISTICS_COLUMN_PRESETS: Record<
  "essentials" | "simple" | "all",
  StatisticsMetric[]
> = {
  essentials: [
    "games",
    "minutes",
    "points",
    "pointsPerGame",
    "rebounds",
    "assists",
    "steals",
    "blocks",
    "turnovers",
    "foulsCommitted",
    "fieldGoalPercentage",
    "threePointPercentage",
    "freeThrowPercentage",
    "efficiency",
    "plusMinus",
  ],
  simple: [
    "games",
    "points",
    "pointsPerGame",
    "twoMade",
    "threeMade",
    "freeMade",
    "foulsCommitted",
    "disqualifications",
  ],
  all: STATISTICS_COLUMN_KEYS,
};
/** A dispute without any box score shows the sheet set in place of the default one. */
export function scoresheetColumns(columns: StatisticsMetric[]) {
  // Per-30 responses leave MIN out of the same set.
  const key = (list: StatisticsMetric[]) =>
    list.filter((c) => c !== "minutes").join();
  return key(columns) === key(STATISTICS_COLUMN_PRESETS.essentials)
    ? [...SCORESHEET_PLAYER_COLUMNS]
    : SCORESHEET_PLAYER_COLUMNS.filter((c) => columns.includes(c));
}
const uuid = (s: string): string[] =>
  z.uuid().safeParse(s).success ? [s.toLowerCase()] : [];
const unique = <T>(values: T[]) => [...new Set(values)];
const operators = new Set<FilterOperator>([">=", ">", "<=", "<", "="]);
export interface MetricFilter<M extends string> {
  metric: M;
  operator: FilterOperator;
  value: number;
}
/** `metric:op:value` entries joined by `;`; only the first five entries count. */
export function parseMetricFilters<M extends string>(
  raw: string | null,
  isMetric: (value: string) => value is M,
): MetricFilter<M>[] {
  return (raw ?? "")
    .split(";")
    .slice(0, 5)
    .flatMap((entry) => {
      const [metric, operator, value, ...rest] = entry.split(":"),
        number = Number(value);
      return metric &&
        isMetric(metric) &&
        operators.has(operator as FilterOperator) &&
        value?.trim() &&
        !rest.length &&
        Number.isFinite(number)
        ? [{ metric, operator: operator as FilterOperator, value: number }]
        : [];
    });
}
export const serializeMetricFilters = (filters: MetricFilter<string>[]) =>
  filters.map((f) => `${f.metric}:${f.operator}:${f.value}`).join(";");
export function matchesFilter(
  value: number,
  operator: FilterOperator,
  target: number,
) {
  switch (operator) {
    case ">=":
      return value >= target;
    case ">":
      return value > target;
    case "<=":
      return value <= target;
    case "<":
      return value < target;
    case "=":
      return value === target;
  }
}
export const normalizeStatisticsSearch = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

/** Adapted from the portable parser; public identities are UUIDs in this implementation. */
export function parseStatisticsQuery(
  params: URLSearchParams,
  defaultPreset: "essentials" | "all" = "essentials",
): StatisticsQuery {
  const mode = parseBoxscoreStatisticsMode(params.get("mode")),
    requestedSort = params.get("sort") ?? "points",
    sort =
      requestedSort === "player" ||
      requestedSort === "team" ||
      isColumn(requestedSort)
        ? requestedSort
        : "points",
    preset =
      params.get("preset") === "simple"
        ? "simple"
        : params.get("preset") === "all"
          ? "all"
          : params.get("preset") === "custom"
            ? "custom"
            : params.get("preset") === "essentials"
              ? "essentials"
              : defaultPreset,
    columns = unique((params.get("columns") ?? "").split(",").filter(isColumn)),
    page = Number(params.get("page"));
  return {
    ...(params.has("registrationId")
      ? {
          registrationId: z
            .uuid()
            .parse(params.get("registrationId"))
            .toLowerCase(),
        }
      : {}),
    dataset: params.get("dataset") === "boxscore" ? "boxscore" : "all",
    mode,
    scope: parseBoxscoreGameScope(params.get("scope")),
    role:
      params.get("role") === "starter"
        ? "starter"
        : params.get("role") === "bench"
          ? "bench"
          : "all",
    sort: mode === "per-30" && sort === "minutes" ? "points" : sort,
    direction: params.get("dir") === "asc" ? "asc" : "desc",
    search: (params.get("q") ?? "").trim().slice(0, 80),
    teams: params.has("team")
      ? unique(params.getAll("team").flatMap(uuid)).slice(0, 32)
      : null,
    filters: parseMetricFilters(params.get("filters"), isMetric).filter(
      (f) => !(mode === "per-30" && f.metric === "minutes"),
    ),
    page:
      /^[1-9][0-9]*$/u.test(params.get("page") ?? "") &&
      Number.isSafeInteger(page)
        ? page
        : 1,
    pageSize:
      params.get("pageSize") === "100"
        ? 100
        : params.get("pageSize") === "50"
          ? 50
          : params.get("pageSize") === "30"
            ? 30
            : 20,
    compare: unique(
      (params.get("compare") ?? "").split(",").flatMap(uuid),
    ).slice(0, 2),
    preset,
    columns:
      columns.length || (params.has("columns") && preset === "custom")
        ? columns
        : [
            ...STATISTICS_COLUMN_PRESETS[
              preset === "custom" ? "essentials" : preset
            ],
          ],
  };
}
export function serializeStatisticsQuery(
  query: StatisticsQuery,
): URLSearchParams {
  const p = new URLSearchParams({
    dataset: query.dataset,
    mode: query.mode,
    scope: query.scope,
    sort: query.sort,
    dir: query.direction,
    page: String(query.page),
    preset: query.preset,
    columns: query.columns.join(","),
  });
  if (query.role !== "all") p.set("role", query.role);
  if (query.pageSize !== 20) p.set("pageSize", String(query.pageSize));
  if (query.registrationId) p.set("registrationId", query.registrationId);
  if (query.search) p.set("q", query.search);
  if (query.teams !== null)
    for (const id of query.teams.length ? query.teams : [""])
      p.append("team", id);
  if (query.filters.length)
    p.set("filters", serializeMetricFilters(query.filters));
  if (query.compare.length) p.set("compare", query.compare.join(","));
  return p;
}
export function updateStatisticsQuery(
  query: StatisticsQuery,
  patch: Partial<StatisticsQuery>,
) {
  return parseStatisticsQuery(
    serializeStatisticsQuery({
      ...query,
      ...patch,
      page:
        (patch.dataset !== undefined && patch.dataset !== query.dataset) ||
        (patch.mode !== undefined && patch.mode !== query.mode) ||
        (patch.scope !== undefined && patch.scope !== query.scope) ||
        (patch.role !== undefined && patch.role !== query.role) ||
        (patch.pageSize !== undefined && patch.pageSize !== query.pageSize)
          ? 1
          : (patch.page ?? query.page),
    }),
  );
}

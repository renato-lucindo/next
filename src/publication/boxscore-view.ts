import {
  STATISTICS_METRICS,
  type StatisticsMetric,
} from "../statistics/metrics";
import {
  BOXSCORE_GROUPS,
  type BoxscoreGroup,
} from "../statistics/boxscore-groups";
import type { PublicPdfGame, PublicResult } from "./pdf-contract";
import type { Side } from "./game-view";

type Player = PublicPdfGame["facts"]["players"][number];
type Advanced = NonNullable<Player["advanced"]>;
export type BoxscorePlayer = Player & { advanced: Advanced };
export interface BoxscoreColumn {
  key: string;
  label: string;
  name: string;
  kind: "time" | "shooting" | "count" | "percentage";
  /** Best value of the team in bold; only where it is read at a glance. */
  highlight: boolean;
  value: (p: BoxscorePlayer) => number | null;
  /** Only when makes and attempts come from the same source. */
  attempted?: (p: BoxscorePlayer) => number;
  /** Ratio of two sums, never an average of the athletes' percentages. */
  ratio?: (p: BoxscorePlayer) => { made: number; attempted: number };
  /** Plus/minus is individual: adding it up says nothing about the team. */
  total: boolean;
}
const metric = (key: StatisticsMetric) => ({
  key,
  label: STATISTICS_METRICS[key].label,
  name: STATISTICS_METRICS[key].name,
});
const count = (
  key: StatisticsMetric,
  value: BoxscoreColumn["value"],
  options: Partial<Pick<BoxscoreColumn, "highlight" | "total">> = {},
): BoxscoreColumn => ({
  ...metric(key),
  kind: "count",
  highlight: false,
  total: true,
  value,
  ...options,
});

/** A game whose individual statistics came from a confirmed PDF box score. */
export function isBoxscoreGame(r: PublicResult): r is PublicPdfGame {
  return "origins" in r.facts && r.facts.origins.playerAdvanced !== null;
}
export function boxscoreColumns(r: PublicPdfGame): BoxscoreColumn[] {
  // Makes from a manual sheet must not be paired with attempts from the PDF.
  const paired = r.facts.origins.scorePoints.kind === "pdf";
  const shooting = (
    key: "twoMade" | "threeMade" | "freeMade",
    made: "two" | "three" | "free",
    attempts: "twoPoints" | "threePoints" | "freeThrows",
  ): BoxscoreColumn => ({
    ...metric(key),
    ...(paired
      ? {
          name: `${STATISTICS_METRICS[key].name}: ${key === "freeMade" ? "convertidos/tentados" : "convertidas/tentadas"}`,
          attempted: (p: BoxscorePlayer) => p.advanced[attempts].attempted,
        }
      : {}),
    kind: "shooting",
    highlight: false,
    total: true,
    value: (p: BoxscorePlayer) => p[made],
  });
  const percentage = (
    head: Pick<BoxscoreColumn, "key" | "label" | "name">,
    attempts: "fieldGoals" | "twoPoints" | "threePoints" | "freeThrows",
  ): BoxscoreColumn => ({
    ...head,
    kind: "percentage",
    highlight: false,
    total: true,
    value: (p) => shootingRate([p.advanced[attempts]]),
    ratio: (p) => p.advanced[attempts],
  });
  const known = (value: BoxscoreColumn["value"]) =>
    r.facts.players.some(
      (p) => p.played && value(p as BoxscorePlayer) !== null,
    );
  return [
    {
      ...metric("minutes"),
      kind: "time",
      highlight: false,
      total: true,
      value: (p: BoxscorePlayer) => p.advanced.secondsPlayed,
    },
    count("points", (p) => p.points, { highlight: true }),
    count("rebounds", (p) => p.advanced.rebounds, { highlight: true }),
    count("assists", (p) => p.advanced.assists, { highlight: true }),
    ...(paired
      ? [percentage(metric("fieldGoalPercentage"), "fieldGoals")]
      : []),
    shooting("twoMade", "two", "twoPoints"),
    ...(paired
      ? [
          percentage(
            {
              key: "twoPointPercentage",
              label: "2P%",
              name: "Aproveitamento de dois pontos",
            },
            "twoPoints",
          ),
        ]
      : []),
    shooting("threeMade", "three", "threePoints"),
    ...(paired
      ? [percentage(metric("threePointPercentage"), "threePoints")]
      : []),
    shooting("freeMade", "free", "freeThrows"),
    ...(paired
      ? [percentage(metric("freeThrowPercentage"), "freeThrows")]
      : []),
    count("offensiveRebounds", (p) => p.advanced.offensiveRebounds),
    count("defensiveRebounds", (p) => p.advanced.defensiveRebounds),
    count("steals", (p) => p.advanced.steals),
    count("blocks", (p) => p.advanced.blocks),
    count("turnovers", (p) => p.advanced.turnovers),
    count("foulsCommitted", (p) => p.advanced.foulsCommitted),
    count("foulsReceived", (p) => p.foulsReceived),
    count("efficiency", (p) => p.advanced.efficiency),
    count("plusMinus", (p) => p.advanced.plusMinus, { total: false }),
  ].filter((column) => known(column.value)) as BoxscoreColumn[];
}
/** Columns of each group, in its order; a group nobody has data for is left out. */
export function boxscoreGroups(r: PublicPdfGame) {
  const columns = boxscoreColumns(r);
  return BOXSCORE_GROUPS.map((g) => ({
    key: g.key as BoxscoreGroup,
    label: g.label as string,
    columns: g.metrics.flatMap((m) => columns.filter((c) => c.key === m)),
  })).filter((g) => g.columns.length);
}
export const boxscoreRows = (r: PublicPdfGame, side: Side) =>
  r.facts.players.filter(
    (p) => p.side === side && p.played,
  ) as BoxscorePlayer[];
/** Null without attempts: 0/0 is not 0%. */
export function shootingRate(shots: { made: number; attempted: number }[]) {
  const attempted = shots.reduce((n, s) => n + s.attempted, 0);
  return attempted
    ? (100 * shots.reduce((n, s) => n + s.made, 0)) / attempted
    : null;
}
export const columnTotal = (rows: BoxscorePlayer[], column: BoxscoreColumn) =>
  !column.total
    ? null
    : column.ratio
      ? shootingRate(rows.map(column.ratio))
      : boxscoreTotal(rows, column.value);
/** Sum of the athletes; unknown as soon as one of them is unknown. */
export function boxscoreTotal(
  rows: BoxscorePlayer[],
  value: BoxscoreColumn["value"],
) {
  let total = 0;
  for (const row of rows) {
    const n = value(row);
    if (n === null) return null;
    total += n;
  }
  return total;
}
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export function boxscoreText(column: BoxscoreColumn, value: number | null) {
  if (value === null) return "—";
  if (column.kind === "time") return clock(value);
  const text = value.toLocaleString("pt-BR", {
    minimumFractionDigits: column.kind === "percentage" ? 1 : 0,
    maximumFractionDigits: 1,
  });
  return column.key === "plusMinus" && value > 0 ? `+${text}` : text;
}

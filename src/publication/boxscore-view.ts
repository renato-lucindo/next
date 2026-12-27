import {
  STATISTICS_METRICS,
  type StatisticsMetric,
} from "../statistics/metrics";
import type { PublicPdfGame, PublicResult } from "./pdf-contract";
import type { Side } from "./game-view";

type Player = PublicPdfGame["facts"]["players"][number];
type Advanced = NonNullable<Player["advanced"]>;
export type BoxscorePlayer = Player & { advanced: Advanced };
export interface BoxscoreColumn {
  key: string;
  label: string;
  name: string;
  kind: "time" | "shooting" | "count";
  /** Best value of the team in bold; never for time, turnovers or fouls. */
  highlight: boolean;
  value: (p: BoxscorePlayer) => number | null;
  /** Only when makes and attempts come from the same source. */
  attempted?: (p: BoxscorePlayer) => number;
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
  highlight: true,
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
    highlight: true,
    total: true,
    value: (p: BoxscorePlayer) => p[made],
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
    count("points", (p) => p.points),
    shooting("twoMade", "two", "twoPoints"),
    shooting("threeMade", "three", "threePoints"),
    shooting("freeMade", "free", "freeThrows"),
    count("offensiveRebounds", (p) => p.advanced.offensiveRebounds),
    count("defensiveRebounds", (p) => p.advanced.defensiveRebounds),
    count("rebounds", (p) => p.advanced.rebounds),
    count("assists", (p) => p.advanced.assists),
    count("turnovers", (p) => p.advanced.turnovers, { highlight: false }),
    count("steals", (p) => p.advanced.steals),
    count("blocks", (p) => p.advanced.blocks),
    count("foulsCommitted", (p) => p.advanced.foulsCommitted, {
      highlight: false,
    }),
    count("foulsReceived", (p) => p.foulsReceived, { highlight: false }),
    count("efficiency", (p) => p.advanced.efficiency),
    count("plusMinus", (p) => p.advanced.plusMinus, {
      highlight: false,
      total: false,
    }),
  ].filter((column) => known(column.value)) as BoxscoreColumn[];
}
export const boxscoreRows = (r: PublicPdfGame, side: Side) =>
  r.facts.players.filter(
    (p) => p.side === side && p.played,
  ) as BoxscorePlayer[];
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
  const text = value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return column.key === "plusMinus" && value > 0 ? `+${text}` : text;
}

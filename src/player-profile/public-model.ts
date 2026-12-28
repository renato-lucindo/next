import {
  aggregateCareerStatistics,
  validateCareerFacts,
} from "../statistics/aggregate";
import {
  STATISTICS_METRICS,
  type StatisticsMetric,
} from "../statistics/metrics";
import type { ConfirmedPlayerGame } from "./participation-contract";
import type { PlayerProfilePage } from "./page-contract";

/** Known for every published game, from a sheet or from a box score. */
export const SHEET_PROFILE_METRICS = [
  "points",
  "twoMade",
  "threeMade",
  "freeMade",
  "foulsCommitted",
] as const;
/** Only box score games record these. */
export const BOXSCORE_PROFILE_METRICS = [
  "minutes",
  "rebounds",
  "assists",
  "turnovers",
  "steals",
  "blocks",
  "fieldGoalPercentage",
  "threePointPercentage",
  "freeThrowPercentage",
  "efficiency",
  "offensiveRebounds",
  "defensiveRebounds",
  "foulsReceived",
  "plusMinus",
] as const;
/** Display order; careers without a box score keep only the sheet ones. */
export const PROFILE_METRICS = [
  "points",
  "rebounds",
  "assists",
  "fieldGoalPercentage",
  "twoMade",
  "threeMade",
  "threePointPercentage",
  "freeMade",
  "freeThrowPercentage",
  "steals",
  "blocks",
  "turnovers",
  "foulsCommitted",
  "minutes",
  "efficiency",
  "offensiveRebounds",
  "defensiveRebounds",
  "foulsReceived",
  "plusMinus",
] as const;
export type ProfileMetric = (typeof PROFILE_METRICS)[number];
/** The remaining ones are offered in "Filtrar e ajustar". */
export const DEFAULT_PROFILE_METRICS: ProfileMetric[] = PROFILE_METRICS.slice(
  0,
  PROFILE_METRICS.indexOf("efficiency") + 1,
);
export const hasBoxscore = (games: ConfirmedPlayerGame[]) =>
  games.some((g) => g.fact.played && g.fact.advanced !== null);
export const profileMetrics = (
  games: ConfirmedPlayerGame[],
): readonly ProfileMetric[] =>
  hasBoxscore(games) ? PROFILE_METRICS : SHEET_PROFILE_METRICS;
export type PublicCareer = {
  page: PlayerProfilePage;
  games: ConfirmedPlayerGame[];
  history: PlayerProfilePage["history"];
};

const coverageOf = (metric: ProfileMetric) =>
  metric === "foulsCommitted"
    ? "foulGames"
    : metric === "foulsReceived"
      ? "foulsReceivedGames"
      : metric === "plusMinus"
        ? "plusMinusGames"
        : (BOXSCORE_PROFILE_METRICS as readonly string[]).includes(metric)
          ? "advancedGames"
          : "scoringGames";

export function careerStatistics(
  games: ConfirmedPlayerGame[],
  personId: string,
  mode: "per-game" | "total" = "per-game",
) {
  const facts = games.map((g) => g.fact);
  const summary = aggregateCareerStatistics(facts, personId, {
    mode,
    minimumSeconds: 1,
  });
  // The profile describes the entire selected participation, never a partial average.
  if (summary)
    for (const metric of PROFILE_METRICS) {
      const covered = summary.coverage[coverageOf(metric)];
      if (!summary.gamesPlayed || covered !== summary.gamesPlayed)
        summary.metrics[metric] = { status: "unavailable", value: null };
    }
  return summary;
}

export function chronologicalGames(games: ConfirmedPlayerGame[]) {
  return [...games].sort(
    (a, b) =>
      (b.game.date ?? "").localeCompare(a.game.date ?? "") ||
      (b.game.time ?? "").localeCompare(a.game.time ?? "") ||
      b.fact.gameId.localeCompare(a.fact.gameId),
  );
}
export function careerGroups(career: PublicCareer) {
  const groups = new Map<string, ConfirmedPlayerGame[]>();
  for (const game of career.games) {
    const key = `${game.fact.disputeId}/${game.fact.registration.registrationId}`;
    const rows = groups.get(key) ?? [];
    rows.push(game);
    groups.set(key, rows);
  }
  return career.history.map((history) => ({
    key: `${history.disputeId}/${history.registration.registrationId}`,
    history,
    games:
      groups.get(
        `${history.disputeId}/${history.registration.registrationId}`,
      ) ?? [],
  }));
}

export function validatePublicCareer(career: PublicCareer) {
  const { page, games, history } = career;
  if (
    games.length !== page.games.total ||
    history.length !== page.historyPagination.total ||
    new Set(
      history.map((h) => `${h.disputeId}/${h.registration.registrationId}`),
    ).size !== history.length
  )
    throw Error("Histórico incompleto. Atualize o perfil.");
  validateCareerFacts(
    games.map((g) => g.fact),
    page.personId,
  );
  const groups = careerGroups(career);
  if (
    groups.some(
      (g) =>
        g.games.length !== g.history.relatedGames ||
        g.games.filter((p) => p.fact.played).length !== g.history.playedGames,
    ) ||
    groups.reduce((n, g) => n + g.games.length, 0) !== games.length
  )
    throw Error("As participações publicadas mudaram. Atualize o perfil.");
  return career;
}

export const metricLabel = (metric: StatisticsMetric) =>
  metric === "foulsCommitted"
    ? "FC"
    : ((
        {
          points: "PTS",
          twoMade: "2P",
          threeMade: "3P",
          freeMade: "LL",
        } as Partial<Record<StatisticsMetric, string>>
      )[metric] ?? STATISTICS_METRICS[metric].label);

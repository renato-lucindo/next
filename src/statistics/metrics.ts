import { BOXSCORE_METRICS as ALL_BOXSCORE_METRICS } from "../../especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/modulos/source/app/modules/statistics/boxscore-metrics";

const { games, ...BOXSCORE_METRICS } = ALL_BOXSCORE_METRICS;
// Starts travel with games: the player tables show them together as J/T.
export const STATISTICS_METRICS = {
  games,
  gamesStarted: {
    label: "JT",
    name: "Jogos como titular",
    normalizable: false,
    lowerIsBetter: false,
  },
  ...BOXSCORE_METRICS,
  pointsShare: {
    label: "PP%",
    name: "Participação nos Pontos",
    normalizable: false,
    lowerIsBetter: false,
  },
  technicalFouls: {
    label: "T",
    name: "Faltas técnicas",
    normalizable: true,
    lowerIsBetter: true,
  },
  unsportsmanlikeFouls: {
    label: "U",
    name: "Faltas antidesportivas",
    normalizable: true,
    lowerIsBetter: true,
  },
  fiveFouls: {
    label: "5F",
    name: "Exclusões por cinco faltas",
    normalizable: false,
    lowerIsBetter: true,
  },
  pointsPerGame: {
    label: "PPJ",
    name: "Pontos por jogo",
    normalizable: false,
    lowerIsBetter: false,
  },
  disqualifications: {
    label: "GD",
    name: "Desqualificações",
    normalizable: false,
    lowerIsBetter: true,
  },
  twoMade: {
    label: "2P",
    name: "Cestas de dois",
    normalizable: true,
    lowerIsBetter: false,
  },
  threeMade: {
    label: "3P",
    name: "Cestas de três",
    normalizable: true,
    lowerIsBetter: false,
  },
  freeMade: {
    label: "LL",
    name: "Lances livres",
    normalizable: true,
    lowerIsBetter: false,
  },
} as const;
export type StatisticsMetric = keyof typeof STATISTICS_METRICS;
/** Metrics that can be a column or a sort key. Starts are only shown inside the J/T games cell. */
export const STATISTICS_COLUMN_KEYS = (
  Object.keys(STATISTICS_METRICS) as StatisticsMetric[]
).filter((key) => key !== "gamesStarted");

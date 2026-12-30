/** The box score is read in three short tables, never in one with 20 columns. */
export const BOXSCORE_GROUPS = [
  {
    key: "main",
    label: "Principais",
    metrics: [
      "minutes",
      "points",
      "rebounds",
      "assists",
      "steals",
      "blocks",
      "efficiency",
    ],
  },
  {
    key: "shooting",
    label: "Arremessos",
    metrics: [
      "fieldGoalPercentage",
      "twoMade",
      "twoPointPercentage",
      "threeMade",
      "threePointPercentage",
      "freeMade",
      "freeThrowPercentage",
    ],
  },
  {
    key: "other",
    label: "Outros",
    metrics: [
      "offensiveRebounds",
      "defensiveRebounds",
      "turnovers",
      "foulsCommitted",
      "foulsReceived",
      "plusMinus",
    ],
  },
] as const;
export type BoxscoreGroup = (typeof BOXSCORE_GROUPS)[number]["key"];

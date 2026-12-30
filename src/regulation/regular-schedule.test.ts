import { describe, expect, it } from "vitest";
import {
  generateRegularSchedule,
  type ScheduleGroup,
} from "./regular-schedule";

const ids = Array.from(
  { length: 8 },
  (_, i) => `10000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
);
const group = (
  registrationIds: string[],
  options: Partial<ScheduleGroup> = {},
): ScheduleGroup => ({
  phase: 0,
  registrationIds,
  turns: 1,
  gameIds: [],
  ...options,
});
const input = (count = 4, turns: 1 | 2 = 1) => ({
  groups: [group(ids.slice(0, count), { turns })],
  games: [],
});
const pair = (a: string, b: string) => [a, b].sort().join(":");

describe("confrontos da fase regular", () => {
  for (const count of [2, 3, 4, 5, 8]) {
    it(`gera todos os pares de ${count} equipes sem repetir equipe na rodada`, () => {
      const games = generateRegularSchedule(input(count));
      expect(games).toHaveLength((count * (count - 1)) / 2);
      expect(
        new Set(
          games.map((g) => pair(g.homeRegistrationId, g.awayRegistrationId)),
        ).size,
      ).toBe(games.length);
      for (const round of new Set(games.map((g) => g.round))) {
        const teams = games
          .filter((g) => g.round === round)
          .flatMap((g) => [g.homeRegistrationId, g.awayRegistrationId]);
        expect(new Set(teams).size).toBe(teams.length);
      }
      expect(generateRegularSchedule(input(count))).toEqual(games);
    });
  }
  it("inverte o mando e continua as rodadas no segundo turno", () => {
    const games = generateRegularSchedule(input(4, 2));
    expect(games).toHaveLength(12);
    for (const game of games.slice(0, 6))
      expect(games).toContainEqual({
        ...game,
        homeRegistrationId: game.awayRegistrationId,
        awayRegistrationId: game.homeRegistrationId,
        round: game.round + 3,
      });
  });
  it("gera somente dentro dos grupos definidos", () => {
    const groups = [group(ids.slice(0, 2)), group(ids.slice(2, 5))],
      games = generateRegularSchedule({ groups, games: [] });
    expect(games).toHaveLength(4);
    for (const g of games)
      expect(groups[g.groupIndex].registrationIds).toEqual(
        expect.arrayContaining([g.homeRegistrationId, g.awayRegistrationId]),
      );
  });
  it("fase seguinte continua as rodadas e repete adversários da anterior", () => {
    const played = generateRegularSchedule(input(4)).map((g, i) => ({
        ...g,
        id: String(i),
        stageKind: "round_robin" as const,
      })),
      groups = [
        group(ids.slice(0, 4), { gameIds: played.map((g) => g.id) }),
        group([ids[0], ids[1]], { phase: 1, turns: 2 }),
        // Ainda sem equipes definidas.
        group([], { phase: 1 }),
      ],
      games = generateRegularSchedule({ groups, games: played });
    expect(games.map((g) => [g.groupIndex, g.round])).toEqual([
      [1, 4],
      [1, 5],
    ]);
  });
  it("não repete jogo existente, mesmo com mando invertido, e completa o returno", () => {
    const existing = [
      {
        homeRegistrationId: ids[1],
        awayRegistrationId: ids[0],
        stageKind: "round_robin" as const,
      },
    ];
    expect(generateRegularSchedule({ ...input(2), games: existing })).toEqual(
      [],
    );
    expect(
      generateRegularSchedule({ ...input(2, 2), games: existing }),
    ).toEqual([
      {
        homeRegistrationId: ids[0],
        awayRegistrationId: ids[1],
        round: 2,
        groupIndex: 0,
      },
    ]);
    expect(
      generateRegularSchedule({
        ...input(2, 2),
        games: [...existing, ...existing],
      }),
    ).toEqual([]);
    expect(
      generateRegularSchedule({
        ...input(2),
        games: [{ ...existing[0], stageKind: "knockout" }],
      }),
    ).toHaveLength(1);
  });
  it("respeita as rodadas já ocupadas pelos jogos existentes", () => {
    const [a, b, c, d] = ids;
    const existing = [
      {
        homeRegistrationId: a,
        awayRegistrationId: b,
        stageKind: "round_robin" as const,
        round: 1,
      },
    ];
    for (const turns of [1, 2] as const) {
      const games = generateRegularSchedule({
        ...input(4, turns),
        games: existing,
      });
      expect(games).toHaveLength(6 * turns - 1);
      const all = [...existing, ...games];
      for (const round of new Set(all.map((g) => g.round))) {
        const teams = all
          .filter((g) => g.round === round)
          .flatMap((g) => [g.homeRegistrationId, g.awayRegistrationId]);
        expect(new Set(teams).size).toBe(teams.length);
      }
      expect(
        games.some(
          (g) =>
            pair(g.homeRegistrationId, g.awayRegistrationId) === pair(a, b),
        ),
      ).toBe(turns === 2);
      expect(
        new Set(
          games.map((g) => pair(g.homeRegistrationId, g.awayRegistrationId)),
        ),
      ).toEqual(
        new Set(
          [
            [a, c],
            [a, d],
            [b, c],
            [b, d],
            [c, d],
            ...(turns === 2 ? [[a, b]] : []),
          ].map(([x, y]) => pair(x, y)),
        ),
      );
    }
  });
  it("ignora rodadas de jogos eliminatórios ao ocupar rodadas", () => {
    expect(
      generateRegularSchedule({
        ...input(4),
        games: [
          {
            homeRegistrationId: ids[0],
            awayRegistrationId: ids[1],
            stageKind: "knockout",
            round: 1,
          },
        ],
      }),
    ).toEqual(generateRegularSchedule(input(4)));
  });
  it("recusa equipe repetida, grupos sem equipes e prévia excessiva", () => {
    expect(() =>
      generateRegularSchedule({
        groups: [group([ids[0], ids[0], ids[2]])],
        games: [],
      }),
    ).toThrow("repetida");
    expect(() =>
      generateRegularSchedule({ groups: [group([])], games: [] }),
    ).toThrow("equipes definidas");
    expect(() =>
      generateRegularSchedule({
        groups: [group(Array.from({ length: 200 }, (_, i) => String(i)))],
        games: [],
      }),
    ).toThrow("10000");
  });
});

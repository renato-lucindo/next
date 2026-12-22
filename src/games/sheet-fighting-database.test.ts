import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";
import { aggregate } from "../domain/scoresheet";
import { gameDetailMatches } from "../publication/game-detail-contract";
import { authorAction } from "./sheet-event-author";
import {
  emptyPersistedSheet,
  toEngineSheet,
  validatePersistedSheet,
  type PersistedSheet,
} from "./sheet-contract";

const id = (n: number) =>
  `f4000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fixture(ownCoach: boolean): PersistedSheet {
  const d = emptyPersistedSheet(2);
  d.participants = (["home", "away"] as const).flatMap((side, s) =>
    Array.from({ length: 6 }, (_, i) => ({
      rosterEntryId: id(s * 10 + i + 1),
      side,
      jersey: String(i),
      played: i < 5,
      starter: false,
    })),
  );
  d.staff.home = {
    captainRosterEntryId: id(1),
    coachStaffEntryId: ownCoach ? id(51) : null,
    assistantStaffEntryId: ownCoach ? id(52) : null,
  };
  d.staff.away = {
    captainRosterEntryId: id(11),
    coachStaffEntryId: id(61),
    assistantStaffEntryId: null,
  };
  return d;
}

it("PostgreSQL agrees with the engine on fights, bench penalties and successions", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    for (const name of (await readdir("supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${name}`, "utf8"));
    let seed = 20261222;
    const random = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * max);
    };
    const pick = <T>(values: readonly T[]) => values[random(values.length)];
    const facts = async (d: PersistedSheet) => {
      try {
        const { rows } = await db.query<{ f: SqlFacts }>(
          "select private.compute_sheet_facts($1::jsonb) f",
          [JSON.stringify(d)],
        );
        return rows[0].f;
      } catch {
        return null;
      }
    };
    let accepted = 0,
      refused = 0,
      fights = 0,
      late = 0,
      excludedCoach = 0;
    for (let game = 0; game < 60; game++) {
      let d = fixture(game % 3 !== 0);
      for (let step = 0; step < 28; step++) {
        // Many games start with an athlete reaching the fifth foul: the captain
        // when acting as coach.
        const opening = (game % 2 === 0 || game % 3 === 0) && step < 5;
        const side = opening ? "home" : pick(["home", "home", "away"] as const);
        const target = opening
          ? game % 3 === 0
            ? "0"
            : "1"
          : pick(["0", "1", "1", "2", "3", "5", "C", "AT"]);
        const code = opening
          ? "P"
          : target === "C"
            ? pick(["B1", "B1", "BC", "C1", "D2", "F", "F2", "FC", "F1"])
            : target === "AT"
              ? pick(["D2", "DC", "F", "F2", "FC"])
              : pick("P P P P P1 P2 T1 U2 D D2 DC F F2 FC F3 2 1".split(" "));
        let next: PersistedSheet;
        try {
          next = {
            ...d,
            events: [
              ...d.events,
              {
                ...authorAction(
                  d,
                  {
                    side,
                    period: 1 + Math.floor(step / 6),
                    target,
                    code,
                    ...(/^[DF]/u.test(code) && random(5) === 0
                      ? { penaltyCancelled: true as const }
                      : {}),
                  },
                  null,
                  random(3) ? undefined : id((side === "home" ? 1 : 11) + 3),
                ),
                id: id(1000 + game * 100 + step),
              },
            ],
          };
        } catch {
          continue;
        }
        let valid = true;
        try {
          validatePersistedSheet(next);
        } catch {
          valid = false;
        }
        const sql = await facts(next);
        const context = JSON.stringify(next.events);
        expect(sql !== null, context).toBe(valid);
        if (!valid || !sql) {
          refused++;
          continue;
        }
        accepted++;
        d = next;
        const ts = aggregate(toEngineSheet(d));
        if (code.startsWith("F")) fights++;
        late += ts.teams[side].benchPenalties!.some(
          (p) => p.cause === "excluded",
        )
          ? 1
          : 0;
        const acting = ts.teams.home.activeCoachId;
        if (
          ts.players.some(
            (p) => p.actorId === acting && p.status === "excluded",
          )
        )
          excludedCoach++;
        for (const s of ["home", "away"] as const)
          for (const key of [
            "points",
            "freeMade",
            "freeTaken",
            "freeConceded",
            "foulsByPeriod",
            "coachB",
            "coachC",
            "coachStatus",
          ] as const)
            expect(sql.teams[s][key], `${s}.${key} ${context}`).toEqual(
              ts.teams[s][key],
            );
        expect(
          sql.players.map((p) => [p.jersey, p.fouls, p.status]),
          context,
        ).toEqual(ts.players.map((p) => [p.jersey, p.fouls, p.status]));
      }
      // The public detail must stay consistent with the published facts.
      const whole = (await facts(d))!;
      const { rows } = await db.query<{ p: Parameters<typeof matches>[0] }>(
        "select private.public_game_period_detail($1::jsonb,$2::jsonb) p",
        [
          JSON.stringify({ source: { kind: "sheet" }, facts: whole }),
          JSON.stringify(d),
        ],
      );
      expect(matches(rows[0].p), JSON.stringify(d.events)).toBe(true);
    }
    // The sample is only meaningful if it reaches the new rules.
    expect(accepted).toBeGreaterThan(200);
    expect(refused).toBeGreaterThan(50);
    expect(fights).toBeGreaterThan(40);
    expect(late).toBeGreaterThan(0);
    expect(excludedCoach).toBeGreaterThan(10);
  } finally {
    await db.close();
  }
}, 120_000);

const matches = gameDetailMatches;
type SqlFacts = {
  teams: Record<"home" | "away", Record<string, unknown>>;
  players: { jersey: string; fouls: number; status: string }[];
};

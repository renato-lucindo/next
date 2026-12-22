import { describe, expect, it } from "vitest";
import { aggregate } from "../domain/scoresheet";
import {
  emptyPersistedSheet,
  toEngineSheet,
  validatePersistedSheet,
} from "./sheet-contract";

const id = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const document = () => {
  const d = emptyPersistedSheet(2);
  d.participants = ["home", "away"].flatMap((side, j) =>
    [0, 1].map((i) => ({
      rosterEntryId: id(10 + j * 2 + i),
      side: side as "home" | "away",
      jersey: String(i),
      played: true,
      starter: false,
    })),
  );
  d.staff.home.captainRosterEntryId = id(10);
  d.staff.away.captainRosterEntryId = id(12);
  d.staff.home.coachStaffEntryId = id(1);
  d.staff.home.assistantStaffEntryId = id(2);
  return d;
};
const action = (n: number, target: string, code: string, actorId?: string) => ({
  id: id(100 + n),
  side: "home" as const,
  period: 1,
  target,
  code,
  ...(actorId ? { actorId } : {}),
});

describe("identified game staff and atomic bench disqualification", () => {
  it("attributes B/C to the acting coach and keeps B2 out of the GD count", () => {
    const d = document();
    d.events = [action(1, "C", "B1", id(1)), action(2, "AT", "D2", id(2))];
    expect(validatePersistedSheet(d)).toEqual(d);
    const totals = aggregate(toEngineSheet(d)).teams.home;
    expect(totals.freeConceded).toBe(3);
    expect(totals.coachB).toBe(1);
    expect(totals.staffPeople?.[id(1)]?.marks.map((f) => f.code)).toEqual([
      "B1",
      "B2",
    ]);
    expect(totals.staffPeople?.[id(2)]?.status).toBe("D");
    expect(totals.activeCoachId).toBe(id(1));
  });

  it("passes the role to an eligible assistant without transferring earlier fouls", () => {
    const d = document();
    d.events = [
      action(1, "C", "C1", id(1)),
      action(2, "C", "C1", id(1)),
      action(3, "C", "B1", id(2)),
    ];
    expect(validatePersistedSheet(d)).toEqual(d);
    const totals = aggregate(toEngineSheet(d)).teams.home;
    expect(totals.staffPeople?.[id(1)]?.status).toBe("GD");
    expect(totals.staffPeople?.[id(2)]?.b).toBe(1);
    expect(totals.staffPeople?.[id(2)]?.c).toBe(0);
    expect(totals.activeCoachId).toBe(id(2));
    d.events[2].actorId = id(1);
    expect(() => validatePersistedSheet(d)).toThrow(
      /responsável|técnico|autoria/i,
    );
  });

  it("rejects assistant penalties after succession and requires the acting coach", () => {
    const d = document();
    d.events = [action(1, "C", "D2", id(1)), action(2, "AT", "D2", id(2))];
    expect(() => validatePersistedSheet(d)).toThrow();
    d.events[1] = action(2, "C", "C1", id(2));
    expect(validatePersistedSheet(d)).toEqual(d);
  });

  it("keeps unversioned saved documents readable and forbids anonymous new staff events", () => {
    const d = document();
    d.events = [action(1, "C", "C1")];
    expect(() => validatePersistedSheet(d)).toThrow();
    const old = { ...d, formatVersion: undefined };
    expect(validatePersistedSheet(old)).toEqual(old);
    expect(() =>
      validatePersistedSheet({
        ...old,
        events: [{ ...action(1, "C", "C1"), actorId: id(1) }],
      }),
    ).toThrow(/autoria/i);
    expect(() =>
      validatePersistedSheet({
        ...d,
        events: [{ ...action(1, "0", "2"), actorId: id(1) }],
      }),
    ).toThrow(/autoria/i);
  });

  it("requires an explicit successor when the captain acting as coach is disqualified", () => {
    const d = document();
    d.staff.home.coachStaffEntryId = null;
    d.staff.home.assistantStaffEntryId = null;
    d.events = [action(1, "0", "D2")];
    expect(() => validatePersistedSheet(d)).toThrow(/outro atleta elegível/i);
    d.events[0].successorId = id(11);
    d.events.push(action(2, "C", "B1", id(11)));
    expect(validatePersistedSheet(d)).toEqual(d);
    const totals = aggregate(toEngineSheet(d));
    expect(totals.teams.home.activeCoachId).toBe(id(11));
    expect(totals.teams.home.staffPeople?.[id(11)]?.b).toBe(1);
  });

  it("keeps the captain acting as coach after the fifth foul as a player", () => {
    const d = document();
    d.staff.home.coachStaffEntryId = null;
    d.staff.home.assistantStaffEntryId = null;
    d.events = [
      ...[1, 2, 3, 4, 5].map((n) => action(n, "0", "P")),
      action(6, "C", "B1", id(10)),
    ];
    expect(validatePersistedSheet(d)).toEqual(d);
    const totals = aggregate(toEngineSheet(d));
    expect(totals.teams.home).toMatchObject({
      activeCoachId: id(10),
      coachStatus: "eligible",
      coachB: 1,
    });
    expect(totals.players[0]).toMatchObject({ status: "excluded", fouls: 5 });
    expect(() =>
      validatePersistedSheet({
        ...d,
        events: [...d.events, action(7, "0", "2")],
      }),
    ).toThrow(/exclusão/i);
    // Two C fouls still disqualify the acting coach and require a successor.
    d.events.push(action(7, "C", "C1", id(10)), action(8, "C", "C1", id(10)));
    expect(() => validatePersistedSheet(d)).toThrow(/outro atleta elegível/i);
    d.events[7].successorId = id(11);
    expect(validatePersistedSheet(d)).toEqual(d);
    expect(aggregate(toEngineSheet(d)).players[0].status).toBe("GD");
  });

  it("passes the role to a captain already out with five fouls, but not to a disqualified one", () => {
    const d = document();
    d.staff.home.assistantStaffEntryId = null;
    d.events = [
      ...[1, 2, 3, 4, 5].map((n) => action(n, "0", "P")),
      action(6, "C", "D2", id(1)),
    ];
    expect(validatePersistedSheet(d)).toEqual(d);
    expect(aggregate(toEngineSheet(d)).teams.home.activeCoachId).toBe(id(10));
    d.events[4] = action(5, "0", "D2");
    expect(() => validatePersistedSheet(d)).toThrow(/outro atleta elegível/i);
  });

  it("does not accept a duplicate role, orphan assistant or unsolicited successor", () => {
    const d = document();
    d.staff.home.assistantStaffEntryId = id(1);
    expect(() => validatePersistedSheet(d)).toThrow();
    d.staff.home.coachStaffEntryId = null;
    expect(() => validatePersistedSheet(d)).toThrow();
    d.staff.home.coachStaffEntryId = id(1);
    d.staff.home.assistantStaffEntryId = id(2);
    d.events = [{ ...action(1, "C", "B1", id(1)), successorId: id(11) }];
    expect(() => validatePersistedSheet(d)).toThrow(/sucessão/i);
    d.events = [{ ...action(1, "C", "D2", id(1)), successorId: id(11) }];
    expect(() => validatePersistedSheet(d)).toThrow(/sucessão/i);
  });

  it("uses the captain when the assistant is disqualified and refuses reassignment of historical fouls", () => {
    const d = document();
    d.events = [
      action(1, "AT", "D2", id(2)),
      action(2, "C", "D2", id(1)),
      action(3, "C", "C1", id(10)),
    ];
    expect(validatePersistedSheet(d)).toEqual(d);
    d.events[2].actorId = id(1);
    expect(() => validatePersistedSheet(d)).toThrow(/autoria/i);
  });
});

describe("fighting (FIBA art. 39)", () => {
  const home = (d: ReturnType<typeof document>) =>
    aggregate(toEngineSheet(validatePersistedSheet(d))).teams.home;

  it("disqualifies the coach on the third technical and hands over to the assistant", () => {
    const d = document();
    d.events = [
      action(1, "C", "B1", id(1)),
      action(2, "C", "B1", id(1)),
      action(3, "0", "F"),
      action(4, "1", "F2"),
    ];
    const team = home(d);
    expect(team.staffPeople?.[id(1)]?.status).toBe("GD");
    expect(team.activeCoachId).toBe(id(2));
    expect(team.benchPenalties).toMatchObject([
      { code: "B2", cause: "fight", actorId: id(1) },
    ]);
    // B1 + B1 + a single B2 + the F2 of who took part.
    expect(team.freeConceded).toBe(6);
    expect(team.foulsByPeriod[0]).toBe(0);
  });

  it("keeps the coach in the game after a single incident, however many leave", () => {
    const d = document();
    d.events = [action(1, "0", "F"), action(2, "1", "F")];
    const team = home(d);
    expect(team.activeCoachId).toBe(id(1));
    expect(team.staffPeople?.[id(1)]?.bench).toBe(1);
    expect(team.freeConceded).toBe(2);
  });

  it("removes the B2 with the last fight and honours a manual compensation", () => {
    const d = document();
    d.events = [{ ...action(1, "0", "F"), penaltyCancelled: true }];
    expect(home(d).benchPenalties).toMatchObject([{ code: "BC" }]);
    expect(home(d).freeConceded).toBe(0);
    d.events = [];
    expect(home(d).benchPenalties).toEqual([]);
    d.events = [{ ...action(1, "0", "P"), penaltyCancelled: true }];
    expect(() => validatePersistedSheet(d)).toThrow(/compensada/i);
  });

  it("does not require participation and refuses the codes in the older format", () => {
    const d = document();
    d.participants[1].played = false;
    d.events = [action(1, d.participants[1].jersey, "F2")];
    const totals = aggregate(toEngineSheet(validatePersistedSheet(d)));
    expect(totals.players[1]).toMatchObject({ fouls: 0, status: "D" });
    expect(() =>
      validatePersistedSheet({ ...d, formatVersion: undefined }),
    ).toThrow(/formato atual/i);
  });

  it("still refuses any other foul after the fifth", () => {
    const d = document();
    const five = Array.from({ length: 5 }, (_, i) => action(i + 1, "1", "P"));
    d.events = [...five, action(6, "1", "D")];
    expect(home(d).benchPenalties).toMatchObject([{ cause: "excluded" }]);
    d.events = [...five, action(6, "1", "P")];
    expect(() => validatePersistedSheet(d)).toThrow(/posterior à exclusão/i);
    d.events = [...five, action(6, "1", "F"), action(7, "1", "F")];
    expect(() => validatePersistedSheet(d)).toThrow(/posterior à exclusão/i);
  });
});

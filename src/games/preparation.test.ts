import { expect, it } from "vitest";
import {
  applySuggestion,
  matchingSources,
  suggestPreparation,
} from "./preparation";
import type { PreparationContext } from "./preparation-contract";
const id = (n: number) =>
  `fd000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const context = (count = 11): PreparationContext => ({
  gameId: id(1),
  gameVersion: 1,
  sides: Object.fromEntries(
    (["home", "away"] as const).map((s, side) => [
      s,
      {
        registrationId: id(2 + side),
        previous: null,
        lastJerseys: {},
        staff: [],
        roster: Array.from({ length: count }, (_, i) => ({
          id: id(100 + side * 100 + i),
          registrationId: id(2 + side),
          personId: id(500 + side * 100 + i),
          jersey: String(i),
          person: {
            id: id(500 + side * 100 + i),
            name: `Atleta ${i}`,
            nickname: null,
          },
        })),
      },
    ]),
  ) as unknown as PreparationContext["sides"],
});
it("preserves captain-coach and no-assistant choices from the source instead of guessing a new staff member", () => {
  const c = context(5),
    h = c.sides.home;
  h.staff = [
    {
      id: id(900),
      personId: id(901),
      role: "head",
      person: { id: id(901), name: "Técnico disponível", nickname: null },
    },
    {
      id: id(902),
      personId: id(903),
      role: "assistant",
      person: { id: id(903), name: "Assistente disponível", nickname: null },
    },
  ];
  expect(suggestPreparation(c).staff.home.coachStaffEntryId).toBe(id(900));
  h.previous = {
    gameId: id(90),
    version: 1,
    date: null,
    time: null,
    savedAt: "2026-10-20T20:00:00Z",
    players: h.roster.map((r) => ({
      personId: r.personId,
      jersey: r.jersey!,
      starter: true,
    })),
    captainPersonId: h.roster[0].personId,
    coachPersonId: null,
    assistantPersonId: null,
  };
  expect(suggestPreparation(c).staff.home.coachStaffEntryId).toBeNull();
  h.previous.coachPersonId = id(901);
  expect(suggestPreparation(c).staff.home.assistantStaffEntryId).toBeNull();
  h.previous.coachPersonId = id(903);
  expect(suggestPreparation(c).staff.home.coachStaffEntryId).toBe(id(902));
});
it("first game automatically relates eleven, leaves the twelfth empty and does not invent roles", () => {
  const r = suggestPreparation(context());
  expect(r.participants.filter((p) => p.side === "home")).toHaveLength(11);
  expect(r.participants).toHaveLength(22);
  expect(r.participants.every((p) => !p.played && !p.starter)).toBe(true);
  expect(r.staff.home.captainRosterEntryId).toBeNull();
});
it("selects at most twelve across the complete roster by numeric shirt, preserving 0 and 00", () => {
  const c = context(23);
  c.sides.home.roster[1].jersey = "00";
  c.sides.home.roster.reverse();
  const r = suggestPreparation(c).participants.filter((p) => p.side === "home");
  expect(r).toHaveLength(12);
  expect(r.slice(0, 3).map((p) => p.jersey)).toEqual(["0", "2", "3"]);
  expect(r.at(-1)?.jersey).toBe("12");
});
it("reuses eligible identities, most recent jerseys and roles, not bench participation", () => {
  const c = context(13),
    h = c.sides.home;
  h.previous = {
    gameId: id(90),
    version: 2,
    date: "2026-10-20",
    time: null,
    savedAt: "2026-10-20T20:00:00Z",
    players: h.roster.slice(2, 13).map((r, i) => ({
      personId: r.personId,
      jersey: r.jersey!,
      starter: i < 5,
    })),
    captainPersonId: h.roster[3].personId,
    coachPersonId: null,
    assistantPersonId: null,
  };
  h.lastJerseys[h.roster[2].id] = "77";
  const r = suggestPreparation(c, "last"),
    own = r.participants.filter((p) => p.side === "home");
  expect(own).toHaveLength(12);
  expect(own.find((p) => p.rosterEntryId === h.roster[2].id)?.jersey).toBe(
    "77",
  );
  expect(own.filter((p) => p.starter && p.played)).toHaveLength(5);
  expect(own.filter((p) => !p.starter).every((p) => !p.played)).toBe(true);
  expect(r.staff.home.captainRosterEntryId).toBe(h.roster[3].id);
  h.roster = h.roster.filter((r) => r.personId !== h.previous!.captainPersonId);
  expect(suggestPreparation(c).staff.home.captainRosterEntryId).toBeNull();
});
it("never invents a missing jersey and retains a conflict for explicit correction", () => {
  const c = context(5);
  c.sides.home.roster[0].jersey = null;
  c.sides.home.lastJerseys[c.sides.home.roster[1].id] = "2";
  const h = suggestPreparation(c).participants.filter((p) => p.side === "home");
  expect(h.some((p) => p.jersey === "")).toBe(true);
  expect(h.filter((p) => p.jersey === "2")).toHaveLength(2);
});

const saved = (
  h: PreparationContext["sides"]["home"],
  n: number,
  jersey: (i: number) => string,
  starters: number[],
  captain: number,
) => ({
  gameId: id(90 + n),
  version: 1,
  date: `2026-10-${20 - n}`,
  time: null,
  savedAt: "2026-10-20T20:00:00Z",
  players: h.roster.slice(0, 12).map((r, i) => ({
    personId: r.personId,
    jersey: jersey(i),
    starter: starters.includes(i),
  })),
  captainPersonId: h.roster[captain].personId,
  coachPersonId: null,
  assistantPersonId: null,
});
it("an atypical last game does not change the most used jerseys, starters and captain", () => {
  const c = context(14),
    h = c.sides.home;
  const usual = [0, 1, 2, 3, 4];
  h.recent = [
    saved(h, 0, (i) => String(i + 50), [5, 6, 7, 8, 9], 9),
    saved(h, 1, (i) => String(i + 10), usual, 2),
    saved(h, 2, (i) => String(i + 10), usual, 2),
  ];
  h.previous = h.recent[0];
  h.lastJerseys = Object.fromEntries(
    h.roster.slice(0, 12).map((r, i) => [r.id, String(i + 50)]),
  );
  const own = (d: ReturnType<typeof suggestPreparation>) =>
    d.participants.filter((p) => p.side === "home");
  const frequent = suggestPreparation(c);
  expect(own(frequent).map((p) => p.jersey)).toEqual(
    Array.from({ length: 12 }, (_, i) => String(i + 10)),
  );
  expect(
    own(frequent)
      .filter((p) => p.starter)
      .map((p) => p.rosterEntryId),
  ).toEqual(usual.map((i) => h.roster[i].id));
  expect(frequent.staff.home.captainRosterEntryId).toBe(h.roster[2].id);
  expect(matchingSources(frequent, h, "home")).toEqual(["frequent"]);

  const last = applySuggestion(frequent, h, "home", "last");
  expect(own(last)[0].jersey).toBe("50");
  expect(last.staff.home.captainRosterEntryId).toBe(h.roster[9].id);
  expect(last.participants.filter((p) => p.side === "away")).toEqual(
    frequent.participants.filter((p) => p.side === "away"),
  );
  expect(matchingSources(last, h, "home")).toEqual(["last"]);
  last.participants.find((p) => p.side === "home")!.jersey = "99";
  expect(matchingSources(last, h, "home")).toEqual([]);
});
it("ranks players by games played with the team, skips who left and breaks ties by the closest game", () => {
  const c = context(16),
    h = c.sides.home;
  const game = (n: number, players: number[], jersey: string) => ({
    ...saved(h, n, () => "0", [], 0),
    players: players.map((i) => ({
      personId: h.roster[i].personId,
      jersey: i === 15 ? jersey : String(i),
      starter: false,
    })),
  });
  h.recent = [
    game(0, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15], "71"),
    game(1, [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15], "72"),
    game(2, [1, 14], "1"),
  ];
  h.previous = h.recent[0];
  const gone = h.roster[14].personId;
  h.roster = h.roster.filter((r) => r.personId !== gone);
  const own = suggestPreparation(c).participants.filter(
    (p) => p.side === "home",
  );
  expect(own.map((p) => p.jersey)).toEqual([
    ...["1", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
    "71",
  ]);
});

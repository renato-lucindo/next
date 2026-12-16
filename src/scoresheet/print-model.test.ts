import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  sheetPrintSchema,
  type SheetPrint,
} from "../games/sheet-print-contract";
import { buildPrintModel } from "./print-model";
import { renderScoresheetPdf } from "./print-pdf";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Ev = [side: "home" | "away", period: number, target: string, code: string];

function input(events: Ev[], periods = 4, extra: Partial<SheetPrint> = {}) {
  const rows = [
    ["home", "4", true, true, "Ana Clara", "135498"],
    ["home", "7", true, false, "Bia Souza", ""],
    ["home", "9", false, false, "Carla Reis", "139001"],
    ["away", "5", true, true, "Duda Lima", "139002"],
    ["away", "10", true, false, "Eva Rocha", "139003"],
  ] as const;
  const rid = (i: number) => id(100 + i),
    pid = (i: number) => id(200 + i);
  return sheetPrintSchema.parse({
    gameId: id(1),
    organizer: { name: "Federação Exemplo de Basquete", abbreviation: "FEB" },
    championship: "Copa Teste",
    seasonYear: 2026,
    dispute: { gender: "feminino", category: "Sub-17", division: "A" },
    game: {
      date: "2026-10-22",
      time: null,
      venue: "Ginásio Municipal",
      number: "SF 2",
      startedAt: "2026-10-22T19:55",
      endedAt: "2026-10-22T21:30",
    },
    home: { name: "Mandante" },
    away: { name: "Visitante" },
    sheet: {
      gameId: id(1),
      gameVersion: 1,
      version: 1,
      savedAt: "2026-11-09T18:09:08.748191+00:00",
      confirmed: true,
      document: {
        rulesVersion: "FIBA_2024",
        periods,
        participants: rows.map(([side, jersey, played, starter], i) => ({
          rosterEntryId: rid(i),
          side,
          jersey,
          played,
          starter,
        })),
        staff: {
          home: {
            captainRosterEntryId: rid(0),
            coachStaffEntryId: null,
            assistantStaffEntryId: null,
          },
          away: {
            captainRosterEntryId: rid(3),
            coachStaffEntryId: id(50),
            assistantStaffEntryId: null,
          },
        },
        events: events.map(([side, period, target, code], i) => ({
          id: id(1000 + i),
          side,
          period,
          target,
          code,
        })),
      },
      participants: rows.map(([side, , , , name], i) => ({
        rosterEntryId: rid(i),
        registrationId: side === "home" ? id(2) : id(3),
        side,
        person: { id: pid(i), name, nickname: null },
      })),
      staff: {
        home: {
          coach: null,
          captain: { id: pid(0), name: "Ana Clara", nickname: null },
          assistant: null,
        },
        away: {
          coach: { id: id(51), name: "Técnica Visitante", nickname: null },
          captain: { id: pid(3), name: "Duda Lima", nickname: null },
          assistant: null,
        },
      },
    },
    federationRegistrations: Object.fromEntries(
      rows.flatMap(([, , , , , reg], i) => (reg ? [[pid(i), reg]] : [])),
    ),
    officials: { referee: "Árbitro Principal", scorer: "Apontadora" },
    ...extra,
  });
}

describe("printable scoresheet model", () => {
  it("builds running score, period ends and partials in entry order", () => {
    const m = buildPrintModel(
      input([
        ["home", 1, "4", "2"],
        ["home", 1, "7", "3"],
        ["away", 1, "5", "1"],
        ["home", 2, "4", "1"],
        ["away", 2, "10", "2"],
        ["away", 2, "10", "3"],
      ]),
    );
    expect(m.running.home).toEqual([
      {
        score: 2,
        jersey: "4",
        points: 2,
        ink: "red",
        periodEnd: false,
        gameEnd: false,
      },
      {
        score: 5,
        jersey: "7",
        points: 3,
        ink: "red",
        periodEnd: true,
        gameEnd: false,
      },
      {
        score: 6,
        jersey: "4",
        points: 1,
        ink: "blue",
        periodEnd: true,
        gameEnd: true,
      },
    ]);
    expect(m.running.away.map((r) => [r.score, r.periodEnd])).toEqual([
      [1, true],
      [3, false],
      [6, true],
    ]);
    expect(m.partials.slice(0, 2)).toEqual([
      { label: "1", home: 5, away: 1 },
      { label: "2", home: 1, away: 5 },
    ]);
    expect(m.partials[4]).toEqual({ label: "P.E.", home: null, away: null });
    expect(m.teams.home.total).toBe(6);
    expect(m.winner).toBe("");
  });

  it("fills header, registrations, captain, starters and officials", () => {
    const m = buildPrintModel(input([["home", 1, "4", "2"]]));
    expect(m.title).toBe("FEDERAÇÃO EXEMPLO DE BASQUETE");
    expect(m.header).toMatchObject({
      competition: "Copa Teste 2026",
      category: "Sub-17 A",
      gender: "Feminino",
      date: "22/10/2026",
      time: "19:55",
      number: "SF 2",
      endTime: "21:30",
    });
    expect(m.officials.referee).toBe("Árbitro Principal");
    expect(m.officials.umpire1).toBe("");
    const [ana, bia, carla] = m.teams.home.players;
    expect(ana).toMatchObject({
      registration: "135498",
      name: "ANA CLARA",
      captain: true,
      starter: true,
    });
    expect(bia.registration).toBe("");
    expect(carla.played).toBe(false);
    expect(m.teams.home.coach.name).toBe("ANA CLARA (CAP)");
    expect(m.teams.away.coach.name).toBe("TÉCNICA VISITANTE");
    expect(m.winner).toBe("Mandante");
  });

  it("records fouls, game disqualification, team fouls and timeouts", () => {
    const m = buildPrintModel(
      input(
        [
          ["home", 1, "4", "T1"],
          ["home", 3, "4", "U2"],
          ["home", 2, "7", "P"],
          ["home", 5, "7", "P1"],
          ["home", 2, "TO", "4"],
          ["home", 4, "TO", "9"],
          ["home", 5, "TO", "3"],
          ["away", 1, "C", "C1"],
        ],
        5,
      ),
    );
    const home = m.teams.home;
    expect(home.players[0].fouls).toEqual([
      { code: "T1", ink: "red" },
      { code: "U2", ink: "red" },
      { code: "GD", ink: "red" },
    ]);
    expect(home.teamFouls).toEqual([1, 1, 1, 1]);
    // Overtime uses the dark pen; the only 2nd-half time-out came in the
    // last two minutes, so the first box of the 2nd half is ruled out.
    expect(home.timeouts).toEqual({
      first: [{ minute: "4", ink: "blue" }],
      second: [{ minute: "9", ink: "blue" }],
      extra: [{ minute: "3", ink: "blue" }],
      lateSecondHalf: true,
    });
    expect(home.players[0].halfFouls).toBe(1);
    expect(home.players[1]).toMatchObject({
      halfFouls: 1,
      fouls: [
        { code: "P", ink: "blue" },
        { code: "P1", ink: "blue" },
      ],
    });
    expect(m.teams.away.coach.fouls).toEqual([{ code: "C1", ink: "red" }]);
    expect(m.teams.away.teamFouls).toEqual([0, 0, 0, 0]);
  });

  it("adds GD to coaches by combination and never after a D", () => {
    const m = buildPrintModel(
      input([
        ["away", 1, "C", "C1"],
        ["away", 2, "C", "C1"],
        ["home", 3, "4", "D2"],
      ]),
    );
    expect(m.teams.away.coach.fouls.map((f) => f.code)).toEqual([
      "C1",
      "C1",
      "GD",
    ]);
    expect(m.teams.home.players[0].fouls.map((f) => f.code)).toEqual(["D2"]);
  });

  it("renders a one-page A4 PDF and continues scores above 160", async () => {
    const short = await renderScoresheetPdf(
      buildPrintModel(input([["home", 1, "4", "2"]])),
    );
    const doc = await PDFDocument.load(short);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize().width).toBeCloseTo(595.28, 1);
    const many: Ev[] = Array.from({ length: 81 }, () => ["home", 1, "4", "2"]);
    const long = await PDFDocument.load(
      await renderScoresheetPdf(buildPrintModel(input(many))),
    );
    expect(long.getPageCount()).toBe(2);
  });
});

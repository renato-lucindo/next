import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";
import {
  sheetPrintSchema,
  type SheetPrint,
} from "../games/sheet-print-contract";
import { buildPrintModel, classifyFoul } from "./print-model";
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
        scoreless: [],
      },
      {
        score: 5,
        jersey: "7",
        points: 3,
        ink: "red",
        periodEnd: true,
        gameEnd: false,
        scoreless: [],
      },
      {
        score: 6,
        jersey: "4",
        points: 1,
        ink: "blue",
        periodEnd: true,
        gameEnd: true,
        // Quarters 3 and 4 without points: stacked closing lines.
        scoreless: ["red", "blue"],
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
    expect(m.officials.commissioner).toBe("");
    expect(
      buildPrintModel(
        input([["home", 1, "4", "2"]], 4, {
          officials: {
            referee: "Árbitro Principal",
            commissioner: "Rep. Silva",
          },
        }),
      ).officials.commissioner,
    ).toBe("Rep. Silva");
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

  it("writes GD after the fifth foul and fills fights with F", () => {
    const m = buildPrintModel(
      input([
        ["home", 1, "4", "T1"],
        ["home", 1, "4", "P"],
        ["home", 2, "4", "P"],
        ["home", 2, "4", "P2"],
        ["home", 4, "4", "T1"],
        ["home", 3, "7", "P"],
        ["home", 3, "7", "F"],
        ["away", 4, "5", "F2"],
        ["away", 4, "C", "B1"],
        ["away", 4, "C", "F"],
      ]),
    );
    const codes = (marks: { code: string }[]) => marks.map((x) => x.code);
    const [ana, bia] = m.teams.home.players;
    expect(codes(ana.fouls)).toEqual(["T1", "P", "P", "P2", "T1", "GD"]);
    expect(ana.halfFouls).toBe(4);
    // Left the bench (Art. 39): D, then F in every remaining space.
    expect(codes(bia.fouls)).toEqual(["P", "D", "F", "F", "F"]);
    expect(codes(m.teams.away.players[0].fouls)).toEqual([
      "D2",
      "F",
      "F",
      "F",
      "F",
    ]);
    expect(codes(m.teams.away.coach.fouls)).toEqual(["B1", "D2", "F"]);
    // Fighting disqualifications are not team fouls.
    expect(m.teams.home.teamFouls).toEqual([2, 2, 1, 1]);
    expect(m.teams.away.teamFouls).toEqual([0, 0, 0, 0]);
    expect(bia.foulCount).toBe(2);
  });

  it("writes DF after the last box for an excluded player in a fight", () => {
    const five: Ev[] = Array.from({ length: 5 }, () => ["home", 2, "4", "P"]);
    const m = buildPrintModel(input([...five, ["home", 3, "4", "F"]]));
    expect(m.teams.home.players[0].fouls.map((x) => x.code)).toEqual([
      "P",
      "P",
      "P",
      "P",
      "P",
      "DF",
    ]);
  });

  describe("linked bench penalties", () => {
    const identified = (events: Ev[], periods = 4) => {
      const data = input(events, periods);
      const doc = data.sheet.document;
      doc.formatVersion = 2;
      doc.staff.home.coachStaffEntryId = id(60);
      doc.staff.home.assistantStaffEntryId = id(61);
      data.sheet.staff.home.coach = {
        id: id(62),
        name: "Técnico Mandante",
        nickname: null,
      };
      data.sheet.staff.home.assistant = {
        id: id(63),
        name: "Assistente Mandante",
        nickname: null,
      };
      for (const e of doc.events)
        if (e.target === "C" || e.target === "AT")
          e.actorId =
            e.side === "away" ? id(50) : e.target === "C" ? id(60) : id(61);
      return buildPrintModel(data);
    };
    const codes = (marks: { code: string }[]) => marks.map((x) => x.code);
    const five: Ev[] = Array.from({ length: 5 }, () => ["home", 2, "4", "P"]);

    it("charges a single B2 for the whole fight, also for who never entered", () => {
      const m = identified([
        ...five,
        ["home", 4, "4", "F2"],
        ["home", 4, "7", "F"],
        ["home", 4, "9", "F"],
      ]);
      const [ana, bia, carla] = m.teams.home.players;
      expect(codes(ana.fouls)).toEqual(["P", "P", "P", "P", "P", "D2F"]);
      expect(codes(bia.fouls)).toEqual(["D", "F", "F", "F", "F"]);
      expect(carla).toMatchObject({ played: false, foulCount: 0 });
      expect(codes(carla.fouls)).toEqual(["D", "F", "F", "F", "F"]);
      expect(codes(m.teams.home.coach.fouls)).toEqual(["B2"]);
      expect(m.teams.home.teamFouls).toEqual([0, 5, 0, 0]);
    });

    it("cancels the B2 when both teams fight in the same quarter", () => {
      const m = identified([
        ["home", 4, "7", "F"],
        ["away", 4, "10", "F"],
      ]);
      expect(codes(m.teams.home.coach.fouls)).toEqual(["BC"]);
      expect(codes(m.teams.away.coach.fouls)).toEqual(["BC"]);
    });

    it("prints GD when the fight brings the third technical", () => {
      const m = identified([
        ["home", 1, "C", "B1"],
        ["home", 2, "C", "B1"],
        ["home", 3, "7", "F"],
      ]);
      expect(codes(m.teams.home.coach.fouls)).toEqual(["B1", "B1", "B2", "GD"]);
    });

    it("prints the B2 of the assistant's D and of an excluded player's D", () => {
      const m = identified([
        ...five,
        ["home", 3, "4", "D"],
        ["home", 4, "AT", "D2"],
      ]);
      expect(codes(m.teams.home.coach.fouls)).toEqual(["B2", "B2"]);
      expect(codes(m.teams.home.assistant.fouls)).toEqual(["D2"]);
      expect(codes(m.teams.home.players[0].fouls).at(-1)).toBe("D");
      expect(m.teams.home.teamFouls).toEqual([0, 5, 0, 0]);
    });

    it("replaces the B2 by a single D2 when the coach is disqualified too", () => {
      const m = identified([
        ["home", 3, "7", "F2"],
        ["home", 3, "C", "F"],
        ["home", 3, "AT", "F"],
      ]);
      expect(codes(m.teams.home.coach.fouls)).toEqual(["D2", "F", "F"]);
      expect(codes(m.teams.home.assistant.fouls)).toEqual(["D", "F", "F"]);
    });
  });

  it("closes scoreless periods, also before the first basket", () => {
    const m = buildPrintModel(
      input([
        ["home", 1, "4", "2"],
        ["home", 3, "4", "2"],
        ["away", 2, "5", "2"],
        ["away", 4, "5", "2"],
      ]),
    );
    expect(m.running.home.map((r) => r.scoreless)).toEqual([
      ["blue"],
      ["blue"],
    ]);
    expect(m.scorelessStart).toEqual({ home: [], away: ["red"] });
    expect(m.running.away.map((r) => r.scoreless)).toEqual([["red"], []]);
  });

  it("orders jerseys 0, 1 ... 99 and 00 last", () => {
    const data = input([]);
    const jerseys = ["00", "99", "0"];
    data.sheet.document.participants
      .filter((p) => p.side === "home")
      .forEach((p, i) => (p.jersey = jerseys[i]));
    expect(
      buildPrintModel(data).teams.home.players.map((p) => p.jersey),
    ).toEqual(["0", "99", "00"]);
  });

  it("collects scout points per period and foul counts", () => {
    const m = buildPrintModel(
      input(
        [
          ["home", 1, "4", "2"],
          ["home", 1, "4", "P"],
          ["home", 3, "4", "3"],
          ["home", 5, "4", "1"],
          ["home", 2, "7", "2"],
        ],
        5,
      ),
    );
    const [ana, bia] = m.teams.home.players;
    expect(ana).toMatchObject({ points: [2, 0, 3, 0, 1], foulCount: 1 });
    expect(bia).toMatchObject({ points: [0, 2, 0, 0, 0], foulCount: 0 });
    expect(m.partials[4]).toEqual({ label: "P.E.", home: 1, away: 0 });
  });

  it("applies FIBA 2026 fouls: DI and FL, circled and GD by T + FL", () => {
    const events: Ev[] = [
      ["home", 1, "4", "DI2"],
      ["home", 2, "4", "T1"],
      ["home", 3, "4", "FL2"],
      ["home", 1, "7", "DI1"],
      ["away", 4, "C", "B1"],
    ];
    const m = buildPrintModel(input(events), { rules: "FIBA_2026" });
    expect(m.rules).toBe("FIBA_2026");
    expect(m.teams.home.players[0].fouls).toEqual([
      { code: "DI2", ink: "red" },
      { code: "T1", ink: "blue", circled: true },
      { code: "FL2", ink: "red", circled: true },
      { code: "GD", ink: "red" },
    ]);
    expect(m.teams.home.players[1].fouls).toEqual([
      { code: "DI1", ink: "red" },
    ]);
    expect(m.teams.home.teamFouls).toEqual([2, 1, 1, 0]);
    expect(m.teams.away.coach.fouls).toEqual([
      { code: "B1", ink: "blue", circled: true },
    ]);
    // Under the 2024 rules the new codes are not fouls.
    expect(classifyFoul("FL2", "4", "FIBA_2024")).toBeNull();
    expect(classifyFoul("U2", "4", "FIBA_2026")).toBeNull();
  });

  it("prints a forfeit as 20-0 with the absent team, closed present fouls, double score closure and no scout page", async () => {
    const m = buildPrintModel(input([["home", 1, "4", "2"]]), {
      forfeit: "away",
    });
    expect(m.forfeit).toBe("away");
    expect(m.teams.away).toMatchObject({ absent: true, players: [], total: 0 });
    expect(m.teams.home.total).toBe(20);
    expect(m.running).toEqual({ home: [], away: [] });
    expect(m.partials.every((p) => p.home === null && p.away === null)).toBe(
      true,
    );
    expect(m.winner).toBe("Mandante");
    expect(m.notes).toContain("W.O.");
    const bytes = await renderScoresheetPdf(m);
    const doc = await PDFDocument.load(bytes);
    // W.O. generates only the scoresheet page (no scout page).
    expect(doc.getPageCount()).toBe(1);
    const { extractText } = await import("unpdf");
    const { text } = await extractText(new Uint8Array(bytes), {
      mergePages: true,
    });
    expect(text).toContain("AUSENTE");
    expect(text).not.toContain("Resumo Técnico");
    // Inspect drawn lines in the PDF content stream for exact closing geometry.
    const zlib = await import("node:zlib");
    const page = doc.getPage(0);
    const looked = doc.context.lookup(page.node.Contents());
    const refs =
      looked instanceof PDFArray
        ? Array.from({ length: looked.size() }, (_, i) => looked.get(i))
        : [page.node.Contents()];
    const stream = refs
      .map((ref) => doc.context.lookup(ref))
      .filter((s): s is PDFRawStream => s instanceof PDFRawStream)
      .map((s) => zlib.inflateSync(s.contents).toString("latin1"))
      .join("\n");
    // Collect blue line segments: color 0.1 0.25 0.8 RG followed by width w, x1 y1 m x2 y2 l S.
    const blueLines: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      w: number;
    }[] = [];
    const re =
      /0\.1 0\.25 0\.8 RG\s+([0-9.]+) w\s+\[\] 0 d\s+([0-9.]+) ([0-9.]+) m\s+(?:[0-9.]+ [0-9.]+ m\s+)?([0-9.]+) ([0-9.]+) l\s+S/gu;
    let match: RegExpExecArray | null;
    while ((match = re.exec(stream)) !== null) {
      blueLines.push({
        w: Number(match[1]),
        x1: Number(match[2]),
        y1: Number(match[3]),
        x2: Number(match[4]),
        y2: Number(match[5]),
      });
    }
    // Two horizontal closing strokes (1.4pt) at the start of both A and B columns (4 lines total).
    const startClosureLines = blueLines.filter(
      (l) =>
        Math.abs(l.w - 1.4) < 0.05 &&
        Math.abs(l.y1 - l.y2) < 0.1 &&
        l.x1 >= 311,
    );
    expect(startClosureLines).toHaveLength(4);
    // Home (present) team block starts at top=122 (gy=186); starter row 0 (y=198.4, mid=204.6 -> pdfY≈637.29)
    // and coach row (y=347.2, mid=353.4 -> pdfY≈488.49) must have foul closing lines (0.9pt).
    const H = 841.89;
    const hasHorizontalBlueAt = (yFromTop: number, minX: number) =>
      blueLines.some(
        (l) =>
          Math.abs(l.w - 0.9) < 0.05 &&
          Math.abs(l.y1 - l.y2) < 0.1 &&
          Math.abs(H - l.y1 - yFromTop) < 0.5 &&
          l.x1 >= minX,
      );
    // Present team (home): starter #4 foul boxes 1-5 closed, and coach foul boxes 1-3 closed.
    expect(hasHorizontalBlueAt(122 + 14 + 50 + 12.4 * 1.5, 240)).toBe(true);
    expect(hasHorizontalBlueAt(122 + 14 + 50 + 12.4 * 13.5, 260)).toBe(true);
    // Absent team (away): block starts at aEnd + 6 = 372 + 6 = 378; coach and assistant rows must NOT be closed.
    const awaySy = 378 + 14 + 50 + 12.4 * 13;
    expect(hasHorizontalBlueAt(awaySy + 12.4 / 2, 60)).toBe(false);
    expect(hasHorizontalBlueAt(awaySy + 12.4 * 1.5, 60)).toBe(false);
  });

  it("keeps a partial sheet open from the current period on", async () => {
    const events: Ev[] = [
      ["home", 1, "4", "2"],
      ["away", 2, "5", "3"],
      ["home", 3, "4", "2"],
      ["home", 3, "4", "1"],
    ];
    const m = buildPrintModel(input(events), { partial: true });
    expect(m.partial).toBe(true);
    expect(m.completedPeriods).toBe(2);
    // Periods 1 and 2 are closed; the 3rd is running: no closure, no end.
    expect(m.running.home.map((r) => [r.periodEnd, r.gameEnd])).toEqual([
      [true, false],
      [false, false],
      [false, false],
    ]);
    expect(m.scorelessStart).toEqual({ home: [], away: ["red"] });
    expect(m.running.away.map((r) => r.scoreless)).toEqual([[]]);
    expect(m.partials.map((p) => [p.home, p.away])).toEqual([
      [2, 0],
      [0, 3],
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(m.winner).toBe("");
    expect(m.header.endTime).toBe("");
    const closed = buildPrintModel(input(events));
    expect(closed.partial).toBe(false);
    expect(closed.completedPeriods).toBe(4);
    expect(closed.running.home.at(-1)?.gameEnd).toBe(true);
    expect(closed.winner).toBe("Mandante");
    const doc = await PDFDocument.load(await renderScoresheetPdf(m));
    expect(doc.getPageCount()).toBe(2);
  });

  it("renders the scoresheet and the scout on A4, continuing above 160", async () => {
    const short = await renderScoresheetPdf(
      buildPrintModel(input([["home", 1, "4", "2"]])),
    );
    const doc = await PDFDocument.load(short);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize().width).toBeCloseTo(595.28, 1);
    const many: Ev[] = Array.from({ length: 81 }, () => ["home", 1, "4", "2"]);
    const long = await PDFDocument.load(
      await renderScoresheetPdf(buildPrintModel(input(many))),
    );
    expect(long.getPageCount()).toBe(3);
  });

  it("prints the representative's name in the officials block", async () => {
    const { extractText } = await import("unpdf");
    const bytes = await renderScoresheetPdf(
      buildPrintModel(
        input([["home", 1, "4", "2"]], 4, {
          officials: {
            referee: "Árbitro Principal",
            commissioner: "Representante Silva",
          },
        }),
      ),
    );
    const { text } = await extractText(new Uint8Array(bytes), {
      mergePages: true,
    });
    expect(text).toMatch(/Representante:\s*Representante Silva/u);
  });

  it("starts fields of the same kind at the same position", async () => {
    const { getDocumentProxy } = await import("unpdf");
    const model = buildPrintModel(
      input([["home", 1, "4", "2"]], 4, {
        officials: {
          referee: "Nome Um",
          umpire1: "Nome Dois",
          umpire2: "Nome Tres",
          scorer: "Nome Quatro",
          timer: "Nome Cinco",
          shotClock: "Nome Seis",
          commissioner: "Nome Sete",
        },
      }),
    );
    const bytes = await renderScoresheetPdf({
      ...model,
      notes: "Nota de teste",
    });
    const page = await (
      await getDocumentProxy(new Uint8Array(bytes))
    ).getPage(1);
    const { items } = await page.getTextContent();
    const x = (value: string) => {
      const item = items.find((i) => "str" in i && i.str === value);
      if (!item || !("str" in item)) throw new Error(`${value} not printed`);
      return Number(item.transform[4]).toFixed(2);
    };
    const starts = (...values: string[]) => new Set(values.map(x)).size;
    expect(starts("Nome Um", "Nome Dois", "Nome Tres")).toBe(1);
    expect(
      starts(
        "Nome Quatro",
        "Nome Cinco",
        "Nome Seis",
        "Nome Sete",
        "Nota de teste",
      ),
    ).toBe(1);
  });

  it("continues long notes at the start of the second line", async () => {
    const { getDocumentProxy } = await import("unpdf");
    const model = buildPrintModel(input([["home", 1, "4", "2"]]));
    const bytes = await renderScoresheetPdf({
      ...model,
      notes: "observado ".repeat(30),
    });
    const page = await (
      await getDocumentProxy(new Uint8Array(bytes))
    ).getPage(1);
    const { items } = await page.getTextContent();
    const at = (prefix: string) =>
      items.flatMap((i) =>
        "str" in i && i.str.startsWith(prefix) ? [Number(i.transform[4])] : [],
      );
    const [label] = at("Observações:");
    const [first, second] = at("observado");
    expect(first).toBeGreaterThan(label + 40);
    expect(second - label).toBeCloseTo(1, 1);
  });

  it("embeds an organizer logo and ignores unusable bytes", async () => {
    const png = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      ),
      (ch) => ch.charCodeAt(0),
    );
    const model = buildPrintModel(input([["home", 1, "4", "2"]]));
    const plain = await renderScoresheetPdf(model);
    const branded = await renderScoresheetPdf(model, { logo: png });
    expect(branded.length).toBeGreaterThan(plain.length);
    const broken = await renderScoresheetPdf(model, {
      logo: new Uint8Array([0x89, 0x50, 1, 2]),
    });
    expect((await PDFDocument.load(broken)).getPageCount()).toBe(2);
  });
});

import {
  aggregate,
  fightIncidents,
  fightKey,
  fightMark,
  isFight,
  parseFoul,
  type BenchPenalty,
  type Side,
} from "../domain/scoresheet";
import { toEngineSheet } from "../games/sheet-contract";
import type { SheetPrint } from "../games/sheet-print-contract";

export type Ink = "red" | "blue";
export type PrintRules = "FIBA_2024" | "FIBA_2026";
export interface PrintMark {
  code: string;
  ink: Ink;
  /** FIBA 2026: fouls that count towards a disqualification are circled. */
  circled?: boolean;
}
export interface PrintPlayer {
  registration: string;
  name: string;
  jersey: string;
  captain: boolean;
  starter: boolean;
  played: boolean;
  /** Up to five foul boxes, already including a trailing GD when applicable. */
  fouls: PrintMark[];
  /** Fouls recorded by the end of the 2nd quarter (thick separator). */
  halfFouls: number;
  /** Scout: fouls committed and points per period (overtimes included). */
  foulCount: number;
  points: number[];
}
export interface PrintStaffRow {
  name: string;
  fouls: PrintMark[];
  halfFouls: number;
}
export interface PrintTimeout {
  minute: string;
  ink: Ink;
}
export interface PrintTeam {
  label: "A" | "B";
  name: string;
  /** Team not present (game lost by forfeit): "AUSENTE" over the players. */
  absent: boolean;
  players: PrintPlayer[];
  coach: PrintStaffRow;
  assistant: PrintStaffRow;
  timeouts: {
    first: PrintTimeout[];
    second: PrintTimeout[];
    /** One box per overtime played (up to 3); null when not granted. */
    extra: (PrintTimeout | null)[];
    /** No time-out before the last 2 minutes of the 2nd half: first box ruled out. */
    lateSecondHalf: boolean;
  };
  /** Player fouls per quarter; extra periods count with the fourth quarter. */
  teamFouls: [number, number, number, number];
  periods: number[];
  total: number;
}
export interface RunningMark {
  score: number;
  jersey: string;
  points: 1 | 2 | 3;
  ink: Ink;
  /** Last basket of a period for this team: circled and underlined. */
  periodEnd: boolean;
  /** Final basket of the game: two lines and a diagonal closing the column. */
  gameEnd: boolean;
  /**
   * Scoreless periods right after this basket: each one gets its own closing
   * line, drawn right under the previous one, in the colour of that period.
   */
  scoreless: Ink[];
}
export interface PrintModel {
  title: string;
  header: {
    competition: string;
    category: string;
    gender: string;
    date: string;
    time: string;
    venue: string;
    number: string;
    endTime: string;
  };
  officials: {
    referee: string;
    umpire1: string;
    umpire2: string;
    scorer: string;
    timer: string;
    shotClock: string;
    commissioner: string;
  };
  teams: { home: PrintTeam; away: PrintTeam };
  running: { home: RunningMark[]; away: RunningMark[] };
  /** Scoreless periods before a team's first basket (lines under the header). */
  scorelessStart: { home: Ink[]; away: Ink[] };
  partials: { label: string; home: number | null; away: number | null }[];
  winner: string;
  rules: PrintRules;
  /** Side that lost by forfeit, when the game was not played. */
  forfeit: Side | null;
  notes: string;
  /**
   * Game still open (not published): only the periods already finished are
   * closed; the current one, the final score and the winner stay blank.
   */
  partial: boolean;
  /** Periods already finished (all of them for a closed game). */
  completedPeriods: number;
}

export interface PrintOptions {
  /** Defaults to the sheet's own rules version. */
  rules?: PrintRules;
  /** Game lost by forfeit: the absent side (FIBA 4.4.4, 20-0 to the other). */
  forfeit?: Side;
  /** Partial sheet of a game not yet published (in progress or unchecked). */
  partial?: boolean;
}

interface Classified {
  kind: string;
  /** Counts towards a game disqualification (GD). */
  counts: boolean;
}
const JERSEY = /^(00|0|[1-9][0-9]?)$/u;

/**
 * Fouls as written on the scoresheet. FIBA 2026 replaces the unsportsmanlike
 * foul by the disruptive (DI) and flagrant (FL) fouls; technical and flagrant
 * fouls count towards a disqualification and are circled.
 */
export function classifyFoul(
  code: string,
  target: string,
  rules: PrintRules,
): Classified | null {
  // Art. 39 (fighting): F left the bench area, F2 took part, FC compensated.
  // The scoresheet shows D, D2 or DC and fills the remaining spaces with F.
  if (isFight(code))
    return JERSEY.test(target) || target === "C" || target === "AT"
      ? { kind: "F", counts: false }
      : null;
  if (rules === "FIBA_2024") {
    const foul = parseFoul(code, target);
    if (!foul) return null;
    return {
      kind: foul.kind,
      counts:
        foul.kind === "T" ||
        foul.kind === "U" ||
        foul.kind === "C" ||
        foul.kind === "B",
    };
  }
  const match = /^(P|T|DI|FL|D|C|B)([123C]?)$/u.exec(code.trim().toUpperCase());
  if (!match) return null;
  const kind = match[1];
  const allowed =
    target === "B"
      ? ["B"]
      : target === "C"
        ? ["B", "C", "D"]
        : target === "AT"
          ? ["D"]
          : JERSEY.test(target)
            ? ["P", "T", "DI", "FL", "D"]
            : [];
  if (!allowed.includes(kind)) return null;
  return { kind, counts: ["T", "FL", "C", "B"].includes(kind) };
}

// FIBA: red pen in the 1st and 3rd quarters, dark pen in the 2nd, 4th and
// every overtime (an extension of the 4th quarter).
export const ink = (period: number): Ink =>
  period === 1 || period === 3 ? "red" : "blue";
const sides = ["home", "away"] as const;

function brDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
function clock(iso: string | null): string {
  return iso ? iso.slice(11, 16) : "";
}
// Basketball jersey order: 0, 1, 2 ... 98, 99, 00.
const jerseyRank = (j: string) => (j === "00" ? 100 : Number(j));
function jerseyOrder(a: string, b: string): number {
  return jerseyRank(a) - jerseyRank(b);
}

export function buildPrintModel(
  input: SheetPrint,
  options: PrintOptions = {},
): PrintModel {
  const { sheet } = input;
  const doc = sheet.document;
  const rules: PrintRules = options.rules ?? doc.rulesVersion;
  const foul = (code: string, target: string) =>
    classifyFoul(code, target, rules);
  const mark = (e: { code: string; target: string; period: number }) => ({
    code: e.code,
    ink: ink(e.period),
    ...(rules === "FIBA_2026" && foul(e.code, e.target)?.counts
      ? { circled: true }
      : {}),
  });
  const people = new Map(
    sheet.participants.map((p) => [p.rosterEntryId, p.person]),
  );
  const events = [...doc.events].sort((a, b) => a.period - b.period);
  const incidents = fightIncidents(events);
  // B2/BC charged to the coach for a D of the assistant, of a player with
  // five fouls or of whoever left the bench in a fight.
  const bench: Record<Side, BenchPenalty[]> = { home: [], away: [] };
  if (doc.formatVersion === 2 && doc.participants.length) {
    const { teams } = aggregate(toEngineSheet(doc));
    for (const side of sides) bench[side] = teams[side].benchPenalties ?? [];
  }
  const benchCauses = new Set(
    [...bench.home, ...bench.away].map((p) => p.eventId),
  );

  /**
   * Marks of one row of boxes (FIBA 4.5.4): a GD goes in the space after the
   * fouls; after a fighting disqualification every remaining space gets an F.
   * When the boxes are full, one more mark is written right after the last
   * box (e.g. GD or DF after five fouls).
   */
  type Event = (typeof events)[number];
  type Slot = PrintMark & { period: number; fight?: boolean; team?: boolean };
  const plain = ({ code, ink: i, circled }: Slot): PrintMark => ({
    code,
    ink: i,
    ...(circled ? { circled } : {}),
  });
  const rowMarks = (
    own: Event[],
    boxes: number,
    disqualified: (kinds: Classified[]) => boolean,
  ) => {
    const seq: Slot[] = [];
    const kinds: Classified[] = [];
    for (const [i, e] of own.entries()) {
      const k = foul(e.code, e.target);
      if (!k) continue;
      if (k.kind === "F") {
        // Art. 39 fouls do not count as team fouls.
        seq.push({
          code: fightMark(
            e.code,
            e.target,
            incidents.get(fightKey(e))?.cancelled ?? false,
          ),
          ink: ink(e.period),
          period: e.period,
          fight: true,
        });
        kinds.push({ kind: "D", counts: false });
      } else {
        kinds.push(k);
        // Neither does the D of a player already excluded with five fouls.
        seq.push({
          ...mark(e),
          period: e.period,
          team: !benchCauses.has(e.id),
        });
      }
      // The coaches' row may hold more than one person: GD follows the last
      // foul of whoever reached the limit.
      const next = own[i + 1];
      if (next && next.actorId === e.actorId) continue;
      if (disqualified(kinds))
        seq.push({ code: "GD", ink: ink(e.period), period: e.period });
      kinds.length = 0;
    }
    const out: Slot[] = [];
    for (const m of seq) {
      if (out.length > boxes) break;
      out.push(m);
      if (!m.fight) continue;
      const at = out.length - 1;
      const f = { code: "F", ink: m.ink, period: m.period };
      if (at < boxes - 1) while (out.length < boxes) out.push(f);
      else if (at === boxes - 1) out.push(f);
      else out[at] = { ...m, code: `${m.code}F` };
    }
    return {
      marks: out.slice(0, boxes + 1).map(plain),
      half: out.slice(0, boxes).filter((m) => m.period <= 2).length,
      count: seq.filter((m) => m.code !== "GD").length,
      teamFoulPeriods: seq.filter((m) => m.team).map((m) => m.period),
    };
  };

  const team = (side: Side): PrintTeam => {
    const staffIds = doc.staff[side];
    const teamFouls: [number, number, number, number] = [0, 0, 0, 0];
    const snapshot = sheet.staff[side];
    const players = doc.participants
      .filter((p) => p.side === side)
      .map((p) => {
        const person = people.get(p.rosterEntryId);
        const mine = events.filter(
          (e) =>
            e.side === side &&
            e.target === p.jersey &&
            (!e.playerRosterEntryId ||
              e.playerRosterEntryId === p.rosterEntryId),
        );
        const own = mine.filter((e) => foul(e.code, e.target) !== null);
        // GD follows a combination of two fouls that count towards it
        // (2024: technical/unsportsmanlike; 2026: technical/flagrant).
        const row = rowMarks(
          own,
          5,
          (k) => k.filter((x) => x.counts).length >= 2,
        );
        for (const period of row.teamFoulPeriods)
          teamFouls[Math.min(period, 4) - 1]++;
        const points = Array<number>(doc.periods).fill(0);
        for (const e of mine)
          if (/^[123]$/u.test(e.code)) points[e.period - 1] += Number(e.code);
        return {
          registration: person
            ? (input.federationRegistrations[person.id] ?? "")
            : "",
          name: (person?.name ?? "").toLocaleUpperCase("pt-BR"),
          jersey: p.jersey,
          captain: staffIds.captainRosterEntryId === p.rosterEntryId,
          starter: p.starter,
          played: p.played,
          fouls: row.marks,
          halfFouls: row.half,
          foulCount: p.played ? row.count : 0,
          points,
        };
      })
      .sort((a, b) => jerseyOrder(a.jersey, b.jersey));
    const staffRow = (name: string, targets: string[]): PrintStaffRow => {
      const own = events.flatMap((e) => {
        if (e.side !== side) return [];
        const row =
          targets.includes(e.target) && foul(e.code, e.target) ? [e] : [];
        if (targets.includes("C"))
          for (const p of bench[side])
            if (p.eventId === e.id)
              row.push({
                id: e.id,
                side,
                period: e.period,
                target: "C",
                code: p.code,
                actorId: p.actorId,
              });
        return row;
      });
      const row = rowMarks(own, 3, (k) => {
        const c = k.filter((x) => x.kind === "C").length,
          b = k.filter((x) => x.kind === "B").length;
        return (c >= 2 || c + b >= 3) && !k.some((x) => x.kind === "D");
      });
      return { name, fouls: row.marks, halfFouls: row.half };
    };
    const timeouts = events.filter((e) => e.side === side && e.target === "TO");
    const to = (keep: (period: number) => boolean) =>
      timeouts
        .filter((e) => keep(e.period))
        .map((e) => ({ minute: e.code, ink: ink(e.period) }));
    const periods = Array<number>(doc.periods).fill(0);
    for (const e of events)
      if (e.side === side && /^[123]$/u.test(e.code) && JERSEY.test(e.target))
        periods[e.period - 1] += Number(e.code);
    return {
      label: side === "home" ? "A" : "B",
      name: input[side].name,
      absent: false,
      players,
      // Without an own coach, the captain acts as player-coach.
      coach: staffRow(
        (
          snapshot.coach?.name ??
          (snapshot.captain ? `${snapshot.captain.name} (CAP)` : "")
        ).toLocaleUpperCase("pt-BR"),
        ["C", "B"],
      ),
      assistant: staffRow(
        staffIds.assistantStaffEntryId
          ? (snapshot.assistant?.name ?? "").toLocaleUpperCase("pt-BR")
          : "",
        ["AT"],
      ),
      timeouts: {
        first: to((p) => p <= 2).slice(0, 2),
        second: to((p) => p === 3 || p === 4).slice(0, 3),
        extra: Array.from(
          { length: Math.min(Math.max(doc.periods - 4, 0), 3) },
          (_, k) =>
            timeouts
              .filter((e) => e.period === 5 + k)
              .map((e) => ({ minute: e.code, ink: ink(e.period) }))[0] ?? null,
        ),
        lateSecondHalf:
          doc.periods >= 4 &&
          !timeouts.some(
            (e) => e.period === 3 || (e.period === 4 && Number(e.code) < 9),
          ),
      },
      teamFouls,
      periods,
      total: periods.reduce((a, b) => a + b, 0),
    };
  };

  const running = { home: [] as RunningMark[], away: [] as RunningMark[] };
  const score = { home: 0, away: 0 };
  for (const e of events) {
    if (!/^[123]$/u.test(e.code) || !JERSEY.test(e.target)) continue;
    const points = Number(e.code) as 1 | 2 | 3;
    score[e.side] += points;
    running[e.side].push({
      score: score[e.side],
      jersey: e.target,
      points,
      ink: ink(e.period),
      periodEnd: false,
      gameEnd: false,
      scoreless: [],
    });
  }
  const scorelessStart = { home: [] as Ink[], away: [] as Ink[] };
  const partial = options.partial === true && !options.forfeit;
  // In a partial sheet the period of the latest entry is still running.
  const current = Math.max(1, ...events.map((e) => e.period));
  const completed = partial ? current - 1 : doc.periods;
  // Mark the last basket of each period per team.
  for (const side of sides) {
    const scoring = events.filter(
      (e) =>
        e.side === side && /^[123]$/u.test(e.code) && JERSEY.test(e.target),
    );
    scoring.forEach((e, i) => {
      const next = scoring[i + 1];
      if ((!next || next.period !== e.period) && e.period <= completed)
        running[side][i].periodEnd = true;
    });
    const last = running[side][running[side].length - 1];
    if (last && !partial) last.gameEnd = true;
    // A period without points still gets its closing line, stacked under
    // the line of the period before it (or under the header).
    for (let period = 1; period <= completed; period++) {
      if (scoring.some((e) => e.period === period)) continue;
      let i = -1;
      scoring.forEach((e, k) => {
        if (e.period < period) i = k;
      });
      if (i < 0) scorelessStart[side].push(ink(period));
      else running[side][i].scoreless.push(ink(period));
    }
  }

  const home = team("home"),
    away = team("away");
  const forfeit = options.forfeit;
  let notes = "";
  if (forfeit) {
    // FIBA 4.4.4: the absent team's player boxes get "AUSENTE" and the
    // present team wins 20-0; nothing was played, so no running score.
    const absent = forfeit === "home" ? home : away,
      present = forfeit === "home" ? away : home;
    absent.absent = true;
    absent.players = [];
    absent.coach = { name: "", fouls: [], halfFouls: 0 };
    absent.assistant = { name: "", fouls: [], halfFouls: 0 };
    for (const t of [absent, present]) {
      t.periods = [0, 0, 0, 0];
      t.teamFouls = [0, 0, 0, 0];
      t.timeouts = { first: [], second: [], extra: [], lateSecondHalf: false };
      for (const p of t.players) {
        p.fouls = [];
        p.halfFouls = 0;
        p.foulCount = 0;
        p.points = [0, 0, 0, 0];
      }
    }
    absent.total = 0;
    present.total = 20;
    running.home = [];
    running.away = [];
    scorelessStart.home = [];
    scorelessStart.away = [];
    notes = `Jogo perdido por W.O.: a equipe ${absent.label} (${absent.name}) não se apresentou. Resultado 20 x 0 para a equipe ${present.label}.`;
  }
  const partials: PrintModel["partials"] = [1, 2, 3, 4].map((p) => ({
    label: String(p),
    home: forfeit || p > completed ? null : (home.periods[p - 1] ?? null),
    away: forfeit || p > completed ? null : (away.periods[p - 1] ?? null),
  }));
  const extra = !forfeit && doc.periods > 4 && completed >= doc.periods;
  partials.push({
    label: "P.E.",
    home: extra ? home.periods.slice(4).reduce((a, b) => a + b, 0) : null,
    away: extra ? away.periods.slice(4).reduce((a, b) => a + b, 0) : null,
  });
  const g = input.game;
  const category = [input.dispute.category, input.dispute.division]
    .filter(Boolean)
    .join(" ");
  const o = input.officials;
  return {
    title: (input.organizer?.name ?? "Súmula de jogo").toLocaleUpperCase(
      "pt-BR",
    ),
    header: {
      competition: `${input.championship} ${input.seasonYear}`.trim(),
      category,
      gender: input.dispute.gender === "feminino" ? "Feminino" : "Masculino",
      date: brDate(g.date),
      time: g.time ?? clock(g.startedAt),
      venue: g.venue ?? "",
      number: g.number ?? "",
      endTime: partial ? "" : clock(g.endedAt),
    },
    officials: {
      referee: o.referee ?? "",
      umpire1: o.umpire1 ?? "",
      umpire2: o.umpire2 ?? "",
      scorer: o.scorer ?? "",
      timer: o.timer ?? "",
      shotClock: o.shotClock ?? "",
      commissioner: o.commissioner ?? "",
    },
    teams: { home, away },
    running,
    scorelessStart,
    partials,
    winner:
      partial || home.total === away.total
        ? ""
        : home.total > away.total
          ? home.name
          : away.name,
    rules,
    forfeit: forfeit ?? null,
    notes,
    partial,
    completedPeriods: completed,
  };
}

import { z } from "zod";

export const sideSchema = z.enum(["home", "away"]);
export type Side = z.infer<typeof sideSchema>;
const id = z.number().int().positive().safe();
export const rosterSchema = z.object({
  rosterEntryId: id,
  actorId: z.uuid().optional(),
  registrationId: id,
  side: sideSchema,
  jersey: z.string().regex(/^(00|0|[1-9][0-9]?)$/),
  played: z.boolean(),
  starter: z.boolean().optional(),
});
export type RosterSlot = z.infer<typeof rosterSchema>;
export const eventSchema = z.object({
  id: z.uuid(),
  side: sideSchema,
  period: z.number().int().min(1).max(12),
  target: z.string().regex(/^(00|0|[1-9][0-9]?|B|C|AT|TO)$/),
  code: z.string().max(3),
  actorId: z.uuid().optional(),
  successorId: z.uuid().optional(),
  playerRosterEntryId: z.uuid().optional(),
  // The linked bench penalty (B2) was cancelled by an equal one (BC).
  penaltyCancelled: z.literal(true).optional(),
});
export type Entry = z.infer<typeof eventSchema>;
export const teamStaffSchema = z.object({
  captainId: id.nullable(),
  captainIsCoach: z.boolean(),
  coachName: z.string().max(120),
  assistantName: z.string().max(120),
});
export type TeamStaff = z.infer<typeof teamStaffSchema>;
export const documentSchema = z.object({
  formatVersion: z.literal(2).optional(),
  rulesVersion: z.literal("FIBA_2024"),
  periods: z.number().int().min(4).max(12),
  roster: z.array(rosterSchema).min(2).max(24),
  coachPlayer: z.object({ home: id.nullable(), away: id.nullable() }),
  staff: z.object({ home: teamStaffSchema, away: teamStaffSchema }).optional(),
  events: z.array(eventSchema).max(2000),
});
export type Sheet = z.infer<typeof documentSchema>;
export function sameSheetDocument(left: Sheet, right: Sheet): boolean {
  // Recovery compares content, not the insertion order of JSON object keys.
  // Arrays retain their order; this does not change the saved wire document.
  const comparable = (document: Sheet) =>
    JSON.stringify(document, (_key, value: unknown) => {
      if (value === null || typeof value !== "object" || Array.isArray(value))
        return value;
      return Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
      );
    });
  return comparable(left) === comparable(right);
}
export type Foul = {
  kind: "P" | "T" | "U" | "D" | "B" | "C" | "F";
  freeThrows: number;
  compensated: boolean;
};

export function parseFoul(code: string, target: string): Foul | null {
  const value = code.trim().toUpperCase();
  const match = /^([PTUDBCF])([123C]?)$/.exec(value);
  if (!match) return null;
  const kind = match[1] as Foul["kind"];
  const suffix = match[2] ?? "";
  if (
    target === "B"
      ? kind !== "B"
      : target === "C"
        ? !["B", "C", "D", "F"].includes(kind)
        : target === "AT"
          ? !["D", "F"].includes(kind)
          : ["B", "C"].includes(kind)
  )
    return null;
  // B2 is a bench disqualification penalty, not a second technical.
  if ((kind === "T" || kind === "C") && !["1", "C"].includes(suffix))
    return null;
  if (kind === "B" && !["1", "2", "C"].includes(suffix)) return null;
  // Fighting (FIBA art. 39): F left the bench, F2 took part, FC compensated.
  if (kind === "F" && !["", "2", "C"].includes(suffix)) return null;
  return {
    kind,
    freeThrows: suffix === "C" ? 0 : Number(suffix || 0),
    compensated: suffix === "C",
  };
}

export const isFight = (code: string): boolean =>
  /^F[2C]?$/.test(code.trim().toUpperCase());

/** Code written on the scoresheet for a fighting disqualification. */
export function fightMark(
  code: string,
  target: string,
  cancelled: boolean,
): string {
  const suffix = code.trim().toUpperCase().slice(1);
  // The head coach takes a single D2, which already includes the bench penalty.
  if (target === "C") return cancelled || suffix === "C" ? "DC" : "D2";
  return `D${suffix}`;
}

export interface FightIncident {
  /** The head coach was disqualified: his D2 replaces the bench B2. */
  coach: boolean;
  cancelled: boolean;
}
/**
 * One incident per team and period (art. 39.3.1: a single technical foul,
 * whatever the number of people disqualified). When both teams have one, the
 * equal penalties cancel each other (art. 42.2.3).
 */
export function fightIncidents(
  events: Pick<
    Entry,
    "side" | "period" | "target" | "code" | "penaltyCancelled"
  >[],
): Map<string, FightIncident> {
  const incidents = new Map<string, FightIncident>();
  for (const e of events) {
    if (e.target === "TO" || !isFight(e.code)) continue;
    const key = fightKey(e);
    const incident = incidents.get(key) ?? { coach: false, cancelled: false };
    if (e.target === "C") incident.coach = true;
    if (e.penaltyCancelled) incident.cancelled = true;
    incidents.set(key, incident);
  }
  for (const [key, incident] of incidents) {
    const [side, period] = key.split(":");
    if (incidents.has(`${side === "home" ? "away" : "home"}:${period}`))
      incident.cancelled = true;
  }
  return incidents;
}
export const fightKey = (e: Pick<Entry, "side" | "period">): string =>
  `${e.side}:${e.period}`;

export function periodLabel(period: number): string {
  return period <= 4 ? `Q${period}` : `PR${period - 4}`;
}
export function periodColor(period: number): "red" | "blue" {
  return period <= 4 && period % 2 === 1 ? "red" : "blue";
}

export interface PlayerTotal {
  rosterEntryId: number;
  actorId?: string;
  side: Side;
  jersey: string;
  two: number;
  three: number;
  free: number;
  points: number;
  fouls: number;
  technical: number;
  unsportsmanlike: number;
  status: "eligible" | "excluded" | "GD" | "D";
}
export interface TeamTotal {
  points: number;
  periods: number[];
  freeMade: number;
  freeTaken: number;
  freeConceded: number;
  coachC: number;
  coachB: number;
  coachStatus: "eligible" | "GD" | "D";
  activeCoachId?: string | null;
  staffPeople?: Record<string, StaffPersonTotal>;
  /** B2/BC charged to the coach as a consequence of someone else's D. */
  benchPenalties?: BenchPenalty[];
  foulsByPeriod: number[];
}
export type BenchCause = "assistant" | "excluded" | "fight";
export interface BenchPenalty {
  eventId: string;
  actorId: string;
  period: number;
  code: "B2" | "BC";
  cause: BenchCause;
}
export interface StaffPersonTotal {
  b: number;
  c: number;
  /** Linked B2/BC: count towards the game disqualification (art. 40.5). */
  bench: number;
  status: "eligible" | "GD" | "D";
  marks: {
    id: string;
    code: string;
    period: number;
    consequence?: BenchCause;
    fight?: boolean;
  }[];
}
const staffPerson = (): StaffPersonTotal => ({
  b: 0,
  c: 0,
  bench: 0,
  status: "eligible",
  marks: [],
});
export type ActionProgress = {
  event: Entry;
  teamPoints: number;
  playerFouls: number | null;
  playerStatus: PlayerTotal["status"] | null;
  coachStatus: TeamTotal["coachStatus"];
};
export function aggregate(
  sheet: Sheet,
  onAction?: (progress: ActionProgress) => void,
  /** Incident about to receive the head coach's own disqualification. */
  pendingCoachFight?: string,
) {
  const players: PlayerTotal[] = sheet.roster.map((s) => ({
    ...s,
    two: 0,
    three: 0,
    free: 0,
    points: 0,
    fouls: 0,
    technical: 0,
    unsportsmanlike: 0,
    status: "eligible",
  }));
  const team = (): TeamTotal => ({
    points: 0,
    periods: Array(sheet.periods).fill(0),
    freeMade: 0,
    freeTaken: 0,
    freeConceded: 0,
    coachC: 0,
    coachB: 0,
    coachStatus: "eligible",
    foulsByPeriod: Array(sheet.periods).fill(0),
  });
  const teams = { home: team(), away: team() };
  const errors: string[] = [];
  const identified = sheet.formatVersion === 2;
  const assignments = {
    home: { coach: "", assistant: "", captain: "" },
    away: { coach: "", assistant: "", captain: "" },
  };
  if (identified) {
    for (const side of ["home", "away"] as const) {
      const staff = sheet.staff?.[side];
      if (!staff) {
        errors.push("Comissão técnica ausente.");
        continue;
      }
      const captain =
        sheet.roster.find((p) => p.rosterEntryId === staff.captainId)
          ?.actorId ?? "";
      const coach = staff.coachName || captain;
      assignments[side] = { captain, coach, assistant: staff.assistantName };
      const people: Record<string, StaffPersonTotal> = {};
      for (const personId of [coach, staff.assistantName, captain])
        if (personId && !people[personId]) people[personId] = staffPerson();
      teams[side].staffPeople = people;
      teams[side].benchPenalties = [];
      teams[side].activeCoachId = coach || null;
    }
  }
  for (const side of ["home", "away"] as const) {
    const roster = sheet.roster.filter((s) => s.side === side);
    if (roster.filter((slot) => slot.starter).length > 5)
      errors.push(
        `Selecione no máximo 5 titulares da equipe ${side === "home" ? "A" : "B"}.`,
      );
    if (roster.some((slot) => slot.starter && !slot.played))
      errors.push("Titular deve estar marcado como participante do jogo.");
    const staff = sheet.staff?.[side];
    if (staff) {
      if (
        staff.captainId !== null &&
        !roster.some((slot) => slot.rosterEntryId === staff.captainId)
      )
        errors.push("O capitão deve estar relacionado à própria equipe.");
      if (staff.captainIsCoach && (staff.coachName || staff.assistantName))
        errors.push(
          "Capitão como técnico não admite técnico próprio ou assistente.",
        );
      if (
        identified &&
        staff.assistantName &&
        (!staff.coachName || staff.assistantName === staff.coachName)
      )
        errors.push("Assistente exige técnico próprio distinto.");
      if (
        sheet.coachPlayer[side] !==
        (staff.captainIsCoach ? staff.captainId : null)
      )
        errors.push(
          "Sem técnico próprio, somente o capitão pode assumir como técnico.",
        );
    }
    if (
      !roster.length ||
      roster.length > 12 ||
      new Set(roster.map((s) => s.jersey)).size !== roster.length
    )
      errors.push(
        `Revise as camisas e os relacionados da equipe ${side === "home" ? "A" : "B"}.`,
      );
    if (
      sheet.coachPlayer[side] !== null &&
      !roster.some((s) => s.rosterEntryId === sheet.coachPlayer[side])
    )
      errors.push("O atleta-treinador deve estar relacionado.");
  }
  if (
    new Set(sheet.roster.map((s) => s.rosterEntryId)).size !==
    sheet.roster.length
  )
    errors.push("Atleta duplicado.");
  if (new Set(sheet.events.map((e) => e.id)).size !== sheet.events.length)
    errors.push("Lançamento duplicado.");
  const incidents = fightIncidents(sheet.events);
  if (pendingCoachFight)
    incidents.set(pendingCoachFight, {
      cancelled: false,
      ...incidents.get(pendingCoachFight),
      coach: true,
    });
  const chargedFights = new Set<string>();
  const timeouts = {
    home: { first: 0, second: 0, late: 0, extra: {} as Record<number, number> },
    away: { first: 0, second: 0, late: 0, extra: {} as Record<number, number> },
  };
  for (const event of [...sheet.events].sort((a, b) => a.period - b.period)) {
    const player = players.find(
      (p) =>
        p.side === event.side &&
        (event.playerRosterEntryId
          ? p.actorId === event.playerRosterEntryId && p.jersey === event.target
          : p.jersey === event.target),
    );
    const own = teams[event.side];
    const opponent = teams[event.side === "home" ? "away" : "home"];
    if (
      event.period > sheet.periods ||
      (event.playerRosterEntryId && !player) ||
      (!player && !["B", "C", "AT", "TO"].includes(event.target))
    ) {
      errors.push("Camisa ou período inválido.");
      continue;
    }
    if (event.target === "TO") {
      const minute = Number(event.code);
      if (
        !/^(?:[1-9]|10)$/.test(event.code) ||
        minute > (event.period > 4 ? 5 : 10) ||
        event.actorId ||
        event.playerRosterEntryId ||
        event.successorId
      ) {
        errors.push(
          "Pedido de tempo inválido: informe o minuto decorrido do período.",
        );
        continue;
      }
      const quota = timeouts[event.side];
      if (event.period <= 2) {
        if (++quota.first > 2)
          errors.push("Máximo de dois tempos por equipe no primeiro tempo.");
      } else if (event.period <= 4) {
        if (++quota.second > 3)
          errors.push("Máximo de três tempos por equipe no segundo tempo.");
        if (event.period === 4 && minute >= 9 && ++quota.late > 2)
          errors.push("Máximo de dois tempos nos últimos dois minutos do Q4.");
      } else {
        quota.extra[event.period] = (quota.extra[event.period] ?? 0) + 1;
        if (quota.extra[event.period] > 1)
          errors.push("Máximo de um tempo por prorrogação.");
      }
      onAction?.({
        event,
        teamPoints: own.points,
        playerFouls: null,
        playerStatus: null,
        coachStatus: own.coachStatus,
      });
      continue;
    }
    const fight = isFight(event.code);
    const played =
      !!player &&
      !!sheet.roster.find((s) => s.rosterEntryId === player.rosterEntryId)
        ?.played;
    // Leaving the bench in a fight does not mean having entered the game.
    if (player && !played && !fight)
      errors.push(
        `Marque a participação de #${player.jersey} da equipe ${event.side === "home" ? "A" : "B"} antes de lançar pontos ou faltas.`,
      );
    if (/^[123]$/.test(event.code) && player) {
      if (player.status !== "eligible") {
        errors.push(
          `Cesta posterior à exclusão ou desqualificação de #${player.jersey} da equipe ${event.side === "home" ? "A" : "B"}. Confira a camisa e a ordem dos lançamentos.`,
        );
        continue;
      }
      const points = Number(event.code);
      if (points === 1) {
        player.free++;
        own.freeMade++;
      }
      if (points === 2) player.two++;
      if (points === 3) player.three++;
      player.points += points;
      own.points += points;
      own.periods[event.period - 1] =
        (own.periods[event.period - 1] ?? 0) + points;
      onAction?.({
        event,
        teamPoints: own.points,
        playerFouls: player.fouls,
        playerStatus: player.status,
        coachStatus: own.coachStatus,
      });
      continue;
    }
    const foul = parseFoul(event.code, event.target);
    if (fight && !identified) {
      errors.push(
        "F, F2 e FC só podem ser lançadas em súmulas do formato atual.",
      );
      continue;
    }
    if (
      !foul ||
      (!identified &&
        (event.target === "AT" || (event.target === "C" && foul.kind === "B")))
    ) {
      errors.push(`Código inválido: ${event.code}.`);
      continue;
    }
    // An excluded player (5 fouls) may still be disqualified on the bench.
    const excludedD =
      identified && player?.status === "excluded" && foul.kind === "D";
    if (player && player.status !== "eligible") {
      if (!excludedD && !(fight && player.status === "excluded")) {
        errors.push(
          `Há falta posterior à exclusão de #${player.jersey} da equipe ${event.side === "home" ? "A" : "B"}. Confira a camisa e a ordem dos lançamentos.`,
        );
        continue;
      }
    }
    const incident = fight ? incidents.get(fightKey(event)) : undefined;
    const chargeFight =
      !!incident &&
      !incident.coach &&
      !chargedFights.has(fightKey(event)) &&
      !!chargedFights.add(fightKey(event));
    const penaltyCancelled =
      incident?.cancelled ?? (!!event.penaltyCancelled || foul.compensated);
    let freeThrows = foul.freeThrows;
    if (fight && event.target === "C")
      freeThrows =
        fightMark(event.code, "C", penaltyCancelled) === "DC" ? 0 : 2;
    else if (chargeFight) freeThrows += penaltyCancelled ? 0 : 2;
    // A single penalty: the D of the excluded player is charged as the B2.
    else if (excludedD) freeThrows = penaltyCancelled ? 0 : 2;
    else if (event.target === "AT" && event.penaltyCancelled) freeThrows = 0;
    own.freeConceded += freeThrows;
    opponent.freeTaken += freeThrows;
    if (player) {
      if (played) player.fouls++;
      // Bench and fighting disqualifications are not team fouls.
      if (!fight && !excludedD)
        own.foulsByPeriod[event.period - 1] =
          (own.foulsByPeriod[event.period - 1] ?? 0) + 1;
      if (foul.kind === "T") player.technical++;
      if (foul.kind === "U") player.unsportsmanlike++;
      player.status =
        foul.kind === "D" || fight
          ? "D"
          : player.technical + player.unsportsmanlike >= 2
            ? "GD"
            : player.fouls >= 5
              ? "excluded"
              : "eligible";
    } else {
      if (!identified) {
        if (foul.kind === "C") own.coachC++;
        if (foul.kind === "B" && event.code !== "B2") own.coachB++;
        if (foul.kind === "D") own.coachStatus = "D";
      }
    }
    if (identified) {
      const people = own.staffPeople ?? {};
      const assignment = assignments[event.side];
      const active = own.activeCoachId;
      if (!active) {
        errors.push("Indique um técnico elegível antes do lançamento.");
        continue;
      }
      const activeState = people[active];
      if (!activeState) {
        errors.push("Identidade do técnico inválida.");
        continue;
      }
      const chargeBench = (cause: BenchCause) => {
        const code = penaltyCancelled ? "BC" : "B2";
        activeState.bench++;
        activeState.marks.push({
          id: event.id,
          code,
          period: event.period,
          consequence: cause,
        });
        own.benchPenalties?.push({
          eventId: event.id,
          actorId: active,
          period: event.period,
          code,
          cause,
        });
      };
      // The assistant who took over in this same incident keeps the own D.
      const actingAssistant =
        event.target === "AT" &&
        assignment.assistant === active &&
        !!incident &&
        !chargeFight;
      const staffEvent =
        event.target === "C" || event.target === "AT" || event.target === "B";
      if (event.target === "B")
        errors.push(
          "Banco legado não pode receber novos lançamentos na súmula v2.",
        );
      if (staffEvent) {
        const expected = event.target === "AT" ? assignment.assistant : active;
        if (
          !event.actorId ||
          event.actorId !== expected ||
          !people[expected] ||
          (event.target === "AT" &&
            ((expected === active && !actingAssistant) ||
              people[expected].status !== "eligible"))
        )
          errors.push(
            "Autoria incompatível com o técnico ou assistente responsável.",
          );
        if (event.target === "AT" && foul.kind !== "D" && !fight)
          errors.push("O assistente recebe apenas D ou F.");
        if (event.target === "C" && foul.kind === "B" && event.code === "B2")
          errors.push(
            "B2 é consequência vinculada à desqualificação do assistente.",
          );
        const recipient = people[event.actorId ?? ""];
        if (recipient) {
          recipient.marks.push({
            id: event.id,
            code: fight
              ? fightMark(event.code, event.target, penaltyCancelled)
              : event.code,
            period: event.period,
            ...(fight ? { fight } : {}),
          });
          if (event.target === "AT") {
            recipient.status = "D";
            if (!fight) chargeBench("assistant");
          } else {
            if (foul.kind === "C") recipient.c++;
            if (foul.kind === "B" && event.code !== "B2") recipient.b++;
            if (foul.kind === "D" || fight) recipient.status = "D";
          }
        }
      }
      if (chargeFight) chargeBench("fight");
      else if (excludedD) chargeBench("excluded");
      const technicals = activeState.b + activeState.bench;
      if (
        activeState.status !== "D" &&
        (activeState.c >= 2 || activeState.c + technicals >= 3)
      )
        activeState.status = "GD";
      const coachPlayer = players.find(
        (p) => p.side === event.side && p.actorId === active,
      );
      if (
        coachPlayer &&
        (coachPlayer.status === "D" || coachPlayer.status === "GD")
      )
        // Five fouls exclude the player, who may continue as coach (art. 40.2).
        activeState.status = coachPlayer.status;
      if (
        activeState.status !== "D" &&
        coachPlayer &&
        coachPlayer.technical + coachPlayer.unsportsmanlike > 0 &&
        (activeState.c > 0 || technicals >= 2)
      )
        activeState.status = "GD";
      if (coachPlayer && activeState.status !== "eligible")
        coachPlayer.status = activeState.status;
      if (activeState.status !== "eligible") {
        const eligible = (id: string) =>
          !!id &&
          id !== active &&
          (!people[id] || people[id].status === "eligible") &&
          (!players.some((p) => p.actorId === id) ||
            players.some(
              (p) =>
                p.side === event.side &&
                p.actorId === id &&
                (p.status === "eligible" ||
                  // Out of the court with five fouls, still the captain (arts. 7.9, 40.2).
                  (p.status === "excluded" && id === assignment.captain)) &&
                sheet.roster.find((r) => r.actorId === id)?.played,
            ));
        const automatic = [assignment.assistant, assignment.captain].find(
          eligible,
        );
        if (automatic && event.successorId)
          errors.push(
            "Sucessão automática não admite indicação de outro atleta.",
          );
        const successor =
          automatic ??
          (event.successorId &&
          eligible(event.successorId) &&
          players.some(
            (p) => p.side === event.side && p.actorId === event.successorId,
          )
            ? event.successorId
            : "");
        if (!successor)
          errors.push(
            "Indique explicitamente outro atleta elegível para assumir como técnico.",
          );
        else {
          if (!people[successor]) people[successor] = staffPerson();
          own.activeCoachId = successor;
        }
      } else if (event.successorId)
        errors.push("Sucessão só é permitida após impedimento do técnico.");
      const current = people[own.activeCoachId ?? ""];
      own.coachB = current?.b ?? 0;
      own.coachC = current?.c ?? 0;
      own.coachStatus = current?.status ?? activeState.status;
      onAction?.({
        event,
        teamPoints: own.points,
        playerFouls: player?.fouls ?? null,
        playerStatus: player?.status ?? null,
        coachStatus: own.coachStatus,
      });
      continue;
    }
    const coach = players.find(
      (p) => p.rosterEntryId === sheet.coachPlayer[event.side],
    );
    if (coach?.status === "D") own.coachStatus = "D";
    if (
      own.coachStatus !== "D" &&
      (own.coachC >= 2 ||
        own.coachC + own.coachB >= 3 ||
        (coach &&
          (coach.status === "GD" ||
            coach.status === "D" ||
            (coach.technical + coach.unsportsmanlike > 0 &&
              (own.coachC > 0 || own.coachB >= 2)))))
    )
      own.coachStatus = "GD";
    if (coach && own.coachStatus !== "eligible") coach.status = own.coachStatus;
    onAction?.({
      event,
      teamPoints: own.points,
      playerFouls: player?.fouls ?? null,
      playerStatus: player?.status ?? null,
      coachStatus: own.coachStatus,
    });
  }
  return { players, teams, errors: [...new Set(errors)] };
}

export function validateSheet(input: unknown, final = false): Sheet {
  const sheet = documentSchema.parse(input);
  const result = aggregate(sheet);
  if (result.errors.length) throw new Error(result.errors[0]);
  if (final) {
    for (const [side, name, opponent] of [
      ["home", "A", "B"],
      ["away", "B", "A"],
    ] as const) {
      const { freeMade, freeTaken } = result.teams[side];
      if (freeMade > freeTaken)
        throw new Error(
          `Equipe ${name}: LL convertidos (${freeMade}) excedem LL cobrados (${freeTaken}). Confira os lances livres nas faltas da equipe ${opponent} e os pontos 1 da equipe ${name}.`,
        );
    }
    if (result.teams.home.points === result.teams.away.points)
      throw new Error(
        `O placar final está empatado em ${result.teams.home.points}. Confira os pontos ou aumente Períodos para lançar a prorrogação.`,
      );
    for (let p = 4; p < sheet.periods; p++) {
      const total = (side: Side) =>
        result.teams[side].periods.slice(0, p).reduce((a, b) => a + b, 0);
      if (total("home") !== total("away"))
        throw new Error(
          `Prorrogação sem empate no período anterior: a ${periodLabel(p + 1)} exige empate no fim do período ${periodLabel(p)}. Confira os pontos ou reduza Períodos.`,
        );
    }
  }
  return sheet;
}

export interface History {
  present: Sheet;
  past: Sheet[];
  future: Sheet[];
}
export function change(history: History, next: Sheet): History {
  return {
    present: validateSheet(next),
    past: [...history.past.slice(-49), history.present],
    future: [],
  };
}
export function undo(history: History): History {
  const next = history.past.at(-1);
  return next
    ? {
        present: next,
        past: history.past.slice(0, -1),
        future: [...history.future, history.present],
      }
    : history;
}
export function redo(history: History): History {
  const next = history.future.at(-1);
  return next
    ? {
        present: next,
        past: [...history.past, history.present],
        future: history.future.slice(0, -1),
      }
    : history;
}

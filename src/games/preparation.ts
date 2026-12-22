import { compareJerseys } from "../domain/jersey";
import type { Side } from "../domain/scoresheet";
import { emptyPersistedSheet, type PersistedSheet } from "./sheet-contract";
import type {
  PreparationContext,
  PreparationSide,
  PreviousPreparation,
} from "./preparation-contract";
export const shirtOrder = (
  a: { jersey: string | null },
  b: { jersey: string | null },
) => compareJerseys(a.jersey, b.jersey);

/** "frequent": what the team used most in the dispute. "last": closest saved sheet. */
export type PreparationSource = "frequent" | "last";

export const savedPreparations = (c: PreparationSide): PreviousPreparation[] =>
  c.recent ?? (c.previous ? [c.previous] : []);

/** Values by use, most used first. A tie keeps the order of appearance, so the closest game wins. */
function byUse<T>(values: T[]): T[] {
  const uses = new Map<T, number>();
  for (const value of values) uses.set(value, (uses.get(value) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}

/** Jersey per roster entry, falling back to the last one used and to the roster. */
export function suggestedJerseys(
  c: PreparationSide,
  source: PreparationSource,
): Map<string, string | null> {
  const saved = source === "frequent" ? savedPreparations(c) : [];
  return new Map(
    c.roster.map((r) => [
      r.id,
      byUse(
        saved.flatMap((game) =>
          game.players
            .filter((p) => p.personId === r.personId)
            .map((p) => p.jersey),
        ),
      )[0] ??
        c.lastJerseys[r.id] ??
        r.jersey,
    ]),
  );
}

type Lineup = {
  players: string[];
  starters: Set<string>;
  captain: string | null;
  coach: string | null;
  assistant: string | null;
};

function lastLineup(c: PreparationSide): Lineup | null {
  const p = c.previous;
  return (
    p && {
      players: p.players.map((v) => v.personId),
      starters: new Set(
        p.players.filter((v) => v.starter).map((v) => v.personId),
      ),
      captain: p.captainPersonId,
      coach: p.coachPersonId,
      assistant: p.assistantPersonId,
    }
  );
}

function frequentLineup(c: PreparationSide): Lineup | null {
  const saved = savedPreparations(c);
  if (!saved.length) return null;
  const eligible = new Set(c.roster.map((r) => r.personId));
  const players = byUse(
    saved.flatMap((game) => game.players.map((p) => p.personId)),
  )
    .filter((id) => eligible.has(id))
    .slice(0, 12);
  const related = (id: string | null): id is string =>
    id !== null && players.includes(id);
  const coach = byUse(saved.map((game) => game.coachPersonId))[0];
  return {
    players,
    starters: new Set(
      byUse(
        saved.flatMap((game) =>
          game.players.filter((p) => p.starter).map((p) => p.personId),
        ),
      )
        .filter(related)
        .slice(0, 5),
    ),
    captain:
      byUse(saved.map((game) => game.captainPersonId).filter(related))[0] ??
      null,
    coach,
    assistant: byUse(
      saved
        .filter((game) => game.coachPersonId === coach)
        .map((game) => game.assistantPersonId),
    )[0],
  };
}

type SideSuggestion = {
  participants: PersistedSheet["participants"];
  staff: PersistedSheet["staff"]["home"];
};

export function suggestSide(
  c: PreparationSide,
  side: Side,
  source: PreparationSource,
): SideSuggestion {
  const lineup = source === "frequent" ? frequentLineup(c) : lastLineup(c),
    jerseys = suggestedJerseys(c, source);
  const ranked = c.roster
    .map((r) => ({ ...r, jersey: jerseys.get(r.id) ?? null }))
    .sort(
      (a, b) =>
        shirtOrder(a, b) ||
        a.person.name.localeCompare(b.person.name) ||
        a.id.localeCompare(b.id),
    );
  const preferred =
    lineup?.players.flatMap((personId) => {
      const r = ranked.find((r) => r.personId === personId);
      return r ? [r] : [];
    }) ?? [];
  const selected = [
    ...preferred,
    ...ranked.filter((r) => !preferred.some((p) => p.id === r.id)),
  ]
    .slice(0, 12)
    .sort(shirtOrder);
  const captain = selected.find((r) => r.personId === lineup?.captain);
  // Registration roles guide only the initial suggestion; either person can
  // be selected for either role in this game.
  const heads = c.staff.filter((s) => s.role === "head"),
    assistants = c.staff;
  const coach = lineup
    ? (heads.find((s) => s.personId === lineup.coach) ??
      c.staff.find((s) => s.personId === lineup.coach))
    : heads.length === 1
      ? heads[0]
      : undefined;
  const assistant = coach
    ? lineup
      ? assistants.find(
          (s) =>
            s.personId === lineup.assistant && s.personId !== coach.personId,
        )
      : assistants.filter((s) => s.personId !== coach.personId).length === 1
        ? assistants.find((s) => s.personId !== coach.personId)
        : undefined
    : undefined;
  return {
    participants: selected.map((r) => {
      const starter = lineup?.starters.has(r.personId) ?? false;
      return {
        rosterEntryId: r.id,
        side,
        jersey: r.jersey ?? "",
        starter,
        played: starter,
      };
    }),
    staff: {
      captainRosterEntryId: captain?.id ?? null,
      coachStaffEntryId: coach?.id ?? null,
      assistantStaffEntryId: assistant?.id ?? null,
    },
  };
}

/** Replaces one team's lineup and staff, keeping the other team as it is. */
export function applySuggestion(
  document: PersistedSheet,
  c: PreparationSide,
  side: Side,
  source: PreparationSource,
): PersistedSheet {
  const suggestion = suggestSide(c, side, source);
  return {
    ...document,
    participants: [
      ...document.participants.filter((p) => p.side !== side),
      ...suggestion.participants,
    ],
    staff: { ...document.staff, [side]: suggestion.staff },
  };
}

const lineupKey = ({ participants, staff }: SideSuggestion) =>
  JSON.stringify([
    participants
      .map((p) => [p.rosterEntryId, p.jersey, p.starter, p.played])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    staff.captainRosterEntryId,
    staff.coachStaffEntryId,
    staff.assistantStaffEntryId,
  ]);

/** Suggestions identical to the team's current lineup; empty after any manual change. */
export function matchingSources(
  document: PersistedSheet,
  c: PreparationSide,
  side: Side,
): PreparationSource[] {
  const current = lineupKey({
    participants: document.participants.filter((p) => p.side === side),
    staff: document.staff[side],
  });
  return (["frequent", "last"] as const).filter(
    (source) => lineupKey(suggestSide(c, side, source)) === current,
  );
}

/** Suggestion only. Never apply to an existing saved sheet. Missing/conflicting shirts stay visible for correction. */
export function suggestPreparation(
  context: PreparationContext,
  source: PreparationSource = "frequent",
): PersistedSheet {
  return (["home", "away"] as const).reduce(
    (document, side) =>
      applySuggestion(document, context.sides[side], side, source),
    emptyPersistedSheet(2),
  );
}

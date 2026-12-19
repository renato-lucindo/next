import { compareJerseys } from "../domain/jersey";
import type { Side } from "../domain/scoresheet";
import { validatePersistedSheet, type PersistedSheet } from "./sheet-contract";

const jerseyPattern = /^(00|0|[1-9][0-9]?)$/u;

/** Return sorted duplicate jersey numbers for a side (distinguishing 0 and 00). */
export function duplicateJerseysForSide(
  participants: PersistedSheet["participants"],
  side: Side,
): string[] {
  const counts = new Map<string, number>();
  for (const participant of participants) {
    if (participant.side !== side || !participant.jersey) continue;
    counts.set(participant.jersey, (counts.get(participant.jersey) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([jersey]) => jersey)
    .sort(compareJerseys);
}

/** Format a clear Portuguese error when a side has missing or duplicate jerseys. */
export function preparationJerseyError(
  document: PersistedSheet,
  action = "prosseguir",
): string | null {
  for (const side of ["home", "away"] as const) {
    const label = side === "home" ? "A" : "B";
    const rows = document.participants.filter((p) => p.side === side);
    if (rows.some((p) => !jerseyPattern.test(p.jersey)))
      return `Informe uma camisa válida para todos os relacionados da equipe ${label} antes de ${action}.`;
    const duplicates = duplicateJerseysForSide(document.participants, side);
    if (duplicates.length === 1)
      return `Camisa ${duplicates[0]} duplicada na equipe ${label}. Corrija antes de ${action}.`;
    if (duplicates.length > 1)
      return `Camisas ${duplicates.join(", ")} duplicadas na equipe ${label}. Corrija antes de ${action}.`;
  }
  return null;
}

/** Bind legacy numeric targets once, using the original side + exact jersey (0 != 00).
 * Never resolve an already identified action again by its shirt number. */
export function identifyPlayerEvents(document: PersistedSheet): PersistedSheet {
  return {
    ...document,
    events: document.events.map((event) => {
      if (!jerseyPattern.test(event.target)) {
        if (event.playerRosterEntryId)
          throw Error("Autoria de atleta em alvo de equipe ou comissão.");
        return event;
      }
      const matches = document.participants.filter(
        (p) => p.side === event.side && p.jersey === event.target,
      );
      if (
        matches.length !== 1 ||
        (event.playerRosterEntryId &&
          event.playerRosterEntryId !== matches[0].rosterEntryId)
      )
        throw Error(
          "Não foi possível identificar com segurança o atleta do lançamento.",
        );
      return { ...event, playerRosterEntryId: matches[0].rosterEntryId };
    }),
  };
}

export function changeSheetJersey(
  document: PersistedSheet,
  rosterEntryId: string,
  jersey: string,
  options?: { allowDuplicate?: boolean },
): PersistedSheet {
  if (!jerseyPattern.test(jersey))
    throw Error("Informe 0, 00 ou uma camisa de 1 a 99.");
  const player = document.participants.find(
    (p) => p.rosterEntryId === rosterEntryId,
  );
  if (!player) throw Error("Atleta não relacionado neste jogo.");
  if (
    !options?.allowDuplicate &&
    document.participants.some(
      (p) =>
        p.side === player.side &&
        p.rosterEntryId !== rosterEntryId &&
        p.jersey === jersey,
    )
  )
    throw Error(
      "Esta camisa já está ocupada na equipe. A alteração não foi aplicada.",
    );
  const needsBinding = document.events.some(
    (e) => jerseyPattern.test(e.target) && !e.playerRosterEntryId,
  );
  const identified = needsBinding ? identifyPlayerEvents(document) : document;
  for (const event of identified.events) {
    if (!jerseyPattern.test(event.target)) {
      if (event.playerRosterEntryId)
        throw Error("Autoria de atleta em alvo de equipe ou comissão.");
      continue;
    }
    if (
      !event.playerRosterEntryId ||
      !identified.participants.some(
        (p) =>
          p.rosterEntryId === event.playerRosterEntryId &&
          p.side === event.side &&
          p.jersey === event.target,
      )
    )
      throw Error(
        "Não foi possível identificar com segurança o atleta do lançamento.",
      );
  }
  const next = {
    ...identified,
    participants: identified.participants.map((p) =>
      p.rosterEntryId === rosterEntryId ? { ...p, jersey } : p,
    ),
    events: identified.events.map((e) =>
      e.playerRosterEntryId === rosterEntryId ? { ...e, target: jersey } : e,
    ),
  };
  // An incomplete preparation may still have empty or temporarily duplicate jerseys.
  return !options?.allowDuplicate && next.events.length
    ? validatePersistedSheet(next)
    : next;
}

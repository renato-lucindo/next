import { emptyPerson } from "../people/contract";
import { normalizePersonName } from "./matching-reference";
import { COMPATIBLE, nameCompatibility } from "./name-compatibility";
import type { PdfSetupContext, PdfSetupPerson } from "./setup-contract";
import type { SetupPdfReview } from "./setup-contract";
import type { PdfReviewDocument, PdfReviewSnapshot } from "./source-contract";

type Team = PdfReviewSnapshot["source"]["parsed"]["teams"][number];
type Side = 0 | 1;
/** "" waits for a choice; "skip" leaves the row pending in the review. */
export type RowChoice = "" | "skip" | "new" | `person:${string}`;
/** "" waits for a choice. */
export type TeamChoice =
  "" | "new" | `registration:${string}` | `team:${string}`;
export type GameChoice = "" | "new" | `game:${string}`;
export type Compatible = { person: PdfSetupPerson; score: number };
export type SetupEdits = {
  teams: [TeamChoice | null, TeamChoice | null];
  names: [string | null, string | null];
  game: GameChoice | null;
  date: string;
  time: string;
  venue: string;
  number: string;
  knockout: boolean;
  rows: Record<string, { choice?: RowChoice; name?: string }>;
};
export const rowKey = (side: number, index: number) => `${side}:${index}`;

export function initialEdits(snapshot: PdfReviewSnapshot): SetupEdits {
  const { parsed } = snapshot.source,
    [date, time] = parsed.scheduledLocal.split("T");
  return {
    teams: [null, null],
    names: [null, null],
    game: null,
    date,
    time,
    venue: parsed.venue.slice(0, 160),
    number: (parsed.gameNumber ?? "").slice(0, 40),
    knockout: false,
    rows: {},
  };
}

const words = (name: string) =>
  normalizePersonName(name)
    .split(" ")
    .filter((w) => w && !["de", "do", "da", "clube", "basquete"].includes(w));
function sameTeam(team: Team, name: string, abbreviation: string | null) {
  if (normalizePersonName(team.name) === normalizePersonName(name)) return 3;
  const a = words(team.name),
    b = words(name);
  if (
    a.length &&
    b.length &&
    (a.every((w) => b.includes(w)) || b.every((w) => a.includes(w)))
  )
    return 2;
  return abbreviation &&
    team.abbreviation &&
    normalizePersonName(abbreviation) === normalizePersonName(team.abbreviation)
    ? 1
    : 0;
}
/** A team is only chosen alone when a single one is the best match. */
export function suggestTeam(team: Team, context: PdfSetupContext): TeamChoice {
  for (const [prefix, rows] of [
    [
      "registration",
      context.registrations.map((r) => ({
        id: r.id,
        score: Math.max(
          sameTeam(team, r.name, r.abbreviation),
          sameTeam(team, r.teamName, r.abbreviation),
        ),
      })),
    ],
    [
      "team",
      context.teams.map((t) => ({
        id: t.id,
        score: sameTeam(team, t.name, t.abbreviation),
      })),
    ],
  ] as const) {
    const top = Math.max(0, ...rows.map((r) => r.score));
    if (!top) continue;
    const best = rows.filter((r) => r.score === top);
    return best.length === 1 ? `${prefix}:${best[0].id}` : "";
  }
  return "";
}

export type SetupRow = {
  key: string;
  side: Side;
  index: number;
  jersey: string;
  source: Team["players"][number];
  choice: RowChoice;
  /** Name used when a new athlete is created. */
  name: string;
  compatible: Compatible[];
  /** Same spelling as an existing record: creating another is a homonym. */
  homonym: boolean;
  blocked: string | null;
};
export type SetupPlan = {
  teams: [TeamChoice, TeamChoice];
  names: [string, string];
  registrations: [string | null, string | null];
  game: GameChoice;
  games: PdfSetupContext["games"];
  invertSides: boolean;
  rows: SetupRow[];
  problems: string[];
  counts: {
    games: number;
    teams: number;
    registrations: number;
    enrolled: number;
    people: number;
    linked: number;
    pending: number;
  };
};

export function planSetup(
  snapshot: PdfReviewSnapshot,
  doc: PdfReviewDocument,
  context: PdfSetupContext,
  edits: SetupEdits,
  gender: "masculino" | "feminino",
): SetupPlan {
  const { parsed } = snapshot.source,
    sex = gender === "feminino" ? "female" : "male",
    problems: string[] = [];
  const saved = context.games.find((g) => g.id === doc.gameId),
    savedSides = saved
      ? doc.invertSides
        ? [saved.awayRegistrationId, saved.homeRegistrationId]
        : [saved.homeRegistrationId, saved.awayRegistrationId]
      : null;
  const teams = parsed.teams.map(
      (team, i): TeamChoice =>
        edits.teams[i] ??
        (savedSides
          ? `registration:${savedSides[i]}`
          : suggestTeam(team, context)),
    ) as [TeamChoice, TeamChoice],
    registrations = teams.map((t) =>
      t.startsWith("registration:") ? t.slice(13) : null,
    ) as [string | null, string | null],
    names = teams.map((t, i) => {
      const found = context.teams.find((x) => t === `team:${x.id}`);
      return edits.names[i] ?? found?.name ?? parsed.teams[i].name;
    }) as [string, string];
  if (teams.some((t) => !t)) problems.push("Escolha as duas equipes.");
  else if (teams[0] !== "new" && teams[0] === teams[1])
    problems.push("As duas equipes do jogo precisam ser diferentes.");
  if (
    teams.some(
      (t, i) =>
        (t === "new" || t.startsWith("team:")) &&
        (!names[i].trim() || names[i].trim().length > 120),
    )
  )
    problems.push("Informe o nome das equipes que serão inscritas.");

  const games =
    registrations[0] && registrations[1]
      ? context.games.filter(
          (g) =>
            registrations.includes(g.homeRegistrationId) &&
            registrations.includes(g.awayRegistrationId) &&
            g.homeRegistrationId !== g.awayRegistrationId,
        )
      : [];
  const sameDay = games.filter((g) => g.date === edits.date),
    suggested: GameChoice =
      saved && games.includes(saved)
        ? `game:${saved.id}`
        : sameDay.length === 1
          ? `game:${sameDay[0].id}`
          : sameDay.length || games.some((g) => g.date === null)
            ? ""
            : "new",
    game =
      edits.game === "new" || games.some((g) => edits.game === `game:${g.id}`)
        ? edits.game!
        : suggested,
    existing = games.find((g) => game === `game:${g.id}`);
  if (!game && teams.every(Boolean))
    problems.push("Escolha o jogo de destino ou crie um novo.");
  if (game === "new" && !edits.date) problems.push("Informe a data do jogo.");

  const rows = parsed.teams.flatMap((team, side) =>
    team.players.map((source, index): SetupRow => {
      const key = rowKey(side, index),
        edit = edits.rows[key] ?? {},
        mapping = doc.mappings.find(
          (m) => m.sourceSide === side && m.sourceIndex === index,
        ),
        jersey = mapping?.jersey ?? source.jerseyNumber,
        registrationId = registrations[side];
      const elsewhere = (p: PdfSetupPerson) =>
        p.entry !== null && p.entry.registrationId !== registrationId;
      const usable = (p: PdfSetupPerson) => p.sex === sex && !elsewhere(p);
      const compatible = context.people
        .map((person) => ({
          person,
          score: nameCompatibility(source.name, person.name),
        }))
        .filter(
          (c) =>
            c.score >= COMPATIBLE &&
            // The other sex cannot play here and only adds noise.
            (c.person.sex === null || c.person.sex === sex),
        )
        .sort(
          (a, b) =>
            b.score - a.score ||
            Number(!!b.person.entry && !elsewhere(b.person)) -
              Number(!!a.person.entry && !elsewhere(a.person)) ||
            a.person.name.localeCompare(b.person.name, "pt-BR"),
        )
        .slice(0, 5);
      const linked = context.people.find(
          (p) =>
            mapping?.rosterEntryId && p.entry?.id === mapping.rosterEntryId,
        ),
        exact = compatible.filter((c) => c.score === 1),
        inRoster = compatible.filter(
          (c) =>
            usable(c.person) &&
            c.person.entry !== null &&
            c.person.entry.jersey === jersey,
        );
      let choice: RowChoice = "";
      if (linked && usable(linked)) choice = `person:${linked.id}`;
      else if (exact.length === 1 && usable(exact[0].person))
        choice = `person:${exact[0].person.id}`;
      // Same team, same jersey and a compatible name.
      else if (!exact.length && inRoster.length === 1)
        choice = `person:${inRoster[0].person.id}`;
      else if (!compatible.length && !/^\S\.?\s/u.test(source.name))
        choice = "new";
      if (edit.choice !== undefined) choice = edit.choice;
      const person = choice.startsWith("person:")
        ? context.people.find((p) => choice === `person:${p.id}`)
        : undefined;
      if (choice.startsWith("person:") && (!person || !usable(person)))
        choice = "";
      const name = edit.name ?? source.name;
      return {
        key,
        side: side as Side,
        index,
        jersey,
        source,
        choice,
        name,
        compatible,
        homonym: context.people.some(
          (p) => normalizePersonName(p.name) === normalizePersonName(name),
        ),
        blocked: null,
      };
    }),
  );
  const uses = new Map<string, number>();
  for (const r of rows)
    if (r.choice.startsWith("person:"))
      uses.set(r.choice, (uses.get(r.choice) ?? 0) + 1);
  for (const r of rows) {
    if ((uses.get(r.choice) ?? 0) > 1)
      r.blocked = "O mesmo atleta foi escolhido em duas linhas.";
    else if (!r.choice) r.blocked = "Escolha um cadastro ou crie um atleta.";
    else if (
      r.choice === "new" &&
      (r.name.trim().length > 120 || r.name.trim().split(/\s+/u).length < 2)
    )
      r.blocked = "Informe nome e sobrenome.";
    else if (r.choice === "new" && /^\S\.?\s/u.test(r.name.trim()))
      r.blocked = "O PDF abreviou o nome. Escreva o nome completo.";
  }
  const blocked = rows.filter((r) => r.blocked).length;
  if (blocked)
    problems.push(
      blocked === 1
        ? "Falta resolver 1 atleta."
        : `Falta resolver ${blocked} atletas.`,
    );
  const chosen = rows.flatMap((r) => {
    const person = context.people.find((p) => r.choice === `person:${p.id}`);
    return person ? [person] : [];
  });
  return {
    teams,
    names,
    registrations,
    game,
    games,
    invertSides: existing
      ? existing.homeRegistrationId === registrations[1]
      : false,
    rows,
    problems,
    counts: {
      games: game === "new" ? 1 : 0,
      teams: teams.filter((t) => t === "new").length,
      registrations: teams.filter((t) => t === "new" || t.startsWith("team:"))
        .length,
      enrolled: chosen.filter((p) => !p.entry).length,
      people: rows.filter((r) => r.choice === "new").length,
      linked: chosen.filter((p) => p.entry).length,
      pending: rows.filter((r) => r.choice === "skip").length,
    },
  };
}

/** Everything the confirmation creates, with ids fixed so a retry is safe. */
export function buildSetup(
  snapshot: PdfReviewSnapshot,
  doc: PdfReviewDocument,
  context: PdfSetupContext,
  edits: SetupEdits,
  plan: SetupPlan,
  gender: "masculino" | "feminino",
  reason: string,
  uuid: () => string = () => crypto.randomUUID(),
): SetupPdfReview {
  const base = () => ({ commandId: uuid(), expectedVersion: 0 }),
    command: SetupPdfReview = {
      teams: [],
      registrations: [],
      persons: [],
      entries: [],
      game: null,
      review: {
        commandId: uuid(),
        sourceId: snapshot.source.id,
        expectedVersion: snapshot.version,
        document: doc,
        reason,
      },
    };
  const registrationIds = plan.teams.map((choice, i) => {
    if (choice.startsWith("registration:")) return choice.slice(13);
    const teamId = choice === "new" ? uuid() : choice.slice(5),
      id = uuid(),
      name = plan.names[i].trim();
    if (choice === "new")
      command.teams.push({
        ...base(),
        team: {
          id: teamId,
          name,
          abbreviation:
            snapshot.source.parsed.teams[i].abbreviation.slice(0, 12) || null,
        },
      });
    command.registrations.push({
      ...base(),
      registration: { id, disputeId: doc.disputeId, teamId, name },
    });
    return id;
  });
  let gameId = plan.game.slice(5);
  if (plan.game === "new") {
    gameId = uuid();
    command.game = {
      ...base(),
      game: {
        id: gameId,
        disputeId: doc.disputeId,
        homeRegistrationId: registrationIds[0],
        awayRegistrationId: registrationIds[1],
        date: edits.date,
        time: edits.time || null,
        venue: edits.venue.trim() || null,
        number: edits.number.trim() || null,
        stageKind: edits.knockout ? "knockout" : "round_robin",
      },
    };
  }
  const taken = registrationIds.map(
    (id) =>
      new Set(
        context.people.flatMap((p) =>
          p.entry?.registrationId === id && p.entry.jersey !== null
            ? [p.entry.jersey]
            : [],
        ),
      ),
  );
  const entries = new Map<string, string>();
  for (const row of plan.rows) {
    if (row.choice === "skip" || !row.choice) continue;
    let personId = row.choice.slice(7);
    const person = context.people.find((p) => p.id === personId);
    if (person?.entry) {
      entries.set(row.key, person.entry.id);
      continue;
    }
    if (row.choice === "new") {
      personId = uuid();
      command.persons.push({
        ...base(),
        disputeId: doc.disputeId,
        confirmHomonym: row.homonym,
        person: {
          ...emptyPerson(personId),
          name: row.name.trim(),
          athlete: {
            sex: gender === "feminino" ? "female" : "male",
            birthDate: null,
            federationRegistration: null,
          },
        },
      });
    }
    const id = uuid(),
      free = !taken[row.side].has(row.jersey);
    taken[row.side].add(row.jersey);
    command.entries.push({
      ...base(),
      entry: {
        id,
        registrationId: registrationIds[row.side],
        personId,
        // The game keeps the PDF jersey even when the roster number is taken.
        jersey: free ? row.jersey : null,
        active: true,
      },
    });
    entries.set(row.key, id);
  }
  command.review.document = {
    ...doc,
    gameId,
    invertSides: plan.invertSides,
    mappings: doc.mappings.map((m) => ({
      ...m,
      rosterEntryId: entries.get(rowKey(m.sourceSide, m.sourceIndex)) ?? null,
    })),
  };
  return command;
}

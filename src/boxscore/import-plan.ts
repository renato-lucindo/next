import type { GameSnapshot } from "../games/contract";
import type { StaffSnapshot } from "../people/staff-contract";
import { preparePdfFacts } from "../publication/pdf-authority";
import type { ConfirmPdf } from "../publication/pdf-confirmation";
import {
  publicPdfGameSchema,
  type PublicPdfGame,
  type PublicResult,
} from "../publication/pdf-contract";
import type { PdfSetupContext, SetupPdfReview } from "./setup-contract";
import { rowKey } from "./setup-plan";
import {
  sourceMarkers,
  type PdfReviewDocument,
  type PdfReviewSnapshot,
} from "./source-contract";

type Parsed = PdfReviewSnapshot["source"]["parsed"];
type Side = 0 | 1;
export type LineupRow = { played: boolean; starter: boolean };
/** "unknown" is the PDF leaving the coach blank; otherwise the id of a staff entry. */
export type CoachChoice = "unknown" | "captain" | (string & {});
export type Lineup = {
  rows: Record<string, LineupRow>;
  captains: [string, string];
  staff: [Bench, Bench];
};
export type Bench = { coach: CoachChoice; assistant: string };
const sides = [0, 1] as const;

/** Who played, started and captained, as printed. A published result wins over the PDF. */
export function initialLineup(
  parsed: Parsed,
  doc: PdfReviewDocument,
  published: PublicResult | null = null,
  staff: StaffSnapshot[] = [],
): Lineup {
  const previous = published?.source.kind === "pdf" ? published : null,
    lineup: Lineup = {
      rows: {},
      captains: ["", ""],
      staff: [
        { coach: "unknown", assistant: "" },
        { coach: "unknown", assistant: "" },
      ],
    };
  for (const side of sides) {
    const target = (side === 0) !== doc.invertSides ? "home" : "away",
      bench = previous?.staff[target];
    parsed.teams[side].players.forEach((p, index) => {
      const key = rowKey(side, index),
        jersey =
          doc.mappings.find(
            (m) => m.sourceSide === side && m.sourceIndex === index,
          )?.jersey ?? p.jerseyNumber,
        old = previous?.facts.players.find(
          (q) => q.side === target && q.jersey === jersey,
        ),
        markers = sourceMarkers(parsed, p);
      lineup.rows[key] = {
        played: old?.played ?? markers.participation === "played",
        starter: old?.starter ?? markers.starter === true,
      };
      if (old?.captain ?? markers.captain) lineup.captains[side] = key;
    });
    if (bench?.captainIsCoach) lineup.staff[side].coach = "captain";
    else if (bench?.coach) {
      const entry = (role: "head" | "assistant", id?: string | null) =>
        staff.find((s) => s.role === role && s.personId === id)?.id;
      lineup.staff[side] = {
        coach: entry("head", bench.coach.id) ?? "unknown",
        assistant: entry("assistant", bench.assistant?.id) ?? "",
      };
    }
  }
  return lineup;
}

export function lineupProblems(
  parsed: Parsed,
  lineup: Lineup,
  side: Side,
): string[] {
  const team = parsed.teams[side],
    rows = team.players.map((_, i) => lineup.rows[rowKey(side, i)]),
    starters = rows.filter((r) => r.starter).length;
  return [
    ...(starters === 5
      ? []
      : [`${team.name}: marque 5 titulares (${starters} agora).`]),
    ...(lineup.captains[side] ? [] : [`${team.name}: escolha o capitão.`]),
    ...(team.players.some(
      (p, i) =>
        !rows[i].played &&
        (rows[i].starter ||
          sourceMarkers(parsed, p).participation === "played"),
    )
      ? [`${team.name}: quem tem estatísticas no PDF precisa ter jogado.`]
      : []),
  ];
}

/** Everything the PDF informs is used; nothing has to be picked field by field. */
function authority(parsed: Parsed) {
  const has = (value: boolean) =>
    value ? ("pdf" as const) : ("none" as const);
  return {
    scorePoints: "pdf" as const,
    periodScores: has(parsed.teams.every((t) => t.periodScores !== null)),
    playerAdvanced: "pdf" as const,
    foulsReceived: has(
      parsed.teams.every((t) =>
        t.players.every((p) => p.foulsReceived !== null),
      ),
    ),
    teamAdvanced: has(parsed.teams.every((t) => !!t.teamStatistics)),
    gameAdvanced: has(!!parsed.gameStatistics),
  };
}

export function buildConfirmation(input: {
  snapshot: PdfReviewSnapshot;
  setup: SetupPdfReview;
  lineup: Lineup;
  /** Null when the confirmation also creates the game. */
  game: GameSnapshot | null;
  publicationVersion: number;
  reason: string;
  uuid?: () => string;
}): ConfirmPdf {
  const { snapshot, setup, lineup, game } = input,
    { parsed } = snapshot.source,
    { document } = setup.review,
    number = game ? game.number : (setup.game?.game.number ?? null);
  const bench = (side: Side) => {
    const { coach, assistant } = lineup.staff[side];
    if (coach === "unknown")
      return {
        coachStaffEntryId: null,
        assistantStaffEntryId: null,
        coachUnknown: true,
      };
    return {
      coachStaffEntryId: coach === "captain" ? null : coach,
      assistantStaffEntryId: coach === "captain" ? null : assistant || null,
    };
  };
  return {
    setup,
    publication: {
      requestId: (input.uuid ?? (() => crypto.randomUUID()))(),
      gameId: document.gameId!,
      gameVersion: game?.version ?? 1,
      basePublicationVersion: input.publicationVersion,
      source: {
        kind: "pdf",
        sourceId: snapshot.source.id,
        sourceVersion: 2,
        reviewVersion: snapshot.version + 1,
      },
      supplement: {
        rows: document.mappings.map((m) => {
          const key = rowKey(m.sourceSide, m.sourceIndex);
          return {
            sourceSide: m.sourceSide,
            sourceIndex: m.sourceIndex,
            ...lineup.rows[key],
            captain: lineup.captains[m.sourceSide] === key,
          };
        }),
        staff: {
          home: bench(document.invertSides ? 1 : 0),
          away: bench(document.invertSides ? 0 : 1),
        },
      },
      authority: authority(parsed),
      sheetVersion: null,
      reason: input.reason,
      // The preview shows both numbers; confirming it is the decision.
      acceptDivergence:
        parsed.gameNumber !== null &&
        number !== null &&
        parsed.gameNumber !== number,
    },
  };
}

const placeholder = "00000000-0000-4000-8000-000000000000";
/** The public page of this game before it exists, from the same facts the server publishes. */
export function previewGame(
  { setup, publication }: ConfirmPdf,
  input: {
    snapshot: PdfReviewSnapshot;
    context: PdfSetupContext;
    game: GameSnapshot | null;
    staff: StaffSnapshot[];
    gender: "masculino" | "feminino";
    label: string;
  },
): PublicPdfGame {
  const { snapshot, context, game } = input,
    { parsed } = snapshot.source,
    { document } = setup.review,
    created = setup.game?.game;
  const facts = preparePdfFacts(
    {
      ...snapshot,
      document,
      version: publication.source.reviewVersion,
      savedAt: snapshot.savedAt ?? snapshot.source.savedAt,
    },
    publication.supplement,
    publication.authority,
  );
  const person = (entryId: string) => {
    const personId = setup.entries.find((e) => e.entry.id === entryId)?.entry
        .personId,
      known = context.people.find((p) =>
        personId ? p.id === personId : p.entry?.id === entryId,
      ),
      added = setup.persons.find((p) => p.person.id === personId)?.person;
    return {
      id: known?.id ?? added!.id,
      name: known?.name ?? added!.name,
      nickname: known?.nickname ?? null,
    };
  };
  const registration = (side: "home" | "away") => {
    const id = game
        ? game[side].id
        : side === "home"
          ? created!.homeRegistrationId
          : created!.awayRegistrationId,
      known = context.registrations.find((r) => r.id === id),
      added = setup.registrations.find(
        (r) => r.registration.id === id,
      )?.registration;
    if (known)
      return {
        registrationId: id,
        name: known.name,
        team: {
          id: known.teamId,
          name: known.teamName,
          abbreviation: known.abbreviation,
        },
      };
    const team =
      context.teams.find((t) => t.id === added!.teamId) ??
      setup.teams.find((t) => t.team.id === added!.teamId)!.team;
    return {
      registrationId: id,
      name: added!.name,
      team: { id: team.id, name: team.name, abbreviation: team.abbreviation },
    };
  };
  const home = registration("home"),
    away = registration("away"),
    players = facts.players.map((p) => ({
      person: person(p.rosterEntryId),
      registrationId: (p.side === "home" ? home : away).registrationId,
      side: p.side,
      jersey: p.jersey,
      played: p.played,
      starter: p.starter,
      captain: p.captain,
      points: p.points,
      two: p.two,
      three: p.three,
      free: p.free,
      advanced: p.advanced,
      foulsReceived: p.foulsReceived,
    }));
  const bench = (side: "home" | "away") => {
    const s = facts.staff[side],
      captain = players.find((p) => p.side === side && p.captain)!.person,
      own = (id: string | null) => {
        const found = input.staff.find((x) => x.id === id)?.person;
        return found
          ? { id: found.id, name: found.name, nickname: found.nickname }
          : null;
      },
      captainIsCoach = !s.coachStaffEntryId && !s.coachUnknown;
    return {
      captain,
      coach: captainIsCoach ? captain : own(s.coachStaffEntryId),
      assistant: own(s.assistantStaffEntryId),
      captainIsCoach,
    };
  };
  const kind = (o: unknown) =>
    o
      ? { kind: "pdf" as const, version: publication.source.reviewVersion }
      : null;
  return publicPdfGameSchema.parse({
    id: publication.gameId,
    disputeId: document.disputeId,
    version: publication.basePublicationVersion + 1,
    publishedAt: snapshot.source.savedAt,
    gameVersion: publication.gameVersion + 1,
    context: {
      championshipId: placeholder,
      name: "Prévia",
      seasonId: placeholder,
      year: 1,
      gender: input.gender,
      category: input.label.slice(0, 80) || "Prévia",
      division: null,
    },
    game: {
      date: game ? game.date : created!.date,
      time: game ? game.time : created!.time,
      timeZone: "America/Sao_Paulo",
      venue: game ? game.venue : created!.venue,
      number: game ? game.number : created!.number,
      home,
      away,
    },
    source: {
      kind: "pdf",
      version: publication.source.reviewVersion,
      format: parsed.format,
      parserVersion: parsed.parserVersion,
    },
    staff: { home: bench("home"), away: bench("away") },
    facts: {
      teams: facts.teams,
      players,
      gameAdvanced: facts.gameAdvanced,
      origins: Object.fromEntries(
        Object.entries(facts.origins).map(([k, v]) => [k, kind(v)]),
      ),
    },
  });
}

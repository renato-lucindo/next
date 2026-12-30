import type { CompetitionSetup } from "./format";
import { createDefaultDefinition } from "./defaults";
import {
  regulationDefinitionSchema,
  type previewRegulationDefinition,
  type RegulationDefinition,
} from "./persistence-contract";
import { resolveQualifications } from "./qualifications";
import { outcomeWinner } from "./outcome";
import type { seriesFormatSchema } from "./series";
import type { z } from "zod";
import {
  groupLetter,
  knockoutPhaseNames,
  planPhases,
  type Match,
  type PlannedPhase,
  type Side,
  type Slot,
} from "./phases";

type SeriesFormat = z.infer<typeof seriesFormatSchema>;
type Series = RegulationDefinition["series"][number];
type Reference = Series["home"];
type Preview = ReturnType<typeof previewRegulationDefinition>;
export type FormatGame = {
  id: string;
  homeRegistrationId: string;
  awayRegistrationId: string;
  stageKind?: "round_robin" | "knockout";
  date?: string | null;
  number?: string | null;
};
export const seriesLengths = {
  single: 1,
  two_leg: 2,
  best_of_3: 3,
  best_of_5: 5,
  best_of_7: 7,
};
/** Phases converted from the first formats keep their identifiers. */
export const convertedPhases = { groups: "grupos-1", knockout: "mata-1" };

/** Stable within each dispute. One SHA-256 namespace, disjoint 16-bit local identifiers. */
export async function formatIdentifiers(disputeId: string, phaseId = "") {
  const converted =
      !phaseId || Object.values(convertedPhases).includes(phaseId),
    digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        `competition-format-v1:${disputeId}${converted ? "" : `:${phaseId}`}`,
      ),
    );
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return (n: number) =>
    `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 28)}${n.toString(16).padStart(4, "0")}`;
}
const local = {
  phase: 1,
  qualified: 2,
  rest: 3,
  group: 100,
  round: 1000,
  thirdPlace: 9000,
  upper: 11000,
  lower: 12000,
  final: 13000,
};
const pairKey = (g: {
  homeRegistrationId: string;
  awayRegistrationId: string;
}) => [g.homeRegistrationId, g.awayRegistrationId].sort().join(":");
/** Order of play as registered: games without a date come last. */
function inOrder<T extends FormatGame>(games: T[]) {
  const text = (g: T) => `${g.date ?? "9999-12-31"}`;
  return games
    .map((game, index) => ({ game, index }))
    .sort(
      (a, b) =>
        text(a.game).localeCompare(text(b.game)) ||
        (a.game.number ?? "").localeCompare(b.game.number ?? "", "pt-BR", {
          numeric: true,
        }) ||
        a.index - b.index,
    )
    .map(({ game }) => game);
}

/**
 * Turns the phases into the structure the calculation reads. Teams of later
 * phases, and the games of each confrontation, depend on results: `evaluate`
 * calculates what is known so far, until nothing else can be filled in.
 */
export async function buildPhaseDefinition(
  disputeId: string,
  setup: CompetitionSetup,
  context: { registrationIds: string[]; games: FormatGame[] },
  evaluate?: (definition: RegulationDefinition) => Preview,
) {
  const plan = planPhases(setup.phases!, context.registrationIds),
    active = plan.phases.filter((p) => !p.invalid),
    ids = new Map(
      await Promise.all(
        active.map(
          async (p) =>
            [
              p.phase.id,
              await formatIdentifiers(disputeId, p.phase.id),
            ] as const,
        ),
      ),
    ),
    uid = (phase: string, n: number) => ids.get(phase)!(n),
    warnings: string[] = [],
    games = inOrder(context.games),
    assignments = new Map(setup.assignments.map((a) => [a.gameId, a]));
  if (plan.unplaced.length)
    warnings.push(
      `${plan.unplaced.length} equipe(s) fora da primeira fase. Os resultados continuam disponíveis.`,
    );
  for (const p of plan.phases)
    if (p.invalid)
      warnings.push(`${p.name}: ${p.problem?.title ?? "sem equipes"}.`);

  const slotReference = (slot: Slot): Reference => {
    if (slot.kind === "team")
      return { kind: "registration", registrationId: slot.id };
    if (slot.kind === "place")
      return {
        kind: "qualification_rank",
        poolId: uid(slot.phase, local[slot.who]),
        position: slot.position,
      };
    if (slot.kind === "rank")
      return {
        kind: "group_rank",
        phaseId: uid(slot.phase, local.phase),
        groupId: uid(slot.phase, local.group + slot.group),
        position: slot.position,
      };
    return {
      kind: slot.kind === "winner" ? "series_winner" : "series_loser",
      seriesId: uid(slot.phase, Number(slot.match)),
    };
  };
  const sideReference = (phase: string, side: NonNullable<Side>): Reference =>
    "from" in side
      ? { kind: "series_winner", seriesId: uid(phase, side.from.key) }
      : "lost" in side
        ? { kind: "series_loser", seriesId: uid(phase, side.lost.key) }
        : slotReference(side);

  const knockoutPhases: RegulationDefinition["knockoutPhases"] = [],
    series: Omit<Series, "games">[] = [],
    brackets = active.filter((p) => p.bracket),
    isMain = (p: PlannedPhase) => brackets.length === 1 && !p.phase.name;
  for (const p of brackets) {
    const { id } = p.phase,
      titled = (name: string) =>
        isMain(p) || p.name === name ? name : `${p.name} · ${name}`,
      add = (
        phaseId: string,
        match: { key: number; home: Reference; away: Reference },
        name: string,
        format: SeriesFormat,
      ) => {
        const seriesId = uid(id, match.key),
          manual = setup.manualEntrants[seriesId],
          fixed = (
            registrationId: string | null | undefined,
            automatic: Reference,
          ): Reference =>
            registrationId
              ? { kind: "registration", registrationId }
              : automatic;
        series.push({
          id: seriesId,
          phaseId,
          name,
          format,
          home: fixed(manual?.home, match.home),
          away: fixed(manual?.away, match.away),
        });
      },
      resolved = (m: Match) => ({
        key: m.key,
        home: sideReference(id, m.home),
        away: sideReference(id, m.away),
      });
    if (p.bracket!.kind === "double") {
      const bracket = p.bracket!,
        format = p.phase.formats.bracket ?? "single",
        lane = (rounds: typeof bracket.upper, first: number, section: string) =>
          rounds.forEach((round, i) => {
            const phaseId = uid(id, first + i),
              name = titled(`${section} · ${round.name}`);
            knockoutPhases.push({
              id: phaseId,
              name,
              section: titled(section),
            });
            round.matches.forEach((m, n) =>
              add(
                phaseId,
                resolved(m),
                round.matches.length > 1 ? `${name} · ${n + 1}` : name,
                format,
              ),
            );
          });
      lane(bracket.upper, local.upper, "Chave superior");
      const final = uid(id, local.final);
      knockoutPhases.push({
        id: final,
        name: titled("Final"),
        section: titled("Chave superior"),
      });
      add(
        final,
        resolved(bracket.final),
        titled("Final"),
        p.phase.formats.final ?? "single",
      );
      lane(bracket.lower, local.lower, "Chave inferior");
      continue;
    }
    const bracket = p.bracket!,
      section = brackets.length > 1 ? { section: p.name } : {};
    bracket.rounds.forEach((round, i) => {
      const { count } = round,
        phaseId = uid(id, local.round + count),
        name = titled(knockoutPhaseNames[count]);
      if (count === 2 && p.phase.thirdPlace) {
        const third = uid(id, local.thirdPlace),
          [home, away] = bracket.rounds[i - 1].matches.map((lost) =>
            sideReference(id, { lost }),
          ),
          title = titled("Disputa de 3º lugar");
        knockoutPhases.push({ id: third, name: title, ...section });
        add(third, { key: local.thirdPlace, home, away }, title, "single");
      }
      knockoutPhases.push({ id: phaseId, name, ...section });
      round.matches.forEach((m) =>
        add(
          phaseId,
          resolved(m),
          count === 2 ? name : `${name} ${(m.key % 100) + 1}`,
          p.phase.formats[String(count) as "2"] ?? "single",
        ),
      );
    });
  }
  const groupPhases = active.filter((p) => p.groups.length),
    leaves = (p: PlannedPhase) => plan.used(p.phase.id, "rest"),
    pools = groupPhases.flatMap((p) => {
      const count = p.outputs.qualified.length;
      if (!count) return [];
      const { manualOrder } = p.phase,
        pool = {
          phaseId: uid(p.phase.id, local.phase),
          directPerGroup: p.phase.advance,
          extras:
            p.phase.type === "groups" && p.phase.best
              ? [{ position: p.phase.advance + 1, count: p.phase.best }]
              : [],
          comparison: setup.comparison,
          ...(manualOrder?.length ? { manualOrder } : {}),
        };
      return [
        { ...pool, id: uid(p.phase.id, local.qualified), size: count },
        ...(leaves(p)
          ? [
              {
                ...pool,
                id: uid(p.phase.id, local.rest),
                size: count,
                rest: true as const,
              },
            ]
          : []),
      ];
    }),
    title = titleOf(active, uid);

  type Filled = {
    members: Map<string, string[][]>;
    slots: Map<string, { gameId: string; slot: number }[]>;
  };
  const isLater = (p: PlannedPhase) => p.phase.source !== null,
    empty = (p: PlannedPhase) => p.groups.map(() => [] as string[]);
  const explicit = new Map<string, { gameId: string; slot: number }[]>();
  for (const s of series) {
    const own: { gameId: string; slot: number }[] = [];
    for (const a of setup.assignments) {
      if (a.kind !== "series" || a.seriesId !== s.id) continue;
      if (
        a.slot > seriesLengths[s.format] ||
        own.some((g) => g.slot === a.slot)
      ) {
        warnings.push(
          "Há atribuições fora do formato da série; os jogos permanecem disponíveis.",
        );
        continue;
      }
      own.push({ gameId: a.gameId, slot: a.slot });
    }
    explicit.set(s.id, own);
  }
  function build(filled: Filled) {
    const assigned = new Set<string>(),
      phases = groupPhases.map((p) => {
        const members = filled.members.get(p.phase.id)!;
        return {
          plan: p,
          definition: {
            phaseId: uid(p.phase.id, local.phase),
            name: p.name,
            rules: { ...setup.rules, turns: p.phase.turns },
            groups: members.map((registrationIds, i) => ({
              id: uid(p.phase.id, local.group + i),
              name:
                p.phase.type === "groups"
                  ? `Grupo ${groupLetter(i)}`
                  : groupPhases.length > 1
                    ? p.name
                    : "Grupo único",
              registrationIds,
              gameIds: [] as string[],
            })),
          },
          // How many games each pair already has in this phase.
          pairs: new Map<string, number>(),
        };
      }),
      repeated = groupPhases.length > 1;
    for (const game of games) {
      const assignment = assignments.get(game.id);
      if (assignment?.kind === "unassigned" || assignment?.kind === "series")
        continue;
      if (!assignment && game.stageKind === "knockout") continue;
      const pair = pairKey(game),
        candidates = phases.flatMap((p) =>
          p.definition.groups
            .filter(
              (g) =>
                (assignment?.kind !== "group" || assignment.groupId === g.id) &&
                g.registrationIds.includes(game.homeRegistrationId) &&
                g.registrationIds.includes(game.awayRegistrationId),
            )
            .map((group) => ({ ...p, group })),
        ),
        // Teams that meet again in a later phase: each phase takes its turns.
        target = candidates.find(
          (c) =>
            assignment?.kind === "group" ||
            !repeated ||
            (c.pairs.get(pair) ?? 0) < c.plan.phase.turns,
        );
      if (!target) continue;
      target.pairs.set(pair, (target.pairs.get(pair) ?? 0) + 1);
      target.group.gameIds.push(game.id);
      assigned.add(game.id);
    }
    const current = series.map((s) => {
      const own = filled.slots.get(s.id) ?? explicit.get(s.id)!;
      own.forEach((g) => assigned.add(g.gameId));
      return { ...s, games: own };
    });
    const members = new Map(
        phases.flatMap(({ definition: d }) =>
          d.groups.map((g) => [`${d.phaseId}:${g.id}`, g.registrationIds]),
        ),
      ),
      // A decision waits for its group: later phases start without teams.
      tieDecisions = setup.tieDecisions.filter((d) => {
        const group = members.get(`${d.phaseId}:${d.groupId}`);
        return !!group && d.order.every((id) => group.includes(id));
      });
    const definition: RegulationDefinition = {
      ...createDefaultDefinition(),
      registrationIds: [...context.registrationIds],
      occurrenceRules: setup.occurrenceRules,
      tieDecisions,
      tieNotes: setup.tieNotes.filter((n) =>
        tieDecisions.some((d) => d.id === n.id),
      ),
      groupPhases: phases.map((p) => p.definition),
      knockoutPhases,
      series: current,
      ...(pools.length ? { qualificationPools: pools } : {}),
      ...(title ? { title } : {}),
    };
    return {
      definition: regulationDefinitionSchema.parse(definition),
      organizationPendingGameIds: context.games
        .filter((g) => !assigned.has(g.id))
        .map((g) => g.id),
    };
  }
  function fill(preview: Preview): Filled {
    const groups = new Map(
        preview.groupPhases.map((p) => [p.phaseId, p.groups]),
      ),
      nodes = new Map(preview.series.map((s) => [s.id, s])),
      results = new Map(
        pools.map((pool) => [
          pool.id,
          resolveQualifications(
            pool,
            groups.get(pool.phaseId) ?? [],
            context.registrationIds,
          ).registrationIds,
        ]),
      ),
      teamOf = (slot: Slot): string | null => {
        if (slot.kind === "team") return slot.id;
        if (slot.kind === "place")
          return (
            results.get(uid(slot.phase, local[slot.who]))?.[
              slot.position - 1
            ] ?? null
          );
        if (slot.kind === "rank") {
          const group = groups
              .get(uid(slot.phase, local.phase))
              ?.find(
                (g) => g.groupId === uid(slot.phase, local.group + slot.group),
              ),
            row = group?.standings.rows[slot.position - 1];
          return group?.qualificationReady !== false &&
            !group?.pendingGameIds.length &&
            row?.position === slot.position &&
            !row.tied
            ? row.registrationId
            : null;
        }
        const node = nodes.get(uid(slot.phase, Number(slot.match))),
          winner =
            node?.status === "complete"
              ? node.result?.winnerRegistrationId
              : null;
        if (!node || !winner) return null;
        return slot.kind === "winner"
          ? winner
          : winner === node.home.registrationId
            ? node.away.registrationId
            : node.home.registrationId;
      };
    const members = new Map(
      groupPhases.map((p) => {
        const teams = p.groups.map((g) => g.map(teamOf));
        return [
          p.phase.id,
          // The groups are drawn from the final order: all or nothing.
          teams.flat().every((id) => id !== null)
            ? (teams as string[][])
            : empty(p),
        ];
      }),
    );
    const outcomes = new Map(preview.games.map((g) => [g.gameId, g])),
      winnerOf = (gameId: string) => {
        const g = outcomes.get(gameId);
        return g?.outcome
          ? outcomeWinner({
              gameId,
              disputeId,
              homeRegistrationId: g.homeRegistrationId,
              awayRegistrationId: g.awayRegistrationId,
              outcome: g.outcome,
            })
          : null;
      },
      free = new Map<string, FormatGame[]>();
    for (const game of games)
      if (game.stageKind === "knockout" && !assignments.has(game.id)) {
        const pair = pairKey(game);
        free.set(pair, [...(free.get(pair) ?? []), game]);
      }
    const slots: Filled["slots"] = new Map();
    for (const s of series) {
      const own = [...explicit.get(s.id)!],
        node = nodes.get(s.id)!,
        home = node.home.registrationId,
        away = node.away.registrationId;
      if (home && away && home !== away) {
        const available =
            free.get(
              pairKey({ homeRegistrationId: home, awayRegistrationId: away }),
            ) ?? [],
          needed = s.format.startsWith("best_of_")
            ? (seriesLengths[s.format] + 1) / 2
            : Infinity,
          decided = () =>
            [home, away].some(
              (team) =>
                own.filter((g) => winnerOf(g.gameId) === team).length >= needed,
            );
        for (let slot = 1; slot <= seriesLengths[s.format]; slot++) {
          if (!available.length || decided()) break;
          if (!own.some((g) => g.slot === slot))
            own.push({ gameId: available.shift()!.id, slot });
        }
      }
      slots.set(s.id, own);
    }
    return { members, slots };
  }
  let filled: Filled = {
      members: new Map(
        groupPhases.map((p) => [
          p.phase.id,
          isLater(p)
            ? empty(p)
            : p.groups.map((g) =>
                g.flatMap((slot) => (slot.kind === "team" ? [slot.id] : [])),
              ),
        ]),
      ),
      slots: explicit,
    },
    built = build(filled);
  if (evaluate && (series.length || groupPhases.some(isLater))) {
    const signature = (v: Filled) =>
      JSON.stringify([[...v.members], [...v.slots]]);
    // Each turn fills at least one phase or round, so it always settles.
    for (let turn = 0; turn < 64; turn++) {
      const next = fill(evaluate(built.definition));
      if (signature(next) === signature(filled)) break;
      filled = next;
      built = build(filled);
    }
  }
  return { ...built, warnings: [...new Set(warnings)] };
}
/** Where the champion comes from, when the phases reach the end. */
function titleOf(
  active: PlannedPhase[],
  uid: (phase: string, n: number) => string,
): RegulationDefinition["title"] {
  const last = active.find(
    (p) =>
      p.offset === 0 &&
      !p.outputs.qualified.length &&
      !p.outputs.winners.length,
  );
  if (!last) return undefined;
  const { id } = last.phase;
  if (!last.bracket)
    return last.groups.length === 1
      ? {
          kind: "group",
          phaseId: uid(id, local.phase),
          groupId: uid(id, local.group),
        }
      : undefined;
  return last.bracket.kind === "double"
    ? {
        kind: "series",
        finalSeriesId: uid(id, last.bracket.final.key),
        bronzeSeriesId: null,
      }
    : {
        kind: "series",
        finalSeriesId: uid(id, last.bracket.rounds.at(-1)!.matches[0].key),
        bronzeSeriesId: last.phase.thirdPlace
          ? uid(id, local.thirdPlace)
          : null,
      };
}

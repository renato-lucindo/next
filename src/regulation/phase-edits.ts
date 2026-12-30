import type { CompetitionSetup } from "./format";
import { convertedPhases } from "./phase-definition";
import {
  availableSources,
  distribute,
  minimumTeams,
  newPhase,
  planPhases,
  type Phase,
  type PhasePlan,
  type PhaseSource,
} from "./phases";

/** Every edit returns a new list; the caller applies the limits of the format. */
type Source = Phase["source"];
export const newPhaseId = () => `f-${crypto.randomUUID().slice(0, 8)}`;
export const applied = (plan: PhasePlan) =>
  structuredClone(plan.phases.map((p) => p.phase));
const defaultGroups = (count: number) =>
  Math.max(2, Math.min(3, Math.floor(count / 4)));

/** Reads groups row by row, back and forth: the order that formed them. */
export function teamOrder(phase: Phase | undefined, registrationIds: string[]) {
  if (!phase?.teams) return [...registrationIds];
  if (phase.type !== "groups") return phase.teams.flat();
  const rows = Math.max(0, ...phase.teams.map((g) => g.length));
  return Array.from({ length: rows }, (_, row) => {
    const line = phase.teams!.map((g) => g[row]);
    return (row % 2 ? line.reverse() : line).filter((id) => id !== undefined);
  }).flat();
}
function placeTeams(phase: Phase, order: string[]) {
  phase.teams =
    phase.type === "league"
      ? null
      : phase.type === "groups"
        ? distribute(order, phase.groups)
        : [order];
}
export function addPhase(
  phases: Phase[],
  type: Phase["type"],
  source: Source,
  registrationIds: string[],
  options: Partial<Phase> = {},
) {
  const count = source
      ? (planPhases(phases, registrationIds).byId.get(source.phase)?.outputs[
          source.who
        ].length ?? 0)
      : registrationIds.length,
    phase = newPhase(newPhaseId(), type, source, {
      groups: defaultGroups(count),
      ...options,
    });
  if (!source) placeTeams(phase, registrationIds);
  return { phases: [...phases, phase], id: phase.id };
}
/** The phases fed by this one have nobody left to play them. */
export function removePhase(phases: Phase[], id: string): Phase[] {
  const gone = new Set([id]);
  for (const p of phases)
    if (p.source && gone.has(p.source.phase)) gone.add(p.id);
  return phases.filter((p) => !gone.has(p.id));
}
export function setGroups(
  phases: Phase[],
  id: string,
  groups: number,
  registrationIds: string[],
) {
  return phases.map((p) => {
    if (p.id !== id) return p;
    const next = { ...p, groups };
    if (!p.source) placeTeams(next, teamOrder(p, registrationIds));
    return next;
  });
}
/** Why a phase cannot change to this type now; null when it can. */
export function typeRefusal(plan: PhasePlan, id: string, type: Phase["type"]) {
  const followed = plan.phases.some((p) => p.phase.source?.phase === id),
    total = plan.byId.get(id)!.entrants.length;
  if (followed && type === "double")
    return "A dupla eliminação termina com o campeão. Exclua antes a fase seguinte.";
  if (followed && type === "knockout" && total < 3)
    return "Com 2 equipes, o mata-mata já é a final. Exclua antes a fase seguinte.";
  return null;
}
export function changeType(
  plan: PhasePlan,
  id: string,
  type: Phase["type"],
  registrationIds: string[],
) {
  const total = plan.byId.get(id)!.entrants.length,
    followed = plan.phases.some((p) => p.phase.source?.phase === id),
    main = (who: PhaseSource) => who === "qualified" || who === "winners";
  return applied(plan).map((p) => {
    if (p.source?.phase === id) {
      const who: PhaseSource =
        type === "knockout"
          ? main(p.source.who)
            ? "winners"
            : "losers"
          : main(p.source.who)
            ? "qualified"
            : "rest";
      return { ...p, source: { phase: id, who } };
    }
    if (p.id !== id) return p;
    const next = newPhase(id, type, p.source, {
      name: p.name,
      groups: defaultGroups(total),
      ...(followed && type === "knockout" ? { until: 1 } : {}),
      ...(followed && type === "league"
        ? { advance: Math.min(8, Math.max(2, total - 2)) }
        : {}),
    });
    if (!p.source) placeTeams(next, teamOrder(p, registrationIds));
    return next;
  });
}
export function swapTeams(phases: Phase[], a: string, b: string) {
  const other: Record<string, string> = { [a]: b, [b]: a };
  return phases.map((p) => ({
    ...p,
    teams: p.teams?.map((g) => g.map((id) => other[id] ?? id)) ?? null,
  }));
}
export function drawTeams(phases: Phase[], order: string[]) {
  return phases.map((p, i) => {
    if (i || p.type === "league") return p;
    const next = { ...p };
    placeTeams(next, order);
    return next;
  });
}
/** Teams registered after the format was made. */
export function includeTeams(phases: Phase[], ids: string[]) {
  return phases.map((p, i) => {
    if (i || !p.teams) return p;
    const teams = p.teams.map((g) => [...g]);
    for (const id of ids)
      teams.reduce((a, b) => (b.length < a.length ? b : a)).push(id);
    return { ...p, teams };
  });
}
export function shuffled<T>(items: T[]) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
/** The teams still in contention first; then the ones out of it. */
export function suggestedSource(plan: PhasePlan) {
  const sources = availableSources(plan);
  return (
    sources
      .filter((s) => s.who === "qualified" || s.who === "winners")
      .at(-1) ??
    sources.at(-1) ??
    null
  );
}
/**
 * A league that ends by itself has nobody to send to a next phase: suggests how
 * many should go on. Null when the last phase already uses every team.
 */
export function advanceSuggestion(plan: PhasePlan) {
  const last = plan.phases.at(-1);
  if (!last || last.phase.type !== "league" || last.offset || last.invalid)
    return null;
  const total = last.entrants.length;
  return last.phase.advance || total < 3
    ? null
    : { id: last.phase.id, count: total > 8 ? 8 : total > 4 ? 4 : 2 };
}

type ModelPhase = {
  type: Phase["type"];
  from?: number;
  who?: PhaseSource;
  options?: Partial<Phase>;
};
export const phaseModels: { name: string; phases: ModelPhase[] }[] = [
  {
    name: "Pontos corridos",
    phases: [{ type: "league", options: { turns: 2 } }],
  },
  {
    name: "Classificatória e playoffs",
    phases: [
      { type: "league", options: { advance: 8 } },
      { type: "knockout", from: 0, who: "qualified" },
    ],
  },
  {
    name: "Grupos e mata-mata",
    phases: [
      { type: "groups", options: { groups: 3, advance: 2, best: 2 } },
      { type: "knockout", from: 0, who: "qualified" },
    ],
  },
  {
    name: "Duas fases de grupos e final",
    phases: [
      { type: "groups", options: { groups: 4, advance: 2 } },
      {
        type: "groups",
        from: 0,
        who: "qualified",
        options: { groups: 2, advance: 2 },
      },
      {
        type: "knockout",
        from: 1,
        who: "qualified",
        options: { crossed: true },
      },
    ],
  },
  {
    name: "Grupos e quadrangular final",
    phases: [
      { type: "groups", options: { groups: 2, advance: 2 } },
      { type: "league", from: 0, who: "qualified" },
    ],
  },
  {
    name: "Série Ouro e Série Prata",
    phases: [
      { type: "league", options: { advance: 8 } },
      { type: "knockout", from: 0, who: "qualified", options: { until: 1 } },
      {
        type: "league",
        from: 1,
        who: "winners",
        options: { name: "Série Ouro" },
      },
      {
        type: "league",
        from: 1,
        who: "losers",
        options: { name: "Série Prata" },
      },
    ],
  },
  { name: "Mata-mata direto", phases: [{ type: "knockout" }] },
  { name: "Dupla eliminação", phases: [{ type: "double" }] },
];
export function applyModel(index: number, registrationIds: string[]) {
  const ids: string[] = [];
  let phases: Phase[] = [];
  for (const { type, from, who, options } of phaseModels[index].phases) {
    const added = addPhase(
      phases,
      type,
      from === undefined ? null : { phase: ids[from], who: who! },
      registrationIds,
      {
        ...options,
        ...(type === "groups"
          ? fitGroups(options!, registrationIds.length)
          : {}),
      },
    );
    ids.push(added.id);
    phases = applied(planPhases(added.phases, registrationIds));
  }
  return phases;
}
/** Models are drawn for many teams: fewer groups when there are not enough. */
function fitGroups(options: Partial<Phase>, count: number) {
  return {
    groups: Math.max(2, Math.min(options.groups ?? 2, Math.floor(count / 2))),
  };
}

/** Formats saved before the phases open as phases, with the same identifiers. */
export function phasesFromSetup(
  setup: CompetitionSetup,
  registrationIds: string[],
): Phase[] {
  if (setup.phases) return setup.phases;
  const phases: Phase[] = [],
    manual = setup.manualOrder.every((id) => id !== null)
      ? (setup.manualOrder as string[])
      : [],
    first = convertedPhases.groups,
    formats = Object.fromEntries(
      [2, 4, 8, 16, 32, 64]
        .filter((n) => n <= setup.knockoutSize)
        .map((n) => [
          String(n),
          setup.roundFormats[String(n)] ?? setup.seriesFormat,
        ])
        .filter(([, format]) => format !== "single"),
    ) as Phase["formats"];
  if (setup.groupCount) {
    const league = setup.groupCount === 1,
      extra = setup.extras.find((e) => e.position === setup.directPerGroup + 1),
      left = registrationIds.some((id) => setup.memberships[id] === null);
    phases.push(
      newPhase(first, league ? "league" : "groups", null, {
        turns: setup.turns,
        groups: setup.groupCount,
        advance: league ? setup.knockoutSize : setup.directPerGroup,
        best: league ? 0 : (extra?.count ?? 0),
        teams: league
          ? left
            ? [registrationIds.filter((id) => setup.memberships[id] !== null)]
            : null
          : Array.from({ length: setup.groupCount }, (_, i) =>
              registrationIds.filter((id) => setup.memberships[id] === i),
            ),
        ...(manual.length ? { manualOrder: manual } : {}),
      }),
    );
  }
  if (setup.knockoutSize)
    phases.push(
      newPhase(
        convertedPhases.knockout,
        "knockout",
        setup.groupCount ? { phase: first, who: "qualified" } : null,
        {
          formats,
          teams: setup.groupCount
            ? null
            : [manual.length ? manual : registrationIds],
        },
      ),
    );
  return phases;
}
/** Types that the teams of a phase can play. */
export const enoughFor = (type: Phase["type"], count: number) =>
  count >= minimumTeams(type);

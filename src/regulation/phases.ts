import { z } from "zod";
import { seriesFormatSchema } from "./series";

/**
 * The format as a sequence of phases, and who plays each one. Shared by the
 * screen that configures it and by the calculation of the competition, so what
 * is drawn is what is applied.
 */
const phaseId = z.string().regex(/^[a-z0-9-]{1,40}$/u);
export const phaseTypes = ["league", "groups", "knockout", "double"] as const;
export const phaseSources = ["qualified", "rest", "winners", "losers"] as const;
const phaseSchema = z
  .object({
    id: phaseId,
    type: z.enum(phaseTypes),
    /** Empty: the name follows the format. */
    name: z
      .string()
      .trim()
      .max(60)
      .refine((v) => !/[\u0000-\u001f\u007f]/u.test(v)),
    /** Null only in the first phase, played by the registered teams. */
    source: z
      .object({ phase: phaseId, who: z.enum(phaseSources) })
      .strict()
      .nullable(),
    /** First phase only: teams per group, or in the bracket order. Null: all. */
    teams: z.array(z.array(z.uuid()).max(1000)).max(32).nullable(),
    groups: z.number().int().min(1).max(32),
    advance: z.number().int().min(0).max(1000),
    best: z.number().int().min(0).max(32),
    turns: z.union([z.literal(1), z.literal(2)]),
    /** By teams left in the round ("4" = semifinals), or double elimination. */
    formats: z.partialRecord(
      z.enum(["2", "4", "8", "16", "32", "64", "bracket", "final"]),
      seriesFormatSchema,
    ),
    /** Rounds played, when the bracket stops before the final. 0: to the end. */
    until: z.number().int().min(0).max(6),
    thirdPlace: z.boolean(),
    /** Cross the groups (1st A × 2nd B) instead of the overall campaign. */
    crossed: z.boolean(),
    /** Who qualified, in order, when it was defined by hand. */
    manualOrder: z.array(z.uuid()).max(1000).optional(),
  })
  .strict();
export type Phase = z.infer<typeof phaseSchema>;
export type PhaseSource = NonNullable<Phase["source"]>["who"];
export const phasesSchema = z
  .array(phaseSchema)
  .min(1)
  .max(16)
  .superRefine((phases, c) => {
    const seen = new Set<string>(),
      taken = new Set<string>(),
      teams = phases[0]?.teams?.flat() ?? [];
    let valid = new Set(teams).size === teams.length;
    phases.forEach((p, i) => {
      const key = p.source && `${p.source.phase}:${p.source.who}`;
      valid &&=
        !seen.has(p.id) &&
        (i === 0) === (p.source === null) &&
        (i === 0 || p.teams === null) &&
        (!p.source || (seen.has(p.source.phase) && !taken.has(key!))) &&
        new Set(p.manualOrder).size === (p.manualOrder?.length ?? 0);
      seen.add(p.id);
      if (key) taken.add(key);
    });
    if (!valid)
      c.addIssue({
        code: "custom",
        message: "Confira a ordem das fases e as equipes sem repetição.",
      });
  });

export const knockoutPhaseNames: Record<number, string> = {
  2: "Final",
  4: "Semifinais",
  8: "Quartas de final",
  16: "Oitavas de final",
  32: "16 avos de final",
  64: "32 avos de final",
};
export const phaseTypeNames: Record<Phase["type"], string> = {
  league: "Todos contra todos",
  groups: "Grupos",
  knockout: "Mata-mata",
  double: "Dupla eliminação",
};
export const maximumBracket = 64;

/** Who occupies a place before (or after) the results are known. */
export type Slot =
  | { kind: "team"; id: string }
  | {
      kind: "place";
      phase: string;
      who: "qualified" | "rest";
      position: number;
      /** Overall place in that phase, counting the ones that qualified. */
      overall: number;
    }
  | { kind: "rank"; phase: string; group: number; position: number }
  | { kind: "winner" | "loser"; phase: string; match: string; tag: string };
export type Side = Slot | { from: Match } | { lost: Match } | null;
export type Match = {
  /** Number within the phase; keeps the identifier of the confrontation. */
  key: number;
  tag: string;
  home: NonNullable<Side>;
  away: NonNullable<Side>;
};
export type Round = { count: number; name: string; matches: Match[] };
export type Bracket = {
  kind: "single";
  /** Rounds until the final; `rounds` has fewer when the phase stops earlier. */
  total: number;
  rounds: Round[];
  /** Who is still in after the last round played; null is an empty place. */
  winners: Side[];
};
export type DoubleBracket = {
  kind: "double";
  upper: Round[];
  lower: Round[];
  final: Match;
  matches: Match[];
};
export type PhaseProblem = {
  title: string;
  detail: string;
  /** Can be solved by adding the next phase. */
  addNext: boolean;
  /** Only the next phase is missing: not an error while it is being set up. */
  expected: boolean;
};

const isPower = (n: number) => n > 1 && bracketSize(n) === n;
export function bracketSize(n: number) {
  let size = 2;
  while (size < n) size *= 2;
  return size;
}
/** Bracket order: the best two only meet in the final. */
export function seedOrder(size: number) {
  let order = [1];
  while (order.length < size) {
    const sum = order.length * 2 + 1;
    order = order.flatMap((n) => [n, sum - n]);
  }
  return order;
}
export const groupLetter = (i: number) =>
  i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
/** Strongest teams spread over the groups, back and forth. */
export function distribute<T>(items: T[], count: number) {
  const groups = Array.from({ length: count }, () => [] as T[]);
  items.forEach((item, i) => {
    const row = Math.floor(i / count),
      column = i % count;
    groups[row % 2 ? count - 1 - column : column].push(item);
  });
  return groups;
}
export const minimumTeams = (type: Phase["type"]) =>
  type === "groups" ? 4 : type === "double" ? 3 : 2;
export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const lower = (v: string) => v.toLocaleLowerCase("pt-BR");
export const roundName = (count: number) =>
  ({ 2: "Final", 4: "Semifinais", 8: "Quartas", 16: "Oitavas" })[count] ??
  `${count / 2} avos`;

function play(sides: Side[], keys: (index: number) => number, into: Match[]) {
  const winners: Side[] = [],
    losers: Side[] = [];
  for (let i = 0; i < sides.length; i += 2) {
    const home = sides[i],
      away = sides[i + 1];
    if (home && away) {
      const match: Match = { key: keys(i / 2), tag: "", home, away };
      into.push(match);
      winners.push({ from: match });
      losers.push({ lost: match });
    } else {
      winners.push(home || away || null);
      losers.push(null);
    }
  }
  return { winners, losers };
}
/** Local numbers: also the ones used by formats saved before the phases. */
const seriesKey = (count: number, index: number) => 2000 + count * 100 + index;
function singleBracket(sides: Side[], until: number): Bracket {
  const total = Math.log2(sides.length),
    last = until && until < total ? until : total,
    rounds: Round[] = [];
  let current = sides;
  for (let round = 0; round < last; round++) {
    const matches: Match[] = [],
      count = current.length;
    current = play(current, (i) => seriesKey(count, i), matches).winners;
    const letter = count > 16 ? "R" : roundName(count)[0];
    matches.forEach((m, i) => (m.tag = letter + (i + 1)));
    rounds.push({ count, name: roundName(count), matches });
  }
  return { kind: "single", total, rounds, winners: current };
}
function doubleBracket(sides: Side[]): DoubleBracket {
  const total = Math.log2(sides.length),
    upper: Match[][] = [],
    lower: Match[][] = [],
    matches: Match[] = [];
  let current = sides,
    survivors: Side[] = [];
  const round = (list: Side[], into: Match[][]) => {
    const played: Match[] = [],
      result = play(list, () => 0, played);
    into.push(played);
    return { ...result, played };
  };
  for (let r = 0; r < total; r++) {
    const top = round(current, upper);
    current = top.winners;
    if (!r) {
      matches.push(...top.played);
      survivors = top.losers;
      continue;
    }
    const reduced = round(survivors, lower);
    // Alternate the side the losers enter, so early rematches are avoided.
    const falling = r % 2 ? [...top.losers].reverse() : top.losers;
    const mixed = round(
      reduced.winners.flatMap((side, i) => [side, falling[i]]),
      lower,
    );
    matches.push(...reduced.played, ...top.played, ...mixed.played);
    survivors = mixed.winners;
  }
  const last: Match[] = [];
  play([current[0], survivors[0]], () => 0, last);
  matches.push(...last);
  matches.forEach((m, i) => {
    m.key = 10000 + i;
    m.tag = `J${i + 1}`;
  });
  const named = (rounds: Match[][], end: string) =>
    rounds
      .filter((r) => r.length)
      .map((played, i, all) => ({
        count: 0,
        name: i === all.length - 1 ? end : `Rodada ${i + 1}`,
        matches: played,
      }));
  return {
    kind: "double",
    upper: named(upper, "Final superior"),
    lower: named(lower, "Final inferior"),
    final: last[0],
    matches,
  };
}

export type PlannedPhase = {
  phase: Phase;
  name: string;
  /** The name it has when none was written. */
  defaultName: string;
  entrants: Slot[];
  /** Not enough teams (or too many) for this type. */
  invalid: boolean;
  /** Places of the championship above this phase: 0 plays for the title. */
  offset: number;
  groups: Slot[][];
  bracket: Bracket | DoubleBracket | null;
  /** The confrontations between groups can be crossed. */
  canCross: boolean;
  outputs: Record<PhaseSource, Slot[]>;
  /** Fewest and most games, by the length of the series. */
  games: [number, number];
  problem: PhaseProblem | null;
  notices: string[];
};
const mainSource = (type: Phase["type"]): PhaseSource =>
  type === "knockout" ? "winners" : "qualified";
export function nextSource(p: PlannedPhase): PhaseSource {
  return mainSource(p.phase.type);
}
/** "2 entram direto nas semifinais" */
export function bracketEntry(count: number) {
  const size = bracketSize(count),
    direct = size - count;
  if (!direct)
    return count === 2
      ? "Fazem a final"
      : `Completam ${count === 4 ? "as semifinais" : count === 8 ? "as quartas de final" : count === 16 ? "as oitavas de final" : "a primeira rodada"}`;
  const into: Record<number, string> = {
    4: "na final",
    8: "nas semifinais",
    16: "nas quartas",
  };
  return `${plural(direct, "entra", "entram")} direto ${into[size] ?? "na rodada seguinte"}`;
}
const seriesGames = {
  single: [1, 1],
  two_leg: [2, 2],
  best_of_3: [2, 3],
  best_of_5: [3, 5],
  best_of_7: [4, 7],
} as const;

/**
 * Works out every phase from the teams registered now. Limits are applied to a
 * copy: a format saved for 12 teams still opens when only 10 are registered.
 */
export function planPhases(input: Phase[], registrationIds: string[]) {
  const registered = new Set(registrationIds),
    planned: PlannedPhase[] = [],
    byId = new Map<string, PlannedPhase>(),
    users = (id: string) => input.filter((p) => p.source?.phase === id);
  for (const original of input) {
    const phase: Phase = structuredClone(original),
      parent = phase.source ? byId.get(phase.source.phase) : undefined;
    phase.teams &&= phase.teams.map((g) =>
      g.filter((id) => registered.has(id)),
    );
    const team = (id: string): Slot => ({ kind: "team", id });
    const entrants = phase.source
      ? (parent?.outputs[phase.source.who] ?? [])
      : (phase.teams?.flat() ?? registrationIds).map(team);
    const total = entrants.length,
      bracketed = phase.type === "knockout" || phase.type === "double",
      invalid =
        total < minimumTeams(phase.type) ||
        (bracketed && total > maximumBracket),
      followed = users(phase.id).length > 0;
    const item: PlannedPhase = {
      phase,
      name: "",
      defaultName: "",
      entrants,
      invalid,
      offset: parent
        ? parent.offset +
          (phase.source!.who === "rest"
            ? parent.outputs.qualified.length
            : phase.source!.who === "losers"
              ? parent.outputs.winners.length
              : 0)
        : 0,
      groups: [],
      bracket: null,
      canCross: false,
      outputs: { qualified: [], rest: [], winners: [], losers: [] },
      games: [0, 0],
      problem: null,
      notices: [],
    };
    planned.push(item);
    byId.set(phase.id, item);
    if (invalid) continue;
    if (phase.type === "league") {
      phase.advance = Math.min(phase.advance, total);
      if (phase.advance < 2) phase.advance = followed ? 2 : 0;
      item.groups = [entrants];
    }
    if (phase.type === "groups") {
      if (phase.teams) {
        phase.groups = phase.teams.length;
        item.groups = phase.teams.map((g) => g.map(team));
      } else {
        phase.groups = Math.max(2, Math.min(phase.groups, total >> 1, 32));
        item.groups = distribute(entrants, phase.groups);
      }
      const smallest = Math.min(...item.groups.map((g) => g.length));
      phase.advance = Math.max(1, Math.min(phase.advance, smallest));
      phase.best = Math.max(
        0,
        Math.min(phase.best, maximumBest(item.groups, phase.advance)),
      );
    }
    if (item.groups.length) {
      const count = Math.min(
          phase.type === "groups"
            ? phase.groups * phase.advance + phase.best
            : phase.advance,
          total,
        ),
        place = (who: "qualified" | "rest", from: number, amount: number) =>
          Array.from({ length: amount }, (_, i): Slot => ({
            kind: "place",
            phase: phase.id,
            who,
            position: i + 1,
            overall: from + i + 1,
          }));
      if (phase.manualOrder)
        phase.manualOrder = phase.manualOrder
          .filter((id) => registered.has(id))
          .slice(0, count);
      if (count) {
        item.outputs.qualified = place("qualified", 0, count);
        item.outputs.rest = place("rest", count, total - count);
      }
      const games = item.groups.reduce(
        (n, g) => n + ((g.length * (g.length - 1)) / 2) * phase.turns,
        0,
      );
      item.games = [games, games];
      continue;
    }
    const rounds = Math.log2(bracketSize(total));
    if (phase.until >= rounds) phase.until = followed ? rounds - 1 : 0;
    const groups = parent?.phase;
    item.canCross =
      phase.type === "knockout" &&
      phase.source?.who === "qualified" &&
      groups?.type === "groups" &&
      !groups.best &&
      isPower(groups.groups) &&
      isPower(groups.advance) &&
      total === groups.groups * groups.advance;
    if (!item.canCross) phase.crossed = false;
    const sides: Side[] = phase.crossed
      ? crossGroups(groups!.id, groups!.groups, groups!.advance)
      : phase.source?.who === "winners" && isPower(total)
        ? entrants
        : seedOrder(bracketSize(total)).map((n) => entrants[n - 1] ?? null);
    const format = (key: keyof Phase["formats"]) =>
      seriesGames[phase.formats[key] ?? "single"];
    if (phase.type === "double") {
      const bracket = doubleBracket(sides),
        others = bracket.matches.length - 1;
      item.bracket = bracket;
      item.games = [0, 1].map(
        (i) => others * format("bracket")[i] + format("final")[i],
      ) as [number, number];
      continue;
    }
    const bracket = singleBracket(sides, phase.until),
      complete = bracket.rounds.length === bracket.total;
    item.bracket = bracket;
    // Three teams play a single semifinal: there is no other loser to face.
    if (!complete || bracket.rounds.at(-2)?.matches.length !== 2)
      phase.thirdPlace = false;
    item.games = [0, 1].map((i) =>
      bracket.rounds.reduce(
        (n, r) => n + r.matches.length * format(String(r.count) as "2")[i],
        phase.thirdPlace ? 1 : 0,
      ),
    ) as [number, number];
    if (!complete) {
      const result = (kind: "winner" | "loser", m: Match): Slot => ({
        kind,
        phase: phase.id,
        match: String(m.key),
        tag: m.tag,
      });
      item.outputs.winners = bracket.winners.flatMap((side) =>
        !side
          ? []
          : "from" in side
            ? [result("winner", side.from)]
            : "kind" in side
              ? [side]
              : [],
      );
      item.outputs.losers = bracket.rounds
        .at(-1)!
        .matches.map((m) => result("loser", m));
    }
  }
  nameAll(planned);
  const used = (id: string, who: PhaseSource) =>
    input.some((p) => p.source?.phase === id && p.source.who === who);
  for (const p of planned) {
    p.problem = problemOf(p, planned, byId, used);
    p.notices = noticesOf(p);
  }
  const first = planned[0]?.phase,
    placed = new Set(first?.teams?.flat());
  return {
    phases: planned,
    byId,
    used,
    /** Registered teams left out of a first phase that lists its teams. */
    unplaced: first?.teams
      ? registrationIds.filter((id) => !placed.has(id))
      : [],
  };
}
export type PhasePlan = ReturnType<typeof planPhases>;
/** How many "best thirds" can still qualify. */
export function maximumBest(groups: unknown[][], advance: number) {
  const larger = groups.filter((g) => g.length > advance).length;
  return larger === groups.length ? larger - 1 : larger;
}
function crossGroups(phase: string, count: number, advance: number) {
  const top: Slot[] = [],
    bottom: Slot[] = [],
    rank = (group: number, position: number): Slot => ({
      kind: "rank",
      phase,
      group,
      position,
    });
  for (let g = 0; g < count; g += 2)
    seedOrder(advance).forEach((seed, i) => {
      if (i % 2) return;
      const other = advance + 1 - seed,
        [a, b] = (i / 2) % 2 ? [g + 1, g] : [g, g + 1];
      top.push(rank(a, seed), rank(b, other));
      bottom.push(rank(b, seed), rank(a, other));
    });
  return [...top, ...bottom];
}
function nameAll(planned: PlannedPhase[]) {
  const base = (p: PlannedPhase) => {
    const total = p.entrants.length;
    if (p.offset)
      return total > 1
        ? `${p.offset + 1}º ao ${p.offset + total}º lugar`
        : "Outras posições";
    if (p.phase.type === "league")
      return p.phase.source
        ? total === 4
          ? "Quadrangular final"
          : "Fase final"
        : "Classificatória";
    if (p.phase.type === "groups") {
      const order = planned.filter((x) => x.phase.type === "groups").indexOf(p);
      return order > 0 ? `${order + 1}ª fase de grupos` : "Grupos";
    }
    return phaseTypeNames[p.phase.type];
  };
  for (const p of planned) {
    // Renaming a phase never changes the automatic name of the others.
    const used = new Set<string>();
    for (const other of planned) {
      if (other.phase.name && other !== p) continue;
      const wanted = base(other);
      let name = wanted;
      for (let i = 2; used.has(lower(name)); i++) name = `${wanted} ${i}`;
      used.add(lower(name));
      if (other === p) {
        p.defaultName = name;
        break;
      }
    }
    p.name = p.phase.name.trim() || p.defaultName;
  }
}
function problemOf(
  p: PlannedPhase,
  planned: PlannedPhase[],
  byId: Map<string, PlannedPhase>,
  used: (id: string, who: PhaseSource) => boolean,
): PhaseProblem | null {
  const total = p.entrants.length,
    problem = (title: string, detail: string): PhaseProblem => ({
      title,
      detail,
      addNext: false,
      expected: false,
    });
  if (p.invalid) {
    const parent = p.phase.source && byId.get(p.phase.source.phase),
      type = phaseTypeNames[p.phase.type];
    if (total > maximumBracket)
      return problem(
        `${type} aceita até ${maximumBracket} equipes`,
        `Chegam ${total}. Escolha outro tipo de fase.`,
      );
    if (!parent)
      return problem(
        `${type} pede pelo menos ${minimumTeams(p.phase.type)} equipes`,
        "Inscreva as equipes ou escolha outro tipo de fase.",
      );
    if (total > 1)
      return problem(
        `${type} pede pelo menos ${minimumTeams(p.phase.type)} equipes`,
        `Só chegam ${total}. Escolha outro tipo ou aumente as vagas em “${parent.name}”.`,
      );
    const title = total
      ? "Só 1 equipe chega a esta fase"
      : "Nenhuma equipe chega a esta fase";
    if (parent.invalid)
      return problem(title, `Resolva antes a fase “${parent.name}”.`);
    return problem(
      title,
      parent.bracket
        ? parent.outputs.winners.length
          ? `Aumente quantas passam em “${parent.name}”.`
          : `“${parent.name}” vai até a final. Exclua esta fase ou mude quem joga nela.`
        : p.phase.source!.who === "rest"
          ? `Diminua quantas passam em “${parent.name}”.`
          : `Aumente quantas passam em “${parent.name}”.`,
    );
  }
  if (
    p.phase.name &&
    planned.some((x) => x !== p && lower(x.name) === lower(p.name))
  )
    return problem(
      "Já existe uma fase com este nome",
      "Use um nome diferente em cada fase.",
    );
  const small = p.groups.findIndex((g) => g.length < 2);
  if (small >= 0)
    return problem(
      `O Grupo ${groupLetter(small)} tem menos de 2 equipes`,
      "Sorteie de novo ou mude o número de grupos.",
    );
  const who = nextSource(p),
    count = p.outputs[who].length;
  if (count && !used(p.phase.id, who))
    return {
      title: `${who === "winners" ? plural(count, "vencedor", "vencedores") : plural(count, "classificado", "classificados")} sem próxima fase`,
      detail:
        count > 1
          ? `${bracketEntry(count)}.`
          : "É preciso passar pelo menos 2 equipes.",
      addNext: count > 1,
      expected: !planned.some((x) => x.phase.source?.phase === p.phase.id),
    };
  return null;
}
/** Allowed, but worth knowing before saving. */
function noticesOf(p: PlannedPhase) {
  if (p.invalid || !p.groups.length) return [];
  const notices: string[] = [],
    total = p.entrants.length,
    qualified = p.outputs.qualified.length;
  if (qualified === total) notices.push("Ninguém é eliminado nesta fase.");
  const sizes = p.groups.map((g) => g.length),
    smallest = Math.min(...sizes),
    largest = Math.max(...sizes);
  if (smallest !== largest) {
    const more = sizes.filter((n) => n === largest).length,
      fewer = sizes.filter((n) => n === smallest).length;
    notices.push(
      `Grupos desiguais: ${more} com ${largest} equipes e ${fewer} com ${smallest}.${p.phase.advance >= smallest && qualified < total ? ` Nos de ${smallest}, todas passam.` : ""}`,
    );
  }
  return notices;
}
/** Where the teams of a new phase can come from. */
export function availableSources(plan: PhasePlan, current?: string) {
  const index = current
      ? plan.phases.findIndex((p) => p.phase.id === current)
      : plan.phases.length,
    mine = current ? plan.byId.get(current)?.phase.source : null;
  return plan.phases
    .slice(0, index)
    .flatMap((p) =>
      phaseSources.map((who) => ({
        phase: p.phase.id,
        who,
        name: p.name,
        count: p.outputs[who].length,
      })),
    )
    .filter((s) => {
      const own = mine?.phase === s.phase && mine.who === s.who;
      return own || (s.count > 1 && !plan.used(s.phase, s.who));
    });
}
export function newPhase(
  id: string,
  type: Phase["type"],
  source: Phase["source"],
  options: Partial<Phase> = {},
): Phase {
  return {
    id,
    type,
    name: "",
    source,
    teams: null,
    groups: 2,
    advance: type === "groups" ? 2 : 0,
    best: 0,
    turns: 1,
    formats: {},
    until: 0,
    thirdPlace: false,
    crossed: false,
    ...options,
  };
}

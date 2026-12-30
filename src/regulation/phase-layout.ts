import {
  plural,
  groupLetter,
  type Match,
  type PhasePlan,
  type PlannedPhase,
  type Side,
  type Slot,
} from "./phases";
import type { seriesFormatSchema } from "./series";
import type { z } from "zod";

/** Positions of the drawing, in pixels. Only presentation: no rule lives here. */
type SeriesFormat = z.infer<typeof seriesFormatSchema>;
export const seriesFormatLabels: Record<SeriesFormat, string> = {
  single: "Jogo único",
  two_leg: "Ida e volta",
  best_of_3: "Melhor de 3",
  best_of_5: "Melhor de 5",
  best_of_7: "Melhor de 7",
};
/** `team`: a registered team that can be moved in the first phase. */
export type Cell = { text: string; team?: string };
type Head = {
  x: number;
  y: number;
  title: string;
  detail: string;
  tone?: "upper" | "lower";
};
type GroupCard = {
  x: number;
  y: number;
  width: number;
  title: string;
  cells: Cell[];
  advance: string;
  best: string;
};
type MatchBox = {
  x: number;
  y: number;
  width: number;
  tag: string;
  cells: [Cell, Cell];
};
type DirectBox = { x: number; y: number; width: number; text: string };
export type PhaseDrawing = {
  id: string;
  name: string;
  detail: string;
  x: number;
  y: number;
  width: number;
  height: number;
  empty: string;
  heads: Head[];
  groups: GroupCard[];
  matches: MatchBox[];
  direct: DirectBox[];
  lines: string[];
};
export const matchHeight = 50;
const header = 46,
  gap = 22,
  pitch = 60;
export type Labels = {
  /** Name of a registered team. */
  team: (id: string) => string;
  /** Teams already known by the results: "phase:match:home" or "phase:group:n". */
  known: ReadonlyMap<string, string>;
};
const places = (from: number, to: number) =>
  from === to
    ? `${from}º`
    : to === from + 1
      ? `${from}º e ${to}º`
      : `${from}º ao ${to}º`;
export function slotText(slot: Slot, labels: Labels) {
  if (slot.kind === "team") return labels.team(slot.id);
  if (slot.kind === "place") return `${slot.overall}º`;
  if (slot.kind === "rank")
    return `${slot.position}º ${groupLetter(slot.group)}`;
  return `${slot.kind === "winner" ? "Venc." : "Perd."} ${slot.tag}`;
}
export const gameCount = ([fewest, most]: [number, number]) =>
  fewest === most ? plural(most, "jogo", "jogos") : `${fewest} a ${most} jogos`;

type Placed = { x: number; y: number; width: number };
function drawPhase(p: PlannedPhase, room: number, row: number, labels: Labels) {
  const id = p.phase.id,
    first = !p.phase.source,
    out: Omit<PhaseDrawing, "id" | "name" | "detail" | "x" | "y"> = {
      width: 0,
      height: 0,
      empty: "",
      heads: [],
      groups: [],
      matches: [],
      direct: [],
      lines: [],
    };
  if (p.invalid)
    return {
      ...out,
      width: 200,
      height: header + 48,
      empty: p.entrants.length ? "Faltam equipes" : "Nenhuma equipe",
    };
  const slotCell = (slot: Slot, key: string): Cell =>
    first && slot.kind === "team"
      ? { text: labels.team(slot.id), team: slot.id }
      : { text: labels.known.get(`${id}:${key}`) ?? slotText(slot, labels) };
  if (p.groups.length) {
    const cells = p.groups.map((g, i) =>
        g.map((slot, n) => slotCell(slot, `${i}:${n}`)),
      ),
      named =
        first ||
        cells.flat().some((c) => !/^\d+º|^(Venc|Perd)\./u.test(c.text)),
      width = named ? 194 : 142,
      count = p.groups.length,
      rows =
        count < 4
          ? count
          : count === 4
            ? 2
            : Math.ceil(count / Math.ceil(count / 4)),
      advance = p.phase.advance,
      height =
        (Math.max(...p.groups.map((g) => g.length)) + 1 + (advance ? 1 : 0)) *
          row +
        4;
    out.groups = p.groups.map((g, i) => ({
      x: Math.floor(i / rows) * (width + 12),
      y: header + (i % rows) * (height + 12),
      width,
      title:
        p.phase.type === "league"
          ? plural(g.length, "equipe", "equipes")
          : `Grupo ${groupLetter(i)}`,
      cells: cells[i],
      advance: advance ? places(1, Math.min(advance, g.length)) : "",
      best:
        p.phase.type === "groups" && p.phase.best && g.length > advance
          ? `${advance + 1}º disputa`
          : "",
    }));
    out.width = Math.ceil(count / rows) * (width + 12) - 12;
    out.height = header + Math.min(rows, count) * (height + 12) - 12;
    return out;
  }
  const placed = new Map<Match, Placed>(),
    before = (m: Match) =>
      [m.home, m.away].flatMap((s) => ("from" in s ? [s.from] : []));
  /** One match before: same line. Two: halfway between them. */
  const arrange = (roots: Side[], top: number, step: number) => {
    let leaves = 0;
    const free = () => top + step * (leaves++ + 0.5),
      visit = (m: Match): number => {
        const rows = before(m).map(visit),
          y = rows.length
            ? rows.reduce((a, b) => a + b, 0) / rows.length
            : free();
        placed.set(m, { x: 0, y, width: 0 });
        return y;
      },
      ends = roots.map((side) =>
        side && "from" in side ? visit(side.from) : free(),
      );
    return { leaves, ends };
  };
  const cell = (m: Match, side: "home" | "away"): Cell => {
      const s = m[side],
        known = labels.known.get(`${id}:${m.key}:${side}`);
      if ("kind" in s) return slotCell(s, `${m.key}:${side}`);
      if (known) return { text: known };
      return { text: "lost" in s ? `Perd. ${s.lost.tag}` : "" };
    },
    hasName = (matches: Match[]) =>
      matches.some((m) =>
        (["home", "away"] as const).some(
          (side) =>
            cell(m, side).team || labels.known.has(`${id}:${m.key}:${side}`),
        ),
      ),
    widthOf = (matches: Match[], tagged: boolean) =>
      (hasName(matches) ? 150 : 92) + (tagged ? 32 : 0),
    box = (m: Match, x: number, width: number, tagged: boolean) => {
      const at = placed.get(m)!;
      at.x = x;
      at.width = width;
      out.matches.push({
        x,
        y: at.y,
        width,
        tag: tagged ? m.tag : "",
        cells: [cell(m, "home"), cell(m, "away")],
      });
      out.width = Math.max(out.width, x + width);
      out.height = Math.max(out.height, at.y + matchHeight / 2);
    },
    wire = (m: Match) => {
      const to = placed.get(m)!,
        [a, b] = before(m).map((v) => placed.get(v)!),
        joint = to.x - gap / 2;
      if (b)
        out.lines.push(
          `M${a.x + a.width} ${a.y}H${joint}V${b.y}H${b.x + b.width}M${joint} ${to.y}H${to.x}`,
        );
      else if (a) out.lines.push(`M${a.x + a.width} ${a.y}H${to.x}`);
    },
    formatOf = (key: keyof PlannedPhase["phase"]["formats"]) => {
      const format = p.phase.formats[key] ?? "single";
      return format === "single" ? "" : seriesFormatLabels[format];
    };
  if (p.bracket!.kind === "single") {
    const bracket = p.bracket!,
      partial = bracket.rounds.length < bracket.total,
      top = header + 34,
      roots = bracket.winners.filter((side) => side !== null);
    let { leaves, ends } = arrange(roots, top, pitch),
      step = pitch;
    // Use the height of the neighbour phase, so the lines stay readable.
    if (room) step = Math.max(pitch, Math.min(112, (room - top) / leaves));
    if (step > pitch) ({ leaves, ends } = arrange(roots, top, step));
    let x = 0,
      lastX = 0;
    bracket.rounds.forEach((round, i) => {
      const tagged = partial && i === bracket.rounds.length - 1,
        width = widthOf(round.matches, tagged);
      out.heads.push({
        x,
        y: header,
        title: round.name,
        detail: formatOf(String(round.count) as "2"),
      });
      round.matches.forEach((m) => {
        box(m, x, width, tagged);
        wire(m);
      });
      lastX = x;
      x += width + gap;
    });
    roots.forEach((side, i) => {
      if (side && "kind" in side) {
        out.direct.push({
          x: lastX,
          y: ends[i],
          width: out.width - lastX,
          text: `${slotText(side, labels)} direto`,
        });
        out.height = Math.max(out.height, ends[i] + 13);
      }
    });
    if (p.phase.thirdPlace) {
      const final = placed.get(bracket.rounds.at(-1)!.matches[0])!,
        y = final.y + (step > 90 ? 112 : 88),
        width = Math.max(out.width - lastX, 92);
      out.heads.push({ x: lastX, y: y - 43, title: "3º lugar", detail: "" });
      out.matches.push({
        x: lastX,
        y,
        width,
        tag: "",
        cells: (["home", "away"] as const).map((side, i) => ({
          text: labels.known.get(`${id}:9000:${side}`) ?? `Perdedor ${i + 1}`,
        })) as [Cell, Cell],
      });
      out.width = Math.max(out.width, lastX + width);
      out.height = Math.max(out.height, y + matchHeight / 2);
    }
    return out;
  }
  const { upper, lower, final } = p.bracket!,
    top = header + 58;
  out.heads.push({
    x: 0,
    y: header,
    title: "Chave superior (upper)",
    detail: "",
    tone: "upper",
  });
  const { leaves } = arrange([final.home], top, pitch);
  const lane = (rounds: typeof upper, y: number) => {
    let x = 0;
    for (const round of rounds) {
      const width = widthOf(round.matches, true);
      out.heads.push({ x, y, title: round.name, detail: formatOf("bracket") });
      round.matches.forEach((m) => {
        box(m, x, width, true);
        wire(m);
      });
      x += width + gap;
    }
    return x;
  };
  const upperEnd = lane(upper, header + 21),
    second = top + leaves * pitch + 20;
  out.heads.push({
    x: 0,
    y: second,
    title: "Chave inferior (lower)",
    detail: "",
    tone: "lower",
  });
  arrange([final.away], second + 58, pitch);
  const lowerEnd = lane(lower, second + 21),
    a = placed.get(upper.at(-1)!.matches[0])!,
    b = placed.get(lower.at(-1)!.matches[0])!,
    x = Math.max(upperEnd, lowerEnd),
    width = widthOf([final], true);
  placed.set(final, { x, y: a.y, width });
  out.heads.push({ x, y: a.y - 64, title: "Final", detail: formatOf("final") });
  box(final, x, width, true);
  out.lines.push(
    `M${a.x + a.width} ${a.y}H${x}`,
    `M${b.x + b.width} ${b.y}H${x + width / 2}V${a.y + matchHeight / 2}`,
  );
  return out;
}

/** The whole championship, phases side by side in the order they are played. */
export function layoutPhases(plan: PhasePlan, labels: Labels, row: number) {
  const depths = new Map<string, number>(),
    columns: PlannedPhase[][] = [];
  for (const p of plan.phases) {
    const depth = p.phase.source
      ? (depths.get(p.phase.source.phase) ?? 0) + 1
      : 0;
    depths.set(p.phase.id, depth);
    (columns[depth] ??= []).push(p);
  }
  const room = Math.max(
      0,
      ...columns
        .filter((c) => c.length === 1)
        .map(([p]) => drawPhase(p, 0, row, labels).height),
    ),
    at = new Map<string, PhaseDrawing>(),
    links: string[] = [];
  let x = 18,
    height = 0;
  for (const column of columns) {
    let y = 14,
      widest = 0;
    for (const p of column) {
      const drawn = drawPhase(p, column.length === 1 ? room : 0, row, labels),
        detail = `${plural(p.entrants.length, "equipe", "equipes")} · ${gameCount(p.games)}`,
        width = Math.max(drawn.width, p.name.length * 8.4, detail.length * 7);
      at.set(p.phase.id, {
        ...drawn,
        id: p.phase.id,
        name: p.name,
        detail,
        x,
        y,
        width,
      });
      const source = p.phase.source && at.get(p.phase.source.phase);
      if (source) {
        const from = source.y + 20,
          to = y + 20,
          end = x - 15;
        links.push(
          `M${source.x + source.width + 15} ${from}H${x - 32}V${to}H${end}`,
          `M${end - 5} ${to - 4}l5 4-5 4`,
        );
      }
      y += drawn.height + 38;
      widest = Math.max(widest, width);
    }
    x += widest + 64;
    height = Math.max(height, y);
  }
  return { phases: [...at.values()], links, width: x - 46, height };
}

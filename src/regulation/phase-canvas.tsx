import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import type { PhasePlan } from "./phases";
import {
  layoutPhases,
  matchHeight,
  type Cell,
  type Labels,
  type PhaseDrawing,
} from "./phase-layout";

const coarse = () => window.matchMedia("(pointer: coarse)").matches;
type Moving = {
  picked: string | null;
  disabled: boolean;
  pick: (team: string) => void;
  swap: (a: string, b: string) => void;
};
function TeamCell({ cell, move }: { cell: Cell; move: Moving }) {
  const { team } = cell;
  if (!team)
    return <span title={cell.text || undefined}>{cell.text || "\u00a0"}</span>;
  return (
    <button
      type="button"
      className="phase-team"
      title={cell.text}
      aria-pressed={move.picked === team}
      disabled={move.disabled}
      draggable={!move.disabled}
      onClick={(e) => {
        e.stopPropagation();
        move.pick(team);
      }}
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.setData("text/plain", team);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const other = e.dataTransfer.getData("text/plain");
        if (other && other !== team) move.swap(other, team);
      }}
    >
      {cell.text}
    </button>
  );
}
function Drawing({
  phase: p,
  selected,
  select,
  move,
}: {
  phase: PhaseDrawing;
  selected: boolean;
  select: () => void;
  move: Moving;
}) {
  return (
    <div
      className="phase-block"
      data-selected={selected || undefined}
      style={{ left: p.x, top: p.y, width: p.width, height: p.height }}
      onClick={select}
    >
      <button type="button" className="phase-title" onClick={select}>
        <b>{p.name}</b>
        <span>{p.detail}</span>
      </button>
      {p.empty && (
        <div className="phase-group phase-group-empty">{p.empty}</div>
      )}
      <svg width={p.width} height={p.height} aria-hidden="true">
        {p.lines.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      {p.groups.map((g) => (
        <div
          key={g.title + g.x + g.y}
          className="phase-group"
          style={{ left: g.x, top: g.y, width: g.width }}
        >
          <strong>{g.title}</strong>
          {g.cells.map((cell, i) => (
            <TeamCell key={i} cell={cell} move={move} />
          ))}
          {g.advance && (
            <em>
              {g.advance.includes(" ") ? "Passam" : "Passa"} <b>{g.advance}</b>
              {g.best && (
                <>
                  {" · "}
                  <i>{g.best}</i>
                </>
              )}
            </em>
          )}
        </div>
      ))}
      {p.heads.map((h) => (
        <div
          key={`${h.x}:${h.y}`}
          className="phase-head"
          data-tone={h.tone}
          style={{ left: h.x, top: h.y }}
        >
          <b>{h.title}</b>
          {h.detail}
        </div>
      ))}
      {p.matches.map((m) => (
        <div
          key={`${m.x}:${m.y}`}
          className="phase-match"
          data-tagged={!!m.tag || undefined}
          style={{
            left: m.x,
            top: m.y - matchHeight / 2,
            width: m.width,
            height: matchHeight,
          }}
        >
          {m.tag && <em>{m.tag}</em>}
          {m.cells.map((cell, i) => (
            <TeamCell key={i} cell={cell} move={move} />
          ))}
        </div>
      ))}
      {p.direct.map((d) => (
        <div
          key={d.y}
          className="phase-direct"
          style={{ left: d.x, top: d.y - 13, width: d.width }}
        >
          {d.text}
        </div>
      ))}
    </div>
  );
}
export function PhaseCanvas({
  plan,
  labels,
  selected,
  select,
  move,
  whole,
  onOverflow,
}: {
  plan: PhasePlan;
  labels: Labels;
  selected: string | null;
  select: (id: string) => void;
  move: Moving;
  /** Shrinks the drawing to the available width. */
  whole: boolean;
  onOverflow: (value: boolean) => void;
}) {
  const [row, setRow] = useState(() => (coarse() ? 38 : 27)),
    [width, setWidth] = useState(0),
    scroller = useRef<HTMLDivElement>(null),
    drawing = useMemo(
      () => layoutPhases(plan, labels, row),
      [plan, labels, row],
    ),
    overflows = width > 0 && drawing.width > width + 2,
    zoom = whole && overflows ? Math.max(0.4, (width - 4) / drawing.width) : 1;
  useLayoutEffect(() => {
    const node = scroller.current!,
      observer = new ResizeObserver(() => {
        setWidth(node.clientWidth);
        setRow(coarse() ? 38 : 27);
      });
    setWidth(node.clientWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => onOverflow(overflows), [overflows, onOverflow]);
  // Brings the selected phase into view, without moving the page.
  useEffect(() => {
    const node = scroller.current!,
      p = drawing.phases.find((v) => v.id === selected);
    if (!p || zoom !== 1) return;
    const end = p.x + p.width;
    if (p.x < node.scrollLeft || end > node.scrollLeft + node.clientWidth)
      node.scrollLeft = Math.max(
        0,
        Math.min(p.x - 18, end - node.clientWidth + 30),
      );
  }, [selected, zoom, width]);
  return (
    <div
      ref={scroller}
      className="phase-canvas"
      tabIndex={0}
      role="region"
      aria-label="Desenho do campeonato"
    >
      <div
        className="phase-drawing"
        style={{ width: drawing.width, height: drawing.height, zoom }}
      >
        <svg
          width={drawing.width}
          height={drawing.height}
          className="phase-links"
          aria-hidden="true"
        >
          {drawing.links.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
        {drawing.phases.map((p) => (
          <Drawing
            key={p.id}
            phase={p}
            selected={p.id === selected}
            select={() => select(p.id)}
            move={move}
          />
        ))}
      </div>
    </div>
  );
}

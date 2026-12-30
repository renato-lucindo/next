import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AdminDialog } from "../competition/admin-dialog";
import { PhaseCanvas } from "./phase-canvas";
import { seriesFormatLabels, gameCount } from "./phase-layout";
import {
  addPhase,
  advanceSuggestion,
  applied,
  applyModel,
  changeType,
  drawTeams,
  includeTeams,
  phaseModels,
  removePhase,
  setGroups,
  shuffled,
  suggestedSource,
  swapTeams,
  typeRefusal,
} from "./phase-edits";
import {
  availableSources,
  bracketEntry,
  maximumBest,
  minimumTeams,
  nextSource,
  phaseTypeNames,
  phaseTypes,
  planPhases,
  plural,
  roundName,
  type Phase,
  type PhaseProblem,
  type PhaseSource,
  type PlannedPhase,
} from "./phases";
import "./phase-editor.css";

const typeHints: Record<Phase["type"], string> = {
  league: "Cada equipe enfrenta todas as outras.",
  groups: "As equipes se dividem e as melhores de cada grupo avançam.",
  knockout: "Quem perde o confronto está fora.",
  double: "Só sai quem perde duas vezes. Upper e lower bracket.",
};
const sourceLabels: Record<PhaseSource, string> = {
  qualified: "Classificados",
  rest: "Não classificados",
  winners: "Vencedores",
  losers: "Perdedores",
};
const drawings: Record<Phase["type"], string> = {
  league: "M6 4h24M6 9h24M6 14h24M6 19h24",
  groups: "M2 3h13v16H2zM21 3h13v16H21zM2 8h13M21 8h13M2 13.5h13M21 13.5h13",
  knockout: "M3 3h9v7H3M3 13h9v7H3M12 6.500h9v10h-9M21 11.500h12",
  double:
    "M3 1h7v6H3M10 4h15v13M3 14h7v6H3M10 17h5M15 14h5v6h-5M20 17h5M25 10.500h8",
};
function TypeIcon({ type }: { type: Phase["type"] }) {
  return (
    <svg viewBox="0 0 36 22" aria-hidden="true">
      <path d={drawings[type]} />
    </svg>
  );
}
function Stepper({
  label,
  value,
  minimum,
  maximum,
  change,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  change: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="phase-stepper">
      <span id={id}>{label}</span>
      <span role="group" aria-labelledby={id}>
        <button
          type="button"
          aria-label={`Diminuir: ${label}`}
          disabled={value <= minimum}
          onClick={() => change(value - 1)}
        >
          −
        </button>
        <output>{value}</output>
        <button
          type="button"
          aria-label={`Aumentar: ${label}`}
          disabled={value >= maximum}
          onClick={() => change(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );
}
function Choice({
  label,
  value,
  options,
  stacked,
  change,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
  stacked?: boolean;
  change: (value: string) => void;
}) {
  return (
    <label className="phase-choice" data-stacked={stacked || undefined}>
      <span>{label}</span>
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
const formatOptions = Object.entries(seriesFormatLabels).map(
  ([value, label]) => ({ value, label }),
);
function TypeTiles({
  value,
  count,
  choose,
}: {
  value: Phase["type"] | null;
  count: number;
  choose: (type: Phase["type"]) => void;
}) {
  return (
    <div className="phase-types" role="group" aria-label="Tipo da fase">
      {phaseTypes.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={value === type}
          disabled={value !== type && count < minimumTeams(type)}
          title={
            count < minimumTeams(type)
              ? `Pede pelo menos ${minimumTeams(type)} equipes`
              : undefined
          }
          onClick={() => choose(type)}
        >
          <TypeIcon type={type} />
          {phaseTypeNames[type]}
        </button>
      ))}
    </div>
  );
}
function Models({
  registrationIds,
  choose,
}: {
  registrationIds: string[];
  choose: (phases: Phase[]) => void;
}) {
  const models = useMemo(
    () =>
      phaseModels.map((model, i) => {
        const phases = applyModel(i, registrationIds);
        return {
          ...model,
          list: phases,
          fits: planPhases(phases, registrationIds).phases.every(
            (p) => !p.problem,
          ),
        };
      }),
    [registrationIds],
  );
  return (
    <div className="phase-models">
      {models.map((model) => (
        <button
          key={model.name}
          type="button"
          disabled={!model.fits}
          title={model.fits ? undefined : "Pede mais equipes inscritas"}
          onClick={() => choose(model.list)}
        >
          <span>
            {model.phases.slice(0, 3).map((p, i) => (
              <TypeIcon key={i} type={p.type} />
            ))}
          </span>
          {model.name}
        </button>
      ))}
    </div>
  );
}

export type PhaseEditorProps = {
  phases: Phase[];
  registrations: { id: string; name: string }[];
  /** Teams filled in by the results, for the saved format. */
  known: ReadonlyMap<string, string>;
  disabled: boolean;
  canUndo: boolean;
  undo: () => void;
  /** `group` joins edits in sequence, such as typing, in one undo. */
  change: (phases: Phase[], group?: string) => void;
  /** Shown after an attempt to save: also what is only missing. */
  tried: boolean;
  selected: string | null;
  select: (id: string | null) => void;
  /** Status and the save button, at the end of the bar. */
  actions: ReactNode;
};
type Adding = { source: string; suggested: boolean } | null;

export function PhaseEditor(p: PhaseEditorProps) {
  const [adding, setAdding] = useState<Adding>(null),
    [picked, setPicked] = useState<string | null>(null),
    [whole, setWhole] = useState(false),
    [overflows, setOverflows] = useState(false),
    [models, setModels] = useState(false),
    [message, setMessage] = useState(""),
    registrationIds = useMemo(
      () => p.registrations.map((r) => r.id),
      [p.registrations],
    ),
    names = useMemo(
      () => new Map(p.registrations.map((r) => [r.id, r.name])),
      [p.registrations],
    ),
    plan = useMemo(
      () => planPhases(p.phases, registrationIds),
      [p.phases, registrationIds],
    ),
    labels = useMemo(
      () => ({
        team: (id: string) => names.get(id) ?? "Equipe",
        known: p.known,
      }),
      [names, p.known],
    ),
    current = plan.byId.get(p.selected ?? "") ?? plan.phases[0],
    total = plan.phases.reduce(
      ([a, b], v): [number, number] => [a + v.games[0], b + v.games[1]],
      [0, 0] as [number, number],
    );
  // Choosing the first phase replaces the screen: go to where it continues.
  const chips = useRef<HTMLDivElement>(null),
    empty = !plan.phases.length,
    wasEmpty = useRef(empty);
  useEffect(() => {
    if (wasEmpty.current && !empty)
      chips.current?.querySelector<HTMLButtonElement>("button")?.focus();
    wasEmpty.current = empty;
  }, [empty]);
  const shown = (v: PlannedPhase) =>
    v.problem && (!v.problem.expected || p.tried) ? v.problem : null;
  /** Applies the limits of the format to what was just changed. */
  function commit(phases: Phase[], selected?: string | null, group?: string) {
    p.change(applied(planPhases(phases, registrationIds)), group);
    if (selected !== undefined) p.select(selected);
    if (group !== "name") setMessage("");
  }
  const edit = (change: Partial<Phase>, group?: string) =>
    commit(
      applied(plan).map((v) =>
        v.id === current.phase.id ? { ...v, ...change } : v,
      ),
      undefined,
      group,
    );
  function add(type: Phase["type"], source: Phase["source"]) {
    const next = addPhase(applied(plan), type, source, registrationIds);
    commit(next.phases, next.id);
    setAdding(null);
  }
  function openNew() {
    setWhole(false);
    setMessage("");
    let source = suggestedSource(plan),
      suggested = false;
    if (!source) {
      const more = advanceSuggestion(plan);
      if (more) {
        const phases = applied(plan).map((v) =>
          v.id === more.id ? { ...v, advance: more.count } : v,
        );
        commit(phases);
        source = suggestedSource(planPhases(phases, registrationIds));
        suggested = true;
        setMessage(
          `${more.count} equipes passam de “${plan.byId.get(more.id)!.name}”. Para mudar, volte a essa fase.`,
        );
      }
    }
    if (!source)
      return setMessage(
        "Todas as equipes já têm destino. Para criar outra fase, faça uma fase anterior parar antes da final.",
      );
    setAdding({ source: `${source.phase}:${source.who}`, suggested });
  }
  function cancelNew() {
    if (adding?.suggested) p.undo();
    setAdding(null);
    setMessage("");
  }
  function select(id: string) {
    if (adding) cancelNew();
    setWhole(false);
    p.select(id);
  }
  function swap(a: string, b: string) {
    commit(swapTeams(applied(plan), a, b), plan.phases[0].phase.id);
    setPicked(null);
    setMessage(`${names.get(a)} e ${names.get(b)} trocaram de lugar.`);
  }
  const move = {
    picked,
    disabled: p.disabled,
    swap,
    pick: (team: string) => {
      p.select(plan.phases[0].phase.id);
      if (!picked) setPicked(team);
      else if (picked === team) setPicked(null);
      else swap(picked, team);
    },
  };
  const applyList = (phases: Phase[]) => {
    const had = plan.phases.length > 0;
    commit(phases, phases[0].id);
    setModels(false);
    setAdding(null);
    setPicked(null);
    if (had) setMessage("Modelo aplicado. Use Desfazer para voltar.");
  };
  const undo = (
    <button
      type="button"
      className="phase-link phase-undo"
      aria-label="Desfazer"
      title="Desfazer"
      disabled={!p.canUndo || p.disabled}
      onClick={() => {
        setAdding(null);
        setPicked(null);
        setMessage("");
        p.undo();
      }}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M8 4L3.5 8.5 8 13M4 8.5h8a4.5 4.5 0 010 9H8" />
      </svg>
    </button>
  );
  if (!plan.phases.length)
    return (
      <div className="phase-editor">
        <div className="phase-bar">
          <span className="phase-muted">Nenhuma fase criada</span>
          <span className="phase-actions">
            {p.canUndo && undo}
            {p.actions}
          </span>
        </div>
        <fieldset className="phase-start" disabled={p.disabled}>
          <legend className="sr-only">Primeira fase</legend>
          <h4>Como o campeonato começa?</h4>
          <p>
            {registrationIds.length < 2
              ? "Inscreva pelo menos 2 equipes em Equipes e elencos para montar o formato."
              : `${registrationIds.length} equipes inscritas. Escolha a primeira fase; as outras vêm depois.`}
          </p>
          <div className="phase-cards">
            {phaseTypes.map((type) => (
              <button
                key={type}
                type="button"
                disabled={registrationIds.length < minimumTeams(type)}
                onClick={() => add(type, null)}
              >
                <TypeIcon type={type} />
                <b>{phaseTypeNames[type]}</b>
                <span>{typeHints[type]}</span>
              </button>
            ))}
          </div>
          <h5>Ou comece por um modelo pronto</h5>
          <Models registrationIds={registrationIds} choose={applyList} />
        </fieldset>
      </div>
    );
  return (
    <div className="phase-editor">
      <div className="phase-bar">
        <div
          ref={chips}
          className="phase-chips"
          role="group"
          aria-label="Fases"
        >
          {plan.phases.map((v, i) => (
            <span key={v.phase.id}>
              {i > 0 && (
                <span className="phase-arrow" aria-hidden="true">
                  →
                </span>
              )}
              <button
                type="button"
                className="phase-chip"
                aria-pressed={!adding && v === current}
                data-problem={shown(v) ? "true" : undefined}
                onClick={() => select(v.phase.id)}
              >
                {i + 1}. {v.name}
                {shown(v) && <span className="sr-only">, com pendência</span>}
              </button>
            </span>
          ))}
          {adding ? (
            <span>
              <span className="phase-arrow" aria-hidden="true">
                →
              </span>
              <span className="phase-chip" data-new="true">
                Nova fase
              </span>
            </span>
          ) : (
            <button
              type="button"
              className="phase-link"
              disabled={p.disabled}
              onClick={openNew}
            >
              + Fase
            </button>
          )}
        </div>
        <span className="phase-actions">
          {undo}
          <button
            type="button"
            className="phase-link"
            disabled={p.disabled}
            onClick={() => setModels(true)}
          >
            Modelos
          </button>
          {p.actions}
        </span>
      </div>
      <p role="status" className="phase-message">
        {message}
      </p>
      <div className="phase-workspace" data-whole={whole || undefined}>
        <fieldset
          className="phase-panel"
          disabled={p.disabled}
          aria-label="Configuração da fase"
        >
          {adding ? (
            <NewPhase
              sources={availableSources(plan)}
              value={adding.source}
              change={(source) => setAdding({ ...adding, source })}
              add={add}
              cancel={cancelNew}
            />
          ) : (
            <PhasePanel
              key={current.phase.id}
              item={current}
              sources={availableSources(plan, current.phase.id)}
              followed={plan.phases.some(
                (v) => v.phase.source?.phase === current.phase.id,
              )}
              next={
                plan.phases.find(
                  (v) =>
                    v.phase.source?.phase === current.phase.id &&
                    v.phase.source.who === nextSource(current),
                ) ?? null
              }
              problem={shown(current)}
              unplaced={
                current.phase.source
                  ? []
                  : plan.unplaced.map((id) => names.get(id) ?? "Equipe")
              }
              picked={picked ? names.get(picked)! : null}
              edit={edit}
              type={(type) => {
                if (type === current.phase.type) return;
                const refusal = typeRefusal(plan, current.phase.id, type);
                if (refusal) return setMessage(refusal);
                commit(
                  changeType(plan, current.phase.id, type, registrationIds),
                );
              }}
              groups={(count) =>
                commit(
                  setGroups(
                    applied(plan),
                    current.phase.id,
                    count,
                    registrationIds,
                  ),
                )
              }
              remove={() => {
                const left = removePhase(applied(plan), current.phase.id),
                  removed = plan.phases.length - left.length;
                commit(left, left.at(-1)?.id ?? null);
                setMessage(
                  `${removed > 1 ? "Fase e seguintes excluídas." : "Fase excluída."} Use Desfazer para voltar.`,
                );
              }}
              addNext={() =>
                add("knockout", {
                  phase: current.phase.id,
                  who: nextSource(current),
                })
              }
              draw={() => {
                commit(drawTeams(applied(plan), shuffled(registrationIds)));
                setPicked(null);
                setMessage("Equipes sorteadas.");
              }}
              include={() => commit(includeTeams(applied(plan), plan.unplaced))}
            />
          )}
        </fieldset>
        <PhaseCanvas
          plan={plan}
          labels={labels}
          selected={adding ? null : current.phase.id}
          select={select}
          move={move}
          whole={whole}
          onOverflow={setOverflows}
        />
      </div>
      <div className="phase-footer">
        <span>
          Total: {registrationIds.length - plan.unplaced.length} equipes,{" "}
          {plural(plan.phases.length, "fase", "fases")}, {gameCount(total)}.
        </span>
        {(overflows || whole) && (
          <button
            type="button"
            className="phase-link"
            onClick={() => setWhole(!whole)}
          >
            {whole ? "Voltar a configurar" : "Ver o desenho inteiro"}
          </button>
        )}
      </div>
      {models && (
        <AdminDialog
          title="Modelos prontos"
          open
          busy={false}
          iconClose
          closeOnBackdrop
          onClose={() => setModels(false)}
        >
          <Models registrationIds={registrationIds} choose={applyList} />
        </AdminDialog>
      )}
    </div>
  );
}
type SourceOption = ReturnType<typeof availableSources>[number];
const sourceOptions = (sources: SourceOption[]) =>
  sources.map((s) => ({
    value: `${s.phase}:${s.who}`,
    label: `${sourceLabels[s.who]}: ${s.name} (${s.count})`,
  }));
function readSource(value: string) {
  const [phase, who] = value.split(":");
  return { phase, who: who as PhaseSource };
}
function NewPhase({
  sources,
  value,
  change,
  add,
  cancel,
}: {
  sources: SourceOption[];
  value: string;
  change: (value: string) => void;
  add: (type: Phase["type"], source: Phase["source"]) => void;
  cancel: () => void;
}) {
  const count =
    sources.find((s) => `${s.phase}:${s.who}` === value)?.count ?? 0;
  return (
    <>
      <h4>Próxima fase</h4>
      <Choice
        label="Quem joga"
        stacked
        value={value}
        options={sourceOptions(sources)}
        change={change}
      />
      <span className="phase-label">Tipo da fase</span>
      <TypeTiles
        value={null}
        count={count}
        choose={(type) => add(type, readSource(value))}
      />
      <button type="button" className="phase-link" onClick={cancel}>
        Cancelar
      </button>
    </>
  );
}
function PhasePanel({
  item,
  sources,
  followed,
  next,
  problem,
  unplaced,
  picked,
  edit,
  type,
  groups,
  remove,
  addNext,
  draw,
  include,
}: {
  item: PlannedPhase;
  sources: SourceOption[];
  followed: boolean;
  next: PlannedPhase | null;
  problem: PhaseProblem | null;
  unplaced: string[];
  picked: string | null;
  edit: (change: Partial<Phase>, group?: string) => void;
  type: (type: Phase["type"]) => void;
  groups: (count: number) => void;
  remove: () => void;
  addNext: () => void;
  draw: () => void;
  include: () => void;
}) {
  const { phase, bracket } = item,
    total = item.entrants.length,
    smallest = Math.min(...item.groups.map((g) => g.length)),
    format = (key: keyof Phase["formats"], label: string) => (
      <Choice
        key={key}
        label={label}
        value={phase.formats[key] ?? "single"}
        options={formatOptions}
        change={(value) =>
          edit({
            formats: {
              ...phase.formats,
              [key]: value as NonNullable<Phase["formats"]["2"]>,
            },
          })
        }
      />
    );
  return (
    <>
      <div className="phase-name">
        <input
          type="text"
          maxLength={60}
          autoComplete="off"
          aria-label="Nome da fase"
          value={phase.name}
          placeholder={item.defaultName}
          onChange={(e) => edit({ name: e.target.value }, "name")}
        />
        <button
          type="button"
          aria-label="Excluir fase"
          title="Excluir fase"
          onClick={remove}
        >
          <svg viewBox="0 0 18 18" aria-hidden="true">
            <path d="M2.500 4.500h13M7 4V2h4v2M4 4.500l.8 11.500h8.400L14 4.500M7.500 7.500v5.500M10.500 7.500v5.500" />
          </svg>
        </button>
      </div>
      <span className="phase-label">Tipo da fase</span>
      <TypeTiles value={phase.type} count={total} choose={type} />
      {phase.source && (
        <Choice
          label="Quem joga"
          stacked
          value={`${phase.source.phase}:${phase.source.who}`}
          options={sourceOptions(sources)}
          change={(value) => edit({ source: readSource(value) })}
        />
      )}
      {!item.invalid && phase.type === "league" && (
        <Stepper
          label="Passam de fase"
          value={phase.advance}
          minimum={followed ? 2 : 0}
          maximum={total}
          // One team going on alone is not a phase.
          change={(value) =>
            edit({
              advance: value === 1 ? (phase.advance > 1 ? 0 : 2) : value,
            })
          }
        />
      )}
      {!item.invalid && phase.type === "groups" && (
        <>
          <Stepper
            label="Grupos"
            value={phase.groups}
            minimum={2}
            maximum={Math.min(32, total >> 1)}
            change={groups}
          />
          <Stepper
            label="Passam por grupo"
            value={phase.advance}
            minimum={1}
            maximum={smallest}
            change={(advance) => edit({ advance })}
          />
          {phase.advance < 5 && (
            <Stepper
              label={`Melhores ${["segundos", "terceiros", "quartos", "quintos"][phase.advance - 1]}`}
              value={phase.best}
              minimum={0}
              maximum={Math.max(0, maximumBest(item.groups, phase.advance))}
              change={(best) => edit({ best })}
            />
          )}
        </>
      )}
      {item.groups.length > 0 && (
        <>
          <span className="phase-label">Turnos</span>
          <div className="phase-turns" role="group" aria-label="Turnos">
            {([1, 2] as const).map((turns) => (
              <button
                key={turns}
                type="button"
                aria-pressed={phase.turns === turns}
                onClick={() => edit({ turns })}
              >
                {turns === 1 ? "Único" : "Ida e volta"}
              </button>
            ))}
          </div>
        </>
      )}
      {bracket?.kind === "single" && (
        <>
          {item.canCross && (
            <Choice
              label="Confrontos"
              stacked
              value={phase.crossed ? "crossed" : "seeds"}
              options={[
                { value: "seeds", label: "Pela campanha geral (1º × último)" },
                { value: "crossed", label: "Entre os grupos (1º A × 2º B)" },
              ]}
              change={(value) => edit({ crossed: value === "crossed" })}
            />
          )}
          <span className="phase-label">Jogos por confronto</span>
          {bracket.rounds.map((r) => format(String(r.count) as "2", r.name))}
          {bracket.total > 1 && (
            <Choice
              label="Vai até"
              value={String(phase.until || bracket.total)}
              options={Array.from({ length: bracket.total }, (_, i) => {
                const last = i === bracket.total - 1;
                return {
                  value: String(i + 1),
                  label: `${roundName(2 ** (bracket.total - i))}${last && followed ? " (exclua as fases seguintes)" : ""}`,
                  disabled: last && followed,
                };
              })}
              change={(value) =>
                edit({
                  until: Number(value) === bracket.total ? 0 : Number(value),
                })
              }
            />
          )}
          {bracket.rounds.length === bracket.total &&
            bracket.rounds.at(-2)?.matches.length === 2 && (
              <label className="phase-check">
                <input
                  type="checkbox"
                  checked={phase.thirdPlace}
                  onChange={(e) => edit({ thirdPlace: e.target.checked })}
                />
                Disputa de 3º lugar
              </label>
            )}
        </>
      )}
      {bracket?.kind === "double" && (
        <>
          <span className="phase-label">Jogos por confronto</span>
          {format("bracket", "Confrontos")}
          {format("final", "Final")}
        </>
      )}
      {!phase.source && phase.type !== "league" && !item.invalid && (
        <p className="phase-tip">
          <button type="button" className="phase-link" onClick={draw}>
            Sortear
          </button>
          {picked
            ? `Agora clique em quem troca com ${picked}.`
            : "Ou arraste uma equipe sobre a outra para trocar."}
        </p>
      )}
      {unplaced.length > 0 && (
        <div className="phase-status" data-tone="warning">
          <b>
            {plural(
              unplaced.length,
              "equipe fora do formato",
              "equipes fora do formato",
            )}
          </b>
          <br />
          {unplaced.join(", ")}.
          <button type="button" onClick={include}>
            {unplaced.length > 1 ? "Incluir equipes" : "Incluir equipe"}
          </button>
        </div>
      )}
      <PhaseStatus
        item={item}
        next={next}
        problem={problem}
        addNext={addNext}
      />
    </>
  );
}
function PhaseStatus({
  item,
  next,
  problem,
  addNext,
}: {
  item: PlannedPhase;
  next: PlannedPhase | null;
  problem: PhaseProblem | null;
  addNext: () => void;
}) {
  const total = item.entrants.length,
    who = nextSource(item),
    count = item.outputs[who].length,
    notices = item.notices.length > 0 && (
      <div className="phase-status" data-tone="warning">
        {item.notices.map((notice) => (
          <p key={notice}>{notice}</p>
        ))}
      </div>
    );
  if (item.problem)
    return (
      <>
        <div className="phase-status" data-tone={problem ? "warning" : "ok"}>
          <b>
            {problem
              ? item.problem.title
              : item.problem.title.replace(" sem próxima fase", "")}
          </b>
          <br />
          {item.problem.detail}
          {item.problem.addNext && (
            <button type="button" onClick={addNext}>
              Adicionar mata-mata
            </button>
          )}
        </div>
        {notices}
      </>
    );
  if (item.bracket && !count) {
    const entry = bracketEntry(total);
    return entry.includes("direto") ? (
      <div className="phase-status" data-tone="ok">
        <b>{total} equipes</b>
        <br />
        {item.bracket.kind === "double"
          ? entry.replace(/direto .*/u, "direto na rodada 2")
          : entry}
        .
      </div>
    ) : null;
  }
  if (!count)
    return (
      <div className="phase-status" data-tone="ok">
        <b>
          {item.offset
            ? `O 1º colocado fica em ${item.offset + 1}º lugar`
            : "O 1º colocado é o campeão"}
        </b>
      </div>
    );
  return (
    <>
      <div className="phase-status" data-tone="ok">
        <b>
          {who === "winners"
            ? plural(count, "vencedor", "vencedores")
            : plural(count, "classificado", "classificados")}
        </b>
        <br />
        {next?.bracket ? bracketEntry(count) : `Vão para “${next?.name}”`}.
      </div>
      {notices}
    </>
  );
}

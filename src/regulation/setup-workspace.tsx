import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import {
  buildCompetitionDefinition,
  competitionSetupSchema,
  defaultCompetitionSetup,
  type CompetitionSetup,
} from "./format";
import {
  competitionSetupViewSchema,
  competitionSetupResultSchema,
  type CompetitionSetupView,
  type SaveCompetitionSetup,
} from "./setup-contract";
import { definitionKey } from "./draft-contract";
import { SetupOptions } from "./setup-options";
import { TiePanel } from "./tie-panel";
import { SetupStandings } from "./setup-standings";
import { LegacySetupEditor } from "./setup-legacy-editor";
import { PhaseEditor } from "./phase-editor";
import { phasesFromSetup } from "./phase-edits";
import { formatIdentifiers } from "./phase-definition";
import { planPhases, type PhasePlan } from "./phases";
import { RegularScheduleEditor } from "./regular-schedule-editor";
import "./setup.css";
type Props = {
  disputeId: string;
  enabled: boolean;
  guard: { current: () => boolean };
  onSessionLost: () => void;
  onSaved: () => void;
};
/** Without a saved format there is no phase yet: the screen starts by asking. */
function opened(view: CompetitionSetupView): CompetitionSetup {
  const document = structuredClone(view.document);
  if (document.mode === "standard")
    document.phases = view.version
      ? phasesFromSetup(
          document,
          view.registrations.map((r) => r.id),
        )
      : [];
  return document;
}
/** Choices made by hand for groups and games that no longer exist are dropped. */
async function withoutLeftovers(
  disputeId: string,
  document: CompetitionSetup,
  view: CompetitionSetupView,
) {
  const { definition } = await buildCompetitionDefinition(disputeId, document, {
      registrationIds: view.registrations.map((r) => r.id),
      games: view.games,
    }),
    groups = new Set(
      definition.groupPhases.flatMap((p) => p.groups.map((g) => g.id)),
    ),
    series = new Set(definition.series.map((s) => s.id)),
    next = structuredClone(document);
  next.assignments = next.assignments.filter((a) =>
    a.kind === "group"
      ? groups.has(a.groupId)
      : a.kind === "series"
        ? series.has(a.seriesId)
        : true,
  );
  next.manualEntrants = Object.fromEntries(
    Object.entries(next.manualEntrants).filter(
      ([id, e]) => series.has(id) && (e.home || e.away),
    ),
  );
  next.tieDecisions = next.tieDecisions.filter((d) => groups.has(d.groupId));
  next.tieNotes = next.tieNotes.filter((n) =>
    next.tieDecisions.some((d) => d.id === n.id),
  );
  for (const p of next.phases ?? [])
    if (!p.manualOrder?.length) delete p.manualOrder;
  return next;
}
/** Teams already defined by the results, by their place in the drawing. */
async function knownTeams(view: CompetitionSetupView, plan: PhasePlan) {
  const known = new Map<string, string>(),
    names = new Map(view.registrations.map((r) => [r.id, r.name])),
    groups = new Map(
      view.definition.groupPhases.flatMap((p) =>
        p.groups.map((g) => [g.id, g.registrationIds]),
      ),
    ),
    series = new Map(view.projection.series.map((s) => [s.id, s]));
  for (const { phase, groups: slots, bracket } of plan.phases) {
    const uid = await formatIdentifiers(view.disputeId, phase.id);
    if (phase.source)
      slots.forEach((_, i) =>
        groups
          .get(uid(100 + i))
          ?.forEach((id, n) =>
            known.set(`${phase.id}:${i}:${n}`, names.get(id) ?? "Equipe"),
          ),
      );
    const keys = !bracket
      ? []
      : bracket.kind === "double"
        ? bracket.matches.map((m) => m.key)
        : [...bracket.rounds.flatMap((r) => r.matches.map((m) => m.key)), 9000];
    for (const key of keys)
      for (const side of ["home", "away"] as const) {
        const id = series.get(uid(key))?.[side].registrationId;
        if (id)
          known.set(`${phase.id}:${key}:${side}`, names.get(id) ?? "Equipe");
      }
  }
  return known;
}
export function CompetitionSetupWorkspace(props: Props) {
  const [view, setView] = useState<CompetitionSetupView | null>(null),
    [document, setDocument] = useState<CompetitionSetup | null>(null),
    [baseline, setBaseline] = useState(""),
    [compiled, setCompiled] = useState<Awaited<
      ReturnType<typeof buildCompetitionDefinition>
    > | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [conflict, setConflict] = useState(false),
    [needsReload, setNeedsReload] = useState(false),
    [draftLocked, setDraftLocked] = useState(false),
    [scheduleLocked, setScheduleLocked] = useState(false),
    [tieEditing, setTieEditing] = useState(false),
    [history, setHistory] = useState<CompetitionSetup[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [tried, setTried] = useState(false),
    [known, setKnown] = useState<ReadonlyMap<string, string>>(new Map());
  const pending = useRef<SaveCompetitionSetup | null>(null),
    lastGroup = useRef(""),
    /** Version being edited, while there is something not saved. */
    unsaved = useRef<number | null>(null),
    alive = useRef(true),
    draftGuard = useRef(() => true),
    scheduleGuard = useRef(() => true),
    errorRef = useRef<HTMLParagraphElement>(null),
    standingsId = useId(),
    path = `/api/competition-setups/${props.disputeId}`;
  const dirty = !!document && definitionKey(document) !== baseline,
    locked = busy || uncertain || needsReload || !props.enabled,
    // While generated games are being saved, the format must stay as it is:
    // the batch ends with reload(), which would discard edits made meanwhile.
    formLocked = locked || scheduleLocked,
    registrationIds = useMemo(
      () => view?.registrations.map((r) => r.id) ?? [],
      [view],
    ),
    plan = useMemo(
      () => planPhases(document?.phases ?? [], registrationIds),
      [document?.phases, registrationIds],
    );
  useEffect(() => {
    unsaved.current = view && (dirty || uncertain) ? view.version : null;
  });
  function report(e: unknown) {
    if (!alive.current) return;
    setError(
      e instanceof Error
        ? e.message
        : "Não foi possível confirmar a configuração.",
    );
    if (isSessionFailure(e)) props.onSessionLost();
  }
  function accept(next: CompetitionSetupView, preserve = false) {
    if (next.disputeId !== props.disputeId) throw Error("Contexto inesperado.");
    const document = opened(next);
    setView(next);
    setBaseline(definitionKey(document));
    if (!preserve) {
      setDocument(document);
      setHistory([]);
      lastGroup.current = "";
      setTried(false);
    }
    setConflict(false);
    setNeedsReload(false);
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!props.enabled) return;
    const controller = new AbortController();
    void api(path, competitionSetupViewSchema, undefined, controller.signal)
      .then((next) => {
        // Edits survive a visit to another area, such as adding a team.
        if (!controller.signal.aborted)
          accept(next, unsaved.current === next.version);
      })
      .catch((e) => {
        if (!controller.signal.aborted) report(e);
      });
    return () => controller.abort();
  }, [path, props.enabled]);
  useEffect(() => {
    if (!view || !document) return;
    let current = true;
    if (document.phases?.length === 0) {
      setCompiled(null);
      return;
    }
    void buildCompetitionDefinition(props.disputeId, document, {
      registrationIds: view.registrations.map((r) => r.id),
      games: view.games,
    })
      .then((value) => {
        if (current) setCompiled(value);
      })
      .catch(() => {
        if (current) setCompiled(null);
      });
    return () => {
      current = false;
    };
  }, [view, document, props.disputeId]);
  // The drawing names the teams of later phases as soon as they are known.
  useEffect(() => {
    let current = true;
    if (!view?.version || dirty) setKnown(new Map());
    else
      void knownTeams(view, plan).then((value) => {
        if (current) setKnown(value);
      });
    return () => {
      current = false;
    };
  }, [view, dirty, plan]);
  useEffect(() => {
    props.guard.current = () =>
      !busy &&
      scheduleGuard.current() &&
      draftGuard.current() &&
      (!(dirty || uncertain) ||
        window.confirm(
          uncertain
            ? "Há um envio sem confirmação. Deseja sair e conferir a configuração depois?"
            : "Há alterações não salvas na configuração. Deseja descartá-las e sair?",
        ));
    return () => {
      props.guard.current = () => true;
    };
  });
  useEffect(() => {
    if (!dirty && !uncertain) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, uncertain]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  function change(f: (d: CompetitionSetup) => void, group = "") {
    if (formLocked || !document) return;
    const next = structuredClone(document);
    f(next);
    // Typing a name is one step to undo, not one per letter.
    if (!group || group !== lastGroup.current)
      setHistory((old) => [...old.slice(-59), document]);
    lastGroup.current = group;
    setDocument(next);
    setStatus("");
    setError("");
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous || formLocked) return;
    setDocument(previous);
    setHistory(history.slice(0, -1));
    lastGroup.current = "";
    setStatus("");
    setError("");
  }
  async function reload(preserve = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      accept(await api(path, competitionSetupViewSchema), preserve);
    } catch (e) {
      report(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !view ||
      !document ||
      busy ||
      conflict ||
      needsReload ||
      tieEditing ||
      draftLocked ||
      scheduleLocked
    )
      return;
    if (!pending.current) {
      const invalid =
        event.currentTarget.querySelector<HTMLInputElement>(":invalid");
      if (invalid) {
        let node: HTMLElement | null = invalid.parentElement;
        while (node) {
          if (node instanceof HTMLDetailsElement) node.open = true;
          node = node.parentElement;
        }
        invalid.reportValidity();
        return;
      }
      const blocked = plan.phases.find((p) => p.problem);
      if (blocked) {
        const { title } = blocked.problem!;
        setTried(true);
        setSelected(blocked.phase.id);
        setError(
          `Não foi salvo. ${blocked.name}: ${title[0].toLocaleLowerCase("pt-BR")}${title.slice(1)}.`,
        );
        return;
      }
      const parsed = competitionSetupSchema.safeParse(
        document.mode === "custom"
          ? document
          : await withoutLeftovers(props.disputeId, document, view).catch(
              () => document,
            ),
      );
      if (!parsed.success) {
        setError(
          "Preencha os campos e confira as equipes selecionadas. Uma estrutura livre incompleta pode ser guardada como rascunho.",
        );
        return;
      }
      pending.current = {
        commandId: crypto.randomUUID(),
        disputeId: props.disputeId,
        expectedVersion: view.version,
        expectedContextFingerprint: view.contextFingerprint,
        document: parsed.data,
      };
    }
    setBusy(true);
    setError("");
    const c = pending.current;
    try {
      const receipt = await api(path, competitionSetupResultSchema, c);
      if (
        receipt.commandId !== c.commandId ||
        receipt.disputeId !== c.disputeId ||
        receipt.version !== c.expectedVersion + 1
      )
        throw new ApiFailure(
          503,
          "Não foi possível conferir a resposta. Repita o mesmo envio.",
        );
      if (!alive.current) return;
      pending.current = null;
      setUncertain(false);
      setBaseline(definitionKey(c.document));
      setDocument(structuredClone(c.document));
      setView({
        ...view,
        version: receipt.version,
        savedAt: receipt.savedAt,
        document: c.document,
      });
      setStatus("Formato salvo");
      setNeedsReload(true);
      props.onSaved();
      try {
        accept(await api(path, competitionSetupViewSchema));
      } catch {
        if (alive.current)
          setError(
            "Formato salvo. Recarregue os dados para atualizar a classificação.",
          );
      }
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiFailure && [400, 409, 413].includes(e.status)) {
        pending.current = null;
        setUncertain(false);
        setConflict(e.status === 409);
      } else setUncertain(true);
      report(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  if (!view || !document)
    return (
      <section className="competition-setup">
        <h3 className="sr-only">Formato e classificação</h3>
        {error ? (
          <>
            <p role="alert" ref={errorRef} tabIndex={-1}>
              {error}
            </p>
            <button type="button" onClick={() => void reload()}>
              Recarregar configuração
            </button>
          </>
        ) : (
          <p role="status">Carregando configuração…</p>
        )}
      </section>
    );
  const definition = compiled?.definition ?? view.definition,
    names = new Map(view.registrations.map((r) => [r.id, r.name])),
    custom = document.mode === "custom",
    saveDisabled =
      busy ||
      needsReload ||
      conflict ||
      tieEditing ||
      draftLocked ||
      scheduleLocked ||
      !props.enabled ||
      (!dirty && !uncertain) ||
      (!custom && !plan.phases.length),
    state = busy
      ? "Salvando…"
      : uncertain
        ? "Envio não confirmado"
        : status ||
          (dirty
            ? "Alterações não salvas"
            : view.version
              ? "Formato salvo"
              : ""),
    actions = (
      <>
        <span
          role="status"
          className={uncertain ? "setup-state" : "setup-state sr-only"}
        >
          {state}
        </span>
        <button type="submit" className="setup-save" disabled={saveDisabled}>
          {uncertain
            ? "Repetir envio"
            : !dirty && view.version
              ? "Salvo"
              : "Salvar"}
        </button>
      </>
    ),
    // Without results the drawing already lists every team.
    results =
      !!view.version &&
      (staleTies(view) ||
        view.projection.groupPhases.some((p) =>
          p.groups.some((g) => g.standings.status !== "empty"),
        ) ||
        view.projection.series.some((s) => s.result?.gamesPlayed));
  return (
    <section className="competition-setup" aria-label="Formato e classificação">
      <h3 className="sr-only">Formato e classificação</h3>
      {error && (
        <p role="alert" ref={errorRef} tabIndex={-1} className="setup-error">
          {error}
        </p>
      )}
      {(conflict || needsReload) && (
        <button
          type="button"
          className="setup-link"
          disabled={busy}
          onClick={() => void reload(conflict)}
        >
          Recarregar dados
        </button>
      )}
      <form onSubmit={(event) => void save(event)} noValidate>
        {custom ? (
          <>
            <div className="setup-savebar">
              <p>Formato personalizado</p>
              <div>{actions}</div>
            </div>
            <div className="setup-notice">
              <p>
                O formato existente foi preservado. Para editá-lo, abra “Formato
                personalizado”.
              </p>
              <button
                type="button"
                className="setup-link"
                disabled={formLocked || draftLocked}
                onClick={() =>
                  change((d) => {
                    const next = defaultCompetitionSetup();
                    next.occurrenceRules = d.occurrenceRules;
                    Object.assign(d, next, { phases: [] });
                  })
                }
              >
                Montar o formato por fases
              </button>
            </div>
            <fieldset className="setup-advanced" disabled={formLocked}>
              <legend className="sr-only">Formato personalizado</legend>
              <LegacySetupEditor
                disputeId={props.disputeId}
                baseRegulationVersion={view.legacyRegulationVersion}
                guard={draftGuard}
                onLock={setDraftLocked}
                definition={document.customDefinition!}
                disabled={locked}
                onSessionLost={props.onSessionLost}
                onChange={(definition) =>
                  change((d) => {
                    d.customDefinition = definition;
                  })
                }
              />
            </fieldset>
          </>
        ) : (
          <PhaseEditor
            phases={document.phases ?? []}
            registrations={view.registrations}
            known={known}
            disabled={formLocked}
            canUndo={history.length > 0}
            undo={undo}
            change={(phases, group) =>
              change((d) => {
                d.phases = phases;
              }, group)
            }
            tried={tried}
            selected={selected}
            select={setSelected}
            actions={actions}
          />
        )}
        {results && (
          <section className="setup-standings" aria-labelledby={standingsId}>
            <h4 id={standingsId}>Classificação atual</h4>
            {dirty && (
              <p className="setup-hint">
                Salve o formato para atualizar esta classificação.
              </p>
            )}
            <fieldset
              className="setup-tie-controls regulation"
              disabled={formLocked || dirty || !view.version}
            >
              <legend className="sr-only">Desempates</legend>
              <TiePanel
                playedOnly
                value={view.projection}
                definition={view.definition}
                names={names}
                onEditingChange={setTieEditing}
                change={(fn) => {
                  const next = structuredClone(view.definition);
                  fn(next);
                  change((d) => {
                    if (d.mode === "custom") d.customDefinition = next;
                    else {
                      d.tieDecisions = next.tieDecisions ?? [];
                      d.tieNotes = next.tieNotes ?? [];
                    }
                  });
                }}
              />
            </fieldset>
            <SetupStandings
              value={view.projection}
              definition={view.definition}
              names={names}
            />
          </section>
        )}
        {!custom && plan.phases.length > 0 && (
          <fieldset className="setup-advanced">
            <legend className="sr-only">Jogos e regras</legend>
            <details>
              <summary>
                <span>Gerar confrontos</span>
              </summary>
              <RegularScheduleEditor
                view={view}
                dirty={dirty || !view.version}
                disabled={locked}
                guard={scheduleGuard}
                onLock={setScheduleLocked}
                onSessionLost={props.onSessionLost}
                onSaved={async () => {
                  props.onSaved();
                  await reload();
                }}
              />
            </details>
            <fieldset className="setup-advanced" disabled={formLocked}>
              <legend className="sr-only">Outras opções</legend>
              <SetupOptions
                document={document}
                view={view}
                definition={definition}
                plan={plan}
                change={change}
                disabled={formLocked}
              />
              <details>
                <summary>
                  <span>Estrutura livre</span>
                </summary>
                <button
                  type="button"
                  className="setup-link"
                  onClick={() =>
                    change((d) => {
                      d.mode = "custom";
                      delete d.phases;
                      d.customDefinition = {
                        registrationIds: view.registrations.map((r) => r.id),
                        occurrenceRules: d.occurrenceRules,
                        ...(d.transfers ? { transfers: d.transfers } : {}),
                        groupPhases: [],
                        knockoutPhases: [],
                        series: [],
                      };
                    })
                  }
                >
                  Configurar estrutura livre
                </button>
              </details>
            </fieldset>
          </fieldset>
        )}
      </form>
    </section>
  );
}
/** Decisions that no longer apply need a review, with or without results. */
const staleTies = (view: CompetitionSetupView) =>
  view.projection.groupPhases.some((p) =>
    p.groups.some((g) => g.staleTieDecisionIds?.length),
  );

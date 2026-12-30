import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import { gameSnapshotSchema, type GameSnapshot } from "../games/contract";
import {
  staffListingSchema,
  type StaffSnapshot,
} from "../people/staff-contract";
import {
  publicationPdfResultSchema,
  publicationStateSchema,
  type PublicationState,
} from "../publication/data-contract";
import {
  confirmPdfSchema,
  type ConfirmPdf,
} from "../publication/pdf-confirmation";
import type { PublicPdfGame } from "../publication/pdf-contract";
import { PublicGameView } from "../publication/public-page";
import "../publication/public-view.css";
import { PdfContextPicker, type PdfContext } from "./context-picker";
import {
  creationSummary,
  GameFields,
  shortDate,
  TeamFields,
} from "./import-fields";
import {
  buildConfirmation,
  initialLineup,
  lineupProblems,
  previewGame,
  type Lineup,
} from "./import-plan";
import { pdfSetupContextSchema, type PdfSetupContext } from "./setup-contract";
import {
  buildSetup,
  initialEdits,
  planSetup,
  rowKey,
  type SetupEdits,
  type SetupPlan,
} from "./setup-plan";
import {
  pdfReviewSnapshotSchema,
  type PdfReviewDocument,
  type PdfReviewSnapshot,
  type PdfSourceListItem,
} from "./source-contract";

type Props = {
  sourceId: string;
  contexts: PdfContext[];
  onContexts: (rows: PdfContext[]) => void;
  enabled: boolean;
  guard: { current: () => boolean };
  /** Another document waiting for its confirmation. */
  next: PdfSourceListItem | null;
  onNext: (id: string) => void;
  onSessionLost: () => void;
  onSaved: () => void;
  onBack: () => void;
};
type Destination = {
  key: string;
  game: GameSnapshot | null;
  state: PublicationState | null;
  staff: StaffSnapshot[];
};
type Step = "check" | "preview" | "edit";
const sides = [0, 1] as const;
const day = (value: string | null) => (value ? shortDate(value) : "sem data");

async function allStaff(registrationId: string, signal: AbortSignal) {
  const items: StaffSnapshot[] = [];
  for (let offset = 0; ; offset += 20) {
    const page = await api(
      `/api/staff?registrationId=${registrationId}&activeOnly=0&offset=${offset}`,
      staffListingSchema,
      undefined,
      signal,
    );
    items.push(...page.items);
    if (!page.hasMore) return items;
  }
}

function jerseyProblems(
  parsed: PdfReviewSnapshot["source"]["parsed"],
  plan: SetupPlan,
) {
  return sides.flatMap((side) => {
    const jerseys = plan.rows
      .filter((r) => r.side === side)
      .map((r) => r.jersey);
    return jerseys.some((j) => !/^(00|0|[1-9][0-9]?)$/u.test(j))
      ? [`${parsed.teams[side].name}: há camisa inválida.`]
      : new Set(jerseys).size !== jerseys.length
        ? [`${parsed.teams[side].name}: há camisa repetida.`]
        : [];
  });
}

/** What the reviewer should know before confirming; the page itself shows the rest. */
function notices(
  snapshot: PdfReviewSnapshot,
  plan: SetupPlan,
  lineup: Lineup,
  destination: Destination,
  context: PdfSetupContext,
): string[] {
  const { parsed } = snapshot.source,
    { game, state } = destination,
    created = creationSummary(plan),
    pdfDate = parsed.scheduledLocal.slice(0, 10),
    renamed = plan.rows.flatMap((r) => {
      const person = context.people.find((p) => r.choice === `person:${p.id}`),
        score = r.compatible.find((c) => c.person.id === person?.id)?.score;
      return person && score !== 1
        ? [`#${r.jersey} ${r.source.name} → ${person.name}`]
        : [];
    }),
    coachless = sides
      .filter((side) => lineup.staff[side].coach === "unknown")
      .map((side) => parsed.teams[side].name);
  return [
    ...(state?.published
      ? [
          `Este jogo já tem resultado publicado (${state.published.source.kind === "pdf" ? "PDF" : "súmula"}). Confirmar substitui o que está no ar.`,
        ]
      : []),
    ...(created ? [`Será criado junto: ${created}.`] : []),
    ...(game && game.date !== pdfDate
      ? [
          `Data no PDF: ${day(pdfDate)}. No jogo cadastrado: ${day(game.date)}. Vale a do cadastro.`,
        ]
      : []),
    ...(game?.number && parsed.gameNumber && game.number !== parsed.gameNumber
      ? [
          `Número no PDF: ${parsed.gameNumber}. No jogo cadastrado: ${game.number}. Vale o do cadastro.`,
        ]
      : []),
    ...(renamed.length
      ? [`Nome diferente no cadastro: ${renamed.join("; ")}.`]
      : []),
    ...(coachless.length
      ? [
          `Técnico não informado no PDF: ${coachless.join(" e ")}. Use Editar para escolher.`,
        ]
      : []),
    ...parsed.warnings,
  ];
}

/** Import of one box score: only the doubts are asked, then the game as it will be published. */
export function PdfImportPanel(props: Props) {
  const [snapshot, setSnapshot] = useState<PdfReviewSnapshot | null>(null),
    [doc, setDoc] = useState<PdfReviewDocument | null>(null),
    [context, setContext] = useState<PdfSetupContext | null>(null),
    [destination, setDestination] = useState<Destination | null>(null),
    [edits, setEdits] = useState<SetupEdits | null>(null),
    [ownLineup, setOwnLineup] = useState<Lineup | null>(null),
    [chosen, setChosen] = useState<Step | null>(null),
    [state, setState] = useState<"idle" | "sending" | "uncertain" | "done">(
      "idle",
    ),
    [error, setError] = useState(""),
    [touched, setTouched] = useState(false),
    [epoch, setEpoch] = useState(0);
  const pending = useRef<ConfirmPdf | null>(null),
    /** Changes survive a reload while the saved review is still the same. */
    latest = useRef<{ version: number; doc: PdfReviewDocument } | null>(null),
    heading = useRef<HTMLHeadingElement>(null),
    alert = useRef<HTMLParagraphElement>(null);
  if (snapshot && doc) latest.current = { version: snapshot.version, doc };
  const disputeId = doc?.disputeId,
    target = props.contexts.find((c) => c.id === disputeId),
    unsafe = state === "sending" || state === "uncertain";
  function report(e: unknown, fallback: string) {
    if (isSessionFailure(e)) props.onSessionLost();
    else setError(e instanceof ApiFailure ? e.message : fallback);
  }
  useEffect(() => {
    const c = new AbortController();
    setSnapshot(null);
    setDoc(null);
    void api(
      `/api/pdf-sources/${props.sourceId}/review`,
      pdfReviewSnapshotSchema,
      undefined,
      c.signal,
    )
      .then((s) => {
        setSnapshot(s);
        setDoc(
          latest.current?.version === s.version
            ? latest.current.doc
            : s.document,
        );
        setEdits((old) => old ?? initialEdits(s));
      })
      .catch((e) => {
        if (!c.signal.aborted) report(e, "Não foi possível abrir o PDF.");
      });
    return () => c.abort();
  }, [props.sourceId, epoch]);
  useEffect(() => {
    setContext(null);
    if (!disputeId) return;
    const c = new AbortController();
    void api(
      `/api/pdf-sources/${props.sourceId}/setup?disputeId=${disputeId}`,
      pdfSetupContextSchema,
      undefined,
      c.signal,
    )
      .then(setContext)
      .catch((e) => {
        if (!c.signal.aborted)
          report(e, "Não foi possível comparar o PDF com os cadastros.");
      });
    return () => c.abort();
  }, [props.sourceId, disputeId, epoch]);

  const gender = target?.gender,
    plan = useMemo(
      () =>
        snapshot && doc && context && edits && gender
          ? planSetup(snapshot, doc, context, edits, gender)
          : null,
      [snapshot, doc, context, edits, gender],
    ),
    // What the PDF alone could not settle, before any choice made here.
    untouched = useMemo(
      () =>
        snapshot && doc && context && edits && gender
          ? planSetup(
              snapshot,
              doc,
              context,
              { ...initialEdits(snapshot), teams: edits.teams },
              gender,
            )
          : null,
      [snapshot, doc, context, edits?.teams, gender],
    ),
    gameId = plan?.game.startsWith("game:") ? plan.game.slice(5) : null,
    key = plan ? JSON.stringify([gameId, plan.registrations, epoch]) : null;
  useEffect(() => {
    if (!plan || !key) return;
    const c = new AbortController();
    void Promise.all([
      gameId
        ? api(`/api/games/${gameId}`, gameSnapshotSchema, undefined, c.signal)
        : null,
      gameId
        ? api(
            `/api/games/${gameId}/publication`,
            publicationStateSchema,
            undefined,
            c.signal,
          )
        : null,
      Promise.all(
        plan.registrations.flatMap((id) =>
          id ? [allStaff(id, c.signal)] : [],
        ),
      ),
    ])
      .then(([game, state, staff]) =>
        setDestination({ key, game, state, staff: staff.flat() }),
      )
      .catch((e) => {
        if (!c.signal.aborted) report(e, "Não foi possível abrir o jogo.");
      });
    return () => c.abort();
  }, [key]);
  const ready = destination?.key === key ? destination : null;
  const firstLineup = useMemo(() => {
      if (!snapshot || !doc || !plan || !ready) return null;
      const own = snapshot.version > 0 && doc.gameId === gameId;
      return initialLineup(
        snapshot.source.parsed,
        { ...doc, invertSides: plan.invertSides },
        own ? (ready.state?.published ?? null) : null,
        ready.staff,
      );
    }, [snapshot, doc, plan?.invertSides, ready]),
    lineup = ownLineup ?? firstLineup;
  const parsed = snapshot?.source.parsed,
    problems =
      plan && lineup && parsed
        ? [
            ...plan.problems,
            ...jerseyProblems(parsed, plan),
            ...sides.flatMap((side) => lineupProblems(parsed, lineup, side)),
          ]
        : [];
  const doubts = useMemo(() => {
    if (!untouched || !snapshot || !firstLineup) return null;
    return {
      rows: new Set(
        untouched.rows
          .filter((r) => r.blocked || r.choice === "new")
          .map((r) => r.key),
      ),
      // One open team keeps both visible: the game depends on the pair.
      teams: untouched.teams.some((t) => !t) || !!edits?.teams.some(Boolean),
      game: !untouched.game,
      lineup: sides.map(
        (side) =>
          lineupProblems(snapshot.source.parsed, firstLineup, side).length > 0,
      ),
    };
  }, [untouched, snapshot, firstLineup, edits?.teams]);
  const asks =
      !!doubts &&
      (doubts.rows.size > 0 ||
        doubts.teams ||
        doubts.game ||
        doubts.lineup.some(Boolean)),
    step: Step = chosen ?? (asks ? "check" : "preview");
  const result = useMemo<{
    command: ConfirmPdf;
    page: PublicPdfGame;
  } | null>(() => {
    if (
      step !== "preview" ||
      problems.length ||
      !snapshot ||
      !doc ||
      !context ||
      !edits ||
      !plan ||
      !lineup ||
      !ready ||
      !target
    )
      return null;
    try {
      const command = confirmPdfSchema.parse(
        buildConfirmation({
          snapshot,
          setup: buildSetup(
            snapshot,
            doc,
            context,
            edits,
            plan,
            target.gender,
            "",
          ),
          lineup,
          game: ready.game,
          publicationVersion: ready.state?.version ?? 0,
          reason: "",
        }),
      );
      return {
        command,
        page: previewGame(command, {
          snapshot,
          context,
          game: ready.game,
          staff: ready.staff,
          gender: target.gender,
          label: target.label.split(" · ").slice(1).join(" · ") || target.label,
        }),
      };
    } catch {
      return null;
    }
  }, [
    step,
    problems.join(),
    snapshot,
    doc,
    context,
    edits,
    plan,
    lineup,
    ready,
    target,
  ]);

  const loading = !snapshot || !plan || !lineup || !ready || !doubts;
  useEffect(() => {
    props.guard.current = () =>
      state !== "sending" &&
      (!(state === "uncertain" || (touched && state !== "done")) ||
        window.confirm(
          "Há mudanças deste PDF ainda não publicadas ou um envio não confirmado. Deseja sair?",
        ));
    return () => {
      props.guard.current = () => true;
    };
  });
  useEffect(() => {
    if (!unsafe && !(touched && state !== "done")) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsafe, touched, state]);
  useEffect(() => {
    if (error) alert.current?.focus();
    else if (props.enabled && !loading) heading.current?.focus();
  }, [error, props.enabled, loading, step, state === "done"]);

  const change = (patch: Partial<SetupEdits>) => {
    setTouched(true);
    setEdits((old) => old && { ...old, ...patch });
  };
  const editLineup = (update: (old: Lineup) => Lineup) => {
    if (!lineup) return;
    setTouched(true);
    setOwnLineup(update(lineup));
  };
  function retarget(id: string) {
    if (!doc || !snapshot) return;
    setTouched(true);
    setDoc({
      ...doc,
      disputeId: id,
      gameId: null,
      invertSides: false,
      mappings: doc.mappings.map((m) => ({ ...m, rosterEntryId: null })),
    });
    setEdits(initialEdits(snapshot));
    setOwnLineup(null);
  }
  function go(next: Step) {
    setError("");
    setChosen(next);
  }
  function reload() {
    setError("");
    setChosen(null);
    setEpoch((v) => v + 1);
  }
  async function confirm() {
    if (state === "sending" || !props.enabled) return;
    pending.current ??= result?.command ?? null;
    if (!pending.current) return;
    setState("sending");
    setError("");
    try {
      await api(
        `/api/pdf-sources/${props.sourceId}/confirm`,
        publicationPdfResultSchema,
        pending.current,
      );
      pending.current = null;
      setState("done");
      props.onSaved();
    } catch (e) {
      const refused = e instanceof ApiFailure && [400, 409].includes(e.status);
      setState(refused ? "idle" : "uncertain");
      if (refused) {
        // Something changed meanwhile: compare again, keeping what was chosen.
        pending.current = null;
        setChosen(null);
        setEpoch((v) => v + 1);
      }
      report(e, "Envio não confirmado. Repita: nada é duplicado.");
    }
  }
  const title =
      state === "done"
        ? "Resultado publicado"
        : step === "check"
          ? doubts?.rows.size
            ? "Conferir atletas"
            : "Conferir dados do PDF"
          : step === "edit"
            ? "Editar antes de publicar"
            : "Prévia do jogo",
    locked = unsafe || !props.enabled;
  const back = (
    <button
      type="button"
      className="secondary"
      disabled={state === "sending"}
      onClick={() => {
        if (props.guard.current()) props.onBack();
      }}
    >
      Voltar aos PDFs
    </button>
  );
  const shared = { parsed, context, plan, edits, locked };
  return (
    <section className="pdf-import" aria-label="Importação do PDF">
      <h3 ref={heading} tabIndex={-1}>
        {title}
      </h3>
      {snapshot && <p className="pdf-help">{snapshot.source.filename}</p>}
      {error && (
        <p role="alert" ref={alert} tabIndex={-1}>
          {error}
        </p>
      )}
      {loading && !error && <p role="status">Montando a prévia…</p>}
      {doc && !target && (
        <p>O campeonato deste PDF não está aberto. Escolha o destino.</p>
      )}
      {loading && (error || !target) && (
        <div className="competition-actions">
          {error && (
            <button type="button" onClick={reload}>
              Tentar novamente
            </button>
          )}
          {back}
        </div>
      )}
      {doc && (!target || (step === "edit" && !loading)) && (
        <PdfContextPicker
          label="Campeonato do PDF"
          value={doc.disputeId}
          contexts={props.contexts}
          onContexts={props.onContexts}
          onChange={retarget}
          disabled={locked}
          onSessionLost={props.onSessionLost}
        />
      )}
      {!loading &&
        step !== "preview" &&
        state !== "done" &&
        shared.parsed &&
        shared.context &&
        shared.plan &&
        shared.edits && (
          <div className="pdf-setup">
            {step === "check" && (
              <p>
                O restante já veio do PDF. Confira só o que aparece aqui: nada é
                gravado antes da confirmação final.
              </p>
            )}
            {(step === "edit" || doubts.game) && (
              <GameFields
                {...{
                  parsed: shared.parsed,
                  context: shared.context,
                  plan: shared.plan,
                  edits: shared.edits,
                  locked,
                }}
                patch={(patch) => {
                  change(patch);
                }}
              />
            )}
            <div className="pdf-setup-teams">
              {sides.map((side) => (
                <TeamFields
                  key={side}
                  parsed={shared.parsed!}
                  context={shared.context!}
                  plan={shared.plan!}
                  edits={shared.edits!}
                  locked={locked}
                  side={side}
                  lineup={lineup}
                  staff={ready.staff}
                  show={{
                    team: step === "edit" || doubts.teams,
                    bench: step === "edit",
                    lineup: step === "edit" || doubts.lineup[side],
                    match: (k) => step === "edit" || doubts.rows.has(k),
                  }}
                  onTeam={(changed, patch) => {
                    change(patch);
                    // Staff belongs to the previous team.
                    if (ownLineup) {
                      const staff = [...ownLineup.staff] as Lineup["staff"];
                      staff[changed] = { coach: "unknown", assistant: "" };
                      setOwnLineup({ ...ownLineup, staff });
                    }
                  }}
                  onRow={(k, patch) =>
                    change({
                      rows: {
                        ...shared.edits!.rows,
                        [k]: { ...shared.edits!.rows[k], ...patch },
                      },
                    })
                  }
                  onJersey={
                    step === "edit"
                      ? (k, jersey) => {
                          setTouched(true);
                          setDoc({
                            ...doc!,
                            mappings: doc!.mappings.map((m) =>
                              rowKey(m.sourceSide, m.sourceIndex) === k
                                ? { ...m, jersey }
                                : m,
                            ),
                          });
                        }
                      : null
                  }
                  onLineup={(k, patch) =>
                    editLineup((old) => ({
                      ...old,
                      rows: { ...old.rows, [k]: { ...old.rows[k], ...patch } },
                    }))
                  }
                  onCaptain={(s, k) =>
                    editLineup((old) => {
                      const captains = [...old.captains] as Lineup["captains"];
                      captains[s] = k;
                      return { ...old, captains };
                    })
                  }
                  onBench={(s, bench) =>
                    editLineup((old) => {
                      const staff = [...old.staff] as Lineup["staff"];
                      staff[s] = bench;
                      return { ...old, staff };
                    })
                  }
                />
              ))}
            </div>
            <div className="pdf-setup-confirm">
              <p role="status">{problems.join(" ")}</p>
              <div className="competition-actions">
                {step === "check" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => go("edit")}
                  >
                    Editar tudo
                  </button>
                )}
                {back}
                <button
                  type="button"
                  disabled={locked || problems.length > 0}
                  onClick={() => go("preview")}
                >
                  Ver prévia do jogo
                </button>
              </div>
            </div>
          </div>
        )}
      {!loading && (step === "preview" || state === "done") && (
        <>
          {state === "done" ? (
            <p role="status">O jogo está publicado como aparece abaixo.</p>
          ) : (
            <ul className="pdf-notices" aria-label="Avisos antes de publicar">
              {notices(snapshot, plan, lineup, ready, context!).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {!result && state === "idle" && (
            <p role="alert">
              Não foi possível montar a prévia com estes dados.{" "}
              {problems.join(" ")} Use Editar para corrigir.
            </p>
          )}
          <div className="pdf-setup-confirm">
            <p role="status">
              {state === "sending"
                ? "Publicando…"
                : state === "uncertain"
                  ? "Envio não confirmado. Repetir não duplica nada."
                  : state === "idle"
                    ? "É assim que o jogo vai ficar. Nada foi gravado ainda."
                    : ""}
            </p>
            <div className="competition-actions">
              {back}
              {state === "done" ? (
                props.next && (
                  <button
                    type="button"
                    onClick={() => props.onNext(props.next!.id)}
                  >
                    Conferir próximo PDF
                  </button>
                )
              ) : (
                <>
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => go("edit")}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    disabled={
                      !props.enabled ||
                      state === "sending" ||
                      (state === "idle" && !result)
                    }
                    onClick={() => void confirm()}
                  >
                    {state === "uncertain"
                      ? "Repetir publicação"
                      : "Confirmar e publicar"}
                  </button>
                </>
              )}
            </div>
          </div>
          {result && (
            <div className="pdf-preview">
              <PublicGameView result={result.page} preview />
            </div>
          )}
        </>
      )}
    </section>
  );
}

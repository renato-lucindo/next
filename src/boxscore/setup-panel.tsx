import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import { saveResultSchema } from "../competition/contract";
import {
  pdfSetupContextSchema,
  setupPdfReviewSchema,
  type PdfSetupContext,
  type PdfSetupPerson,
  type SetupPdfReview,
} from "./setup-contract";
import {
  buildSetup,
  initialEdits,
  planSetup,
  type GameChoice,
  type RowChoice,
  type SetupEdits,
  type SetupPlan,
  type TeamChoice,
} from "./setup-plan";
import type { PdfReviewDocument, PdfReviewSnapshot } from "./source-contract";

type Props = {
  snapshot: PdfReviewSnapshot;
  doc: PdfReviewDocument;
  gender: "masculino" | "feminino";
  reason: string;
  disabled: boolean;
  /** Locks the review while a creation is running or not confirmed. */
  onLock: (locked: boolean) => void;
  onSessionLost: () => void;
  onCreated: (message: string) => void;
};
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
function summary({ counts: c }: SetupPlan) {
  const parts = [
    c.games && plural(c.games, "jogo", "jogos"),
    c.teams && plural(c.teams, "equipe nova", "equipes novas"),
    c.registrations &&
      plural(c.registrations, "equipe inscrita", "equipes inscritas"),
    c.people && plural(c.people, "atleta novo", "atletas novos"),
    c.enrolled &&
      plural(
        c.enrolled,
        "atleta já cadastrado entra no elenco",
        "atletas já cadastrados entram no elenco",
      ),
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "nada novo, só as associações";
}
const describe = (p: PdfSetupPerson) =>
  [
    p.entry?.jersey != null ? `camisa ${p.entry.jersey}` : "",
    p.contexts.slice(0, 2).join(", "),
    p.federationRegistration ? `reg. ${p.federationRegistration}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

export function PdfSetupPanel(props: Props) {
  const { snapshot, doc, gender } = props,
    { parsed } = snapshot.source;
  const [context, setContext] = useState<PdfSetupContext | null>(null),
    [edits, setEdits] = useState<SetupEdits>(() => initialEdits(snapshot)),
    [state, setState] = useState<"idle" | "sending" | "uncertain">("idle"),
    [error, setError] = useState(""),
    [epoch, setEpoch] = useState(0);
  const pending = useRef<SetupPdfReview | null>(null),
    alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const c = new AbortController();
    setContext(null);
    void api(
      `/api/pdf-sources/${snapshot.source.id}/setup?disputeId=${doc.disputeId}`,
      pdfSetupContextSchema,
      undefined,
      c.signal,
    )
      .then(setContext)
      .catch((e) => {
        if (c.signal.aborted) return;
        if (isSessionFailure(e)) props.onSessionLost();
        else setError("Não foi possível comparar o PDF com os cadastros.");
      });
    return () => c.abort();
  }, [snapshot.source.id, doc.disputeId, epoch]);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);
  useEffect(() => {
    props.onLock(state !== "idle");
    return () => props.onLock(false);
  }, [state]);
  const plan = useMemo(
    () => context && planSetup(snapshot, doc, context, edits, gender),
    [snapshot, doc, context, edits, gender],
  );
  const locked = props.disabled || state !== "idle";
  const patch = (change: Partial<SetupEdits>) =>
    setEdits((old) => ({ ...old, ...change }));
  const row = (key: string, change: { choice?: RowChoice; name?: string }) =>
    setEdits((old) => ({
      ...old,
      rows: { ...old.rows, [key]: { ...old.rows[key], ...change } },
    }));
  async function create() {
    if (!plan || !context || state === "sending") return;
    if (!pending.current) {
      if (locked || plan.problems.length) return;
      const command = setupPdfReviewSchema.safeParse(
        buildSetup(snapshot, doc, context, edits, plan, gender, props.reason),
      );
      if (!command.success) {
        setError("Confira os dados do jogo, das equipes e dos atletas.");
        return;
      }
      pending.current = command.data;
    }
    const text = summary(plan);
    setState("sending");
    setError("");
    try {
      await api(
        `/api/pdf-sources/${snapshot.source.id}/setup`,
        saveResultSchema,
        pending.current,
      );
      pending.current = null;
      setState("idle");
      props.onCreated(`Criado a partir do PDF: ${text}.`);
    } catch (e) {
      const refused = e instanceof ApiFailure && [400, 409].includes(e.status);
      if (refused) {
        pending.current = null;
        setEpoch((v) => v + 1);
      }
      setState(refused ? "idle" : "uncertain");
      if (isSessionFailure(e)) props.onSessionLost();
      else
        setError(
          e instanceof Error ? e.message : "Não foi possível concluir. Repita.",
        );
    }
  }
  return (
    <section className="pdf-setup" aria-label="Criar o que falta">
      <h4>Criar o que falta a partir do PDF</h4>
      <p>
        Confira as equipes, o jogo e os atletas. Nada é gravado antes de{" "}
        <strong>Criar e associar</strong>.
      </p>
      {error && (
        <p role="alert" ref={alert} tabIndex={-1}>
          {error}
        </p>
      )}
      {!context && !error && <p role="status">Comparando com os cadastros…</p>}
      {!context && error && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setError("");
            setEpoch((v) => v + 1);
          }}
        >
          Comparar novamente
        </button>
      )}
      {context && plan && (
        <>
          <fieldset disabled={locked}>
            <legend>Jogo</legend>
            <div className="pdf-setup-fields">
              <label className="pdf-setup-wide">
                Jogo no sistema
                <select
                  value={plan.game}
                  onChange={(e) =>
                    patch({ game: e.target.value as GameChoice })
                  }
                >
                  <option value="" disabled>
                    Escolha
                  </option>
                  <option value="new">Criar jogo novo</option>
                  {plan.games.map((g) => (
                    <option key={g.id} value={`game:${g.id}`}>
                      Usar o jogo de {g.date ?? "data a definir"}
                      {g.number ? ` · nº ${g.number}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {plan.game === "new" && (
                <>
                  <label>
                    Data do jogo
                    <input
                      type="date"
                      value={edits.date}
                      onChange={(e) => patch({ date: e.target.value })}
                    />
                  </label>
                  <label>
                    Horário
                    <input
                      type="time"
                      value={edits.time}
                      onChange={(e) => patch({ time: e.target.value })}
                    />
                  </label>
                  <label>
                    Local (opcional)
                    <input
                      value={edits.venue}
                      maxLength={160}
                      onChange={(e) => patch({ venue: e.target.value })}
                    />
                  </label>
                  <label>
                    Número (opcional)
                    <input
                      value={edits.number}
                      maxLength={40}
                      onChange={(e) => patch({ number: e.target.value })}
                    />
                  </label>
                  <label>
                    Fase
                    <select
                      value={edits.knockout ? "knockout" : "round_robin"}
                      onChange={(e) =>
                        patch({ knockout: e.target.value === "knockout" })
                      }
                    >
                      <option value="round_robin">Classificatória</option>
                      <option value="knockout">Eliminatória</option>
                    </select>
                  </label>
                </>
              )}
            </div>
          </fieldset>
          <div className="pdf-setup-teams">
            {([0, 1] as const).map((side) => {
              const team = parsed.teams[side],
                rows = plan.rows.filter((r) => r.side === side),
                roster = context.people.filter(
                  (p) =>
                    p.entry &&
                    p.entry.registrationId === plan.registrations[side],
                );
              return (
                <fieldset key={side} disabled={locked}>
                  <legend>{team.name}</legend>
                  <label>
                    Equipe no sistema
                    <select
                      aria-label={`Equipe no sistema de ${team.name}`}
                      value={plan.teams[side]}
                      onChange={(e) => {
                        const teams = [...edits.teams] as SetupEdits["teams"],
                          names = [...edits.names] as SetupEdits["names"];
                        teams[side] = e.target.value as TeamChoice;
                        names[side] = null;
                        // Choices made for another roster no longer apply.
                        patch({
                          teams,
                          names,
                          game: null,
                          rows: Object.fromEntries(
                            Object.entries(edits.rows).filter(
                              ([k]) => !k.startsWith(`${side}:`),
                            ),
                          ),
                        });
                      }}
                    >
                      <option value="" disabled>
                        Escolha a equipe
                      </option>
                      <optgroup label="Inscritas neste campeonato">
                        {context.registrations.map((r) => (
                          <option key={r.id} value={`registration:${r.id}`}>
                            {r.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Cadastradas, inscrever agora">
                        {context.teams.map((t) => (
                          <option key={t.id} value={`team:${t.id}`}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                      <option value="new">Criar equipe nova</option>
                    </select>
                  </label>
                  {(plan.teams[side] === "new" ||
                    plan.teams[side].startsWith("team:")) && (
                    <label>
                      Nome da equipe no campeonato
                      <input
                        aria-label={`Nome no campeonato de ${team.name}`}
                        value={plan.names[side]}
                        maxLength={120}
                        onChange={(e) => {
                          const names = [...edits.names] as SetupEdits["names"];
                          names[side] = e.target.value;
                          patch({ names });
                        }}
                      />
                    </label>
                  )}
                  <ol className="pdf-setup-rows">
                    {rows.map((r) => {
                      const label = `Cadastro de ${r.source.name}, camisa ${r.jersey}`,
                        chosen = r.compatible.find(
                          (c) => r.choice === `person:${c.person.id}`,
                        ),
                        others = roster.filter(
                          (p) =>
                            !r.compatible.some((c) => c.person.id === p.id),
                        );
                      return (
                        <li
                          key={r.key}
                          data-blocked={r.blocked ? "" : undefined}
                        >
                          <p className="pdf-setup-name">
                            <strong>
                              #{r.jersey} {r.source.name}
                            </strong>
                            <span>
                              {r.choice === "new"
                                ? "Novo"
                                : r.choice === "skip"
                                  ? "Pendente"
                                  : chosen
                                    ? `${Math.round(chosen.score * 100)}% compatível`
                                    : r.choice
                                      ? "Escolhido no elenco"
                                      : "Conferir"}
                            </span>
                          </p>
                          <select
                            aria-label={label}
                            value={r.choice}
                            aria-invalid={r.blocked ? true : undefined}
                            aria-describedby={
                              r.blocked && r.choice
                                ? `setup-${r.key}`
                                : undefined
                            }
                            onChange={(e) =>
                              row(r.key, {
                                choice: e.target.value as RowChoice,
                              })
                            }
                          >
                            <option value="" disabled>
                              {r.compatible.length
                                ? plural(
                                    r.compatible.length,
                                    "cadastro parecido",
                                    "cadastros parecidos",
                                  ) + ": escolha"
                                : "Escolha"}
                            </option>
                            {r.compatible.length > 0 && (
                              <optgroup label="Cadastros compatíveis">
                                {r.compatible.map(({ person: p, score }) => {
                                  const elsewhere =
                                    p.entry !== null &&
                                    p.entry.registrationId !==
                                      plan.registrations[side];
                                  return (
                                    <option
                                      key={p.id}
                                      value={`person:${p.id}`}
                                      disabled={elsewhere || p.sex === null}
                                    >
                                      {Math.round(score * 100)}% · {p.name}
                                      {describe(p) ? ` · ${describe(p)}` : ""}
                                      {elsewhere
                                        ? " · já inscrito em outra equipe"
                                        : p.sex === null
                                          ? " · cadastrado só como técnico"
                                          : ""}
                                    </option>
                                  );
                                })}
                              </optgroup>
                            )}
                            {others.length > 0 && (
                              <optgroup label="Outros atletas do elenco">
                                {others.map((p) => (
                                  <option key={p.id} value={`person:${p.id}`}>
                                    {p.name}
                                    {p.entry?.jersey != null
                                      ? ` · camisa ${p.entry.jersey}`
                                      : ""}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <option value="new">Criar atleta novo</option>
                            <option value="skip">Deixar pendente</option>
                          </select>
                          {r.choice === "new" && (
                            <input
                              aria-label={`Nome do atleta novo, camisa ${r.jersey} de ${team.name}`}
                              value={r.name}
                              maxLength={120}
                              onChange={(e) =>
                                row(r.key, { name: e.target.value })
                              }
                            />
                          )}
                          {r.choice === "new" && r.homonym && (
                            <p>
                              Já existe cadastro com este nome. Será criado um
                              homônimo.
                            </p>
                          )}
                          {!r.choice &&
                            r.compatible
                              .filter(
                                (c) =>
                                  c.person.sex !== null &&
                                  (!c.person.entry ||
                                    c.person.entry.registrationId ===
                                      plan.registrations[side]),
                              )
                              .slice(0, 2)
                              .map(({ person: p, score }) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  className="secondary"
                                  onClick={() =>
                                    row(r.key, { choice: `person:${p.id}` })
                                  }
                                >
                                  Usar {p.name} ({Math.round(score * 100)}%)
                                </button>
                              ))}
                          {r.blocked && r.choice && (
                            <p
                              id={`setup-${r.key}`}
                              className="pdf-setup-issue"
                            >
                              {r.blocked}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </fieldset>
              );
            })}
          </div>
          <div className="pdf-setup-confirm">
            <p role="status">
              {state === "sending"
                ? "Criando…"
                : state === "uncertain"
                  ? "Criação não confirmada. Repetir não duplica nada."
                  : plan.problems.length
                    ? plan.problems.join(" ")
                    : `Será criado: ${summary(plan)}.`}
            </p>
            <button
              type="button"
              disabled={
                state === "sending" ||
                (state === "idle" && (locked || plan.problems.length > 0))
              }
              onClick={() => void create()}
            >
              {state === "uncertain" ? "Repetir criação" : "Criar e associar"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import { AdminDialog } from "./admin-dialog";
import { api, ApiFailure, isSessionFailure } from "./api";
import {
  completionPlacements,
  completionScorers,
  completionViewSchema,
  type CompleteDispute,
  type CompletionView,
} from "../achievements/completion";
import { CompletionReview, hasAchievements } from "./completion-review";
import {
  disputeAdministrationSchema,
  disputeStatusLabels,
  type DisputeAdministration,
  type DisputeAdministrationCommand,
} from "./administration-contract";

type Action = Exclude<DisputeAdministrationCommand["action"], "set_visibility">;
export function DisputeControls({
  state,
  disabled,
  onSaved,
  onReload,
  onSessionLost,
}: {
  state: DisputeAdministration;
  disabled: boolean;
  onSaved: (state: DisputeAdministration) => void;
  onReload: () => void;
  onSessionLost: () => void;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<CompletionView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef<DisputeAdministrationCommand | null>(null);
  const completion = useRef<CompleteDispute | null>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const reasonId = useId();
  const sectionId = useId();
  const closed = state.status === "completed" || state.status === "cancelled";
  const publicDispute = state.visibility === "public";
  const labels = {
    complete: "Concluir campeonato",
    cancel: "Cancelar campeonato",
    reopen: "Reabrir campeonato",
  };
  const messages = {
    complete:
      "Inscrições, jogos e demais alterações esportivas ficarão bloqueados até a reabertura.",
    cancel:
      "Os resultados confirmados serão preservados. Jogos pendentes sairão da agenda pública.",
    reopen:
      "O campeonato voltará à situação anterior e aceitará alterações esportivas. As conquistas publicadas continuam no site até a próxima conclusão, que as substitui.",
  };
  const completionPath = `/api/achievements/${state.disputeId}/completion`;
  useEffect(() => {
    if (action !== "complete") return;
    const controller = new AbortController();
    setView(null);
    api(completionPath, completionViewSchema, undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setView(value);
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        if (isSessionFailure(failure)) onSessionLost();
        setLoadFailed(true);
        setError(
          failure instanceof ApiFailure
            ? failure.message
            : "Não foi possível calcular as conquistas. Tente novamente.",
        );
      });
    return () => controller.abort();
  }, [action, completionPath, attempt]);
  const requiredReason = action === "cancel" || action === "reopen";
  const open = (next: Action, trigger: HTMLButtonElement) => {
    trigger.focus({ preventScroll: true });
    setError("");
    setReason("");
    request.current = null;
    completion.current = null;
    setLoadFailed(false);
    setAction(next);
  };
  const review = () => {
    setError("");
    setLoadFailed(false);
    completion.current = null;
    setAttempt((value) => value + 1);
  };
  async function complete() {
    if (!view || busy) return;
    // The same command is resent after an uncertain answer.
    completion.current ??= {
      commandId: crypto.randomUUID(),
      disputeId: state.disputeId,
      expectedVersion: state.version,
      expectedSetupVersion: view.setupVersion,
      expectedContextFingerprint: view.contextFingerprint,
      placements: completionPlacements(view),
      topScorerIds: completionScorers(view),
    };
    setBusy(true);
    setError("");
    try {
      onSaved(
        await api(
          completionPath,
          disputeAdministrationSchema,
          completion.current,
        ),
      );
      setAction(null);
    } catch (failure) {
      if (isSessionFailure(failure)) onSessionLost();
      const code = failure instanceof ApiFailure ? failure.code : "";
      if (["completion_changed", "context_conflict"].includes(code)) review();
      setError(
        failure instanceof ApiFailure
          ? failure.message
          : "Não foi possível confirmar. Tente novamente.",
      );
      if (code === "version_conflict") onReload();
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (
      !action ||
      action === "complete" ||
      busy ||
      (requiredReason && reason.trim().length < 3)
    )
      return;
    const currentReason = reason.trim() || null;
    if (
      !request.current ||
      request.current.reason !== currentReason ||
      request.current.expectedVersion !== state.version
    ) {
      request.current = {
        commandId: crypto.randomUUID(),
        disputeId: state.disputeId,
        expectedVersion: state.version,
        action,
        visibility: null,
        reason: currentReason,
      };
    }
    setBusy(true);
    setError("");
    try {
      const saved = await api(
        "/api/competition-administration/dispute",
        disputeAdministrationSchema,
        request.current,
      );
      onSaved(saved);
      setAction(null);
    } catch (failure) {
      if (isSessionFailure(failure)) onSessionLost();
      setError(
        failure instanceof ApiFailure
          ? failure.message
          : "Não foi possível confirmar. Tente novamente.",
      );
      if (failure instanceof ApiFailure && failure.code === "version_conflict")
        onReload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="dispute-administration" aria-labelledby={sectionId}>
        <h4 id={sectionId}>Situação do campeonato</h4>
        <div className="dispute-administration-actions">
          <span>
            {disputeStatusLabels[state.status]} ·{" "}
            {state.isTest
              ? "Teste · Privado"
              : publicDispute
                ? "Público"
                : "Privado"}
          </span>
          {state.isTest && (
            <a
              href={"/publico.html?previa=" + state.disputeId}
              target="_blank"
              rel="noopener"
            >
              Abrir prévia
            </a>
          )}
          {state.status === "in_progress" && (
            <button
              type="button"
              className="secondary"
              disabled={disabled}
              onClick={(event) => open("complete", event.currentTarget)}
            >
              {labels.complete}
            </button>
          )}
          <button
            type="button"
            className={closed ? "secondary" : "secondary dispute-cancel-action"}
            disabled={disabled}
            onClick={(event) =>
              open(closed ? "reopen" : "cancel", event.currentTarget)
            }
          >
            {closed ? labels.reopen : labels.cancel}
          </button>
        </div>
      </section>
      {action && (
        <AdminDialog
          open
          title={labels[action]}
          busy={busy}
          className="dispute-create-dialog dispute-confirm-dialog"
          iconClose
          closeLabel="Fechar confirmação"
          initialFocus={requiredReason ? reasonInput : undefined}
          onClose={() => setAction(null)}
          footer={
            <button
              type="button"
              className={
                action === "cancel"
                  ? "primary dispute-confirm-cancel"
                  : "primary"
              }
              disabled={
                busy ||
                (requiredReason && reason.trim().length < 3) ||
                (action === "complete" && !view && !loadFailed)
              }
              onClick={() =>
                action !== "complete"
                  ? void confirm()
                  : loadFailed
                    ? review()
                    : void complete()
              }
            >
              {busy
                ? "Salvando…"
                : action !== "complete"
                  ? labels[action]
                  : loadFailed
                    ? "Tentar novamente"
                    : view && !hasAchievements(view)
                      ? "Concluir sem conquistas"
                      : "Concluir e publicar conquistas"}
            </button>
          }
        >
          <p>{messages[action]}</p>
          {action === "complete" &&
            (view ? (
              <CompletionReview view={view} />
            ) : (
              !loadFailed && <p role="status">Calculando as conquistas…</p>
            ))}
          {requiredReason && (
            <label htmlFor={reasonId}>
              Motivo
              <textarea
                ref={reasonInput}
                id={reasonId}
                name="reason"
                autoComplete="off"
                required
                minLength={3}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                disabled={busy}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
        </AdminDialog>
      )}
    </>
  );
}

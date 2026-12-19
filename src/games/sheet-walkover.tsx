import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import type { Side } from "../domain/scoresheet";
import {
  gameOccurrenceSaveResultSchema,
  gameOccurrenceStateSchema,
  saveGameOccurrenceSchema,
  type GameOccurrenceState,
} from "../regulation/occurrence-contract";
import type { GameSnapshot } from "./contract";
import type { PersistedSheet } from "./sheet-contract";

type Props = {
  game: GameSnapshot;
  document: PersistedSheet;
  absent: Side | null;
  disabled: boolean;
  /** Absent side as saved in the game's decision (load and undo). */
  onAbsentChange: (side: Side | null) => void;
  /** Absent side chosen in the sheet, before the W.O. is registered. */
  onSelect: (side: Side | null) => void;
  /** Saves the sheet draft; resolves false when it could not be saved. */
  saveDraft: () => Promise<boolean>;
  onLock: (locked: boolean) => void;
  onSessionLost: () => void;
  onSaved: () => void;
};

const letter = (s: Side) => (s === "home" ? "A" : "B");

/** Side that lost by W.O. according to the game's active decision. */
export function walkoverAbsent(
  state: GameOccurrenceState | null,
  game: GameSnapshot,
): Side | null {
  const e = state?.head?.effect;
  if (e?.kind !== "wo") return null;
  return e.winnerRegistrationId === game.home.id ? "away" : "home";
}

/**
 * Game decided by W.O. (FIBA 4.4.4): only the present team is listed in the
 * sheet; the result is a decision of the game that follows the competition's
 * W.O. rule. Nothing is published as played, so no athlete statistics count.
 */
export function SheetWalkover(props: Props) {
  const [state, setState] = useState<GameOccurrenceState | null>(null),
    [busy, setBusy] = useState(false),
    [acting, setActing] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const alive = useRef(true);
  const path = `/api/games/${props.game.id}/occurrence`;
  const registered = walkoverAbsent(state, props.game);
  const otherDecision =
    !!state?.head?.effect && state.head.effect.kind !== "wo";
  useEffect(() => {
    alive.current = true;
    void load(true);
    return () => {
      alive.current = false;
    };
  }, [props.game.id]);
  useEffect(() => {
    // Reading the decision never locks the sheet; only writing it does.
    props.onLock(acting);
    return () => props.onLock(false);
  }, [acting]);
  function fail(e: unknown) {
    if (isSessionFailure(e)) props.onSessionLost();
    setError(
      e instanceof Error ? e.message : "Não foi possível concluir o W.O.",
    );
  }
  async function read() {
    const s = await api(path, gameOccurrenceStateSchema);
    if (s.gameId !== props.game.id)
      throw new Error("A resposta não corresponde ao jogo aberto.");
    return s;
  }
  async function load(initial = false) {
    setBusy(true);
    setError("");
    try {
      const s = await read();
      if (!alive.current) return;
      setState(s);
      if (initial) {
        const side = walkoverAbsent(s, props.game);
        if (side) props.onAbsentChange(side);
      }
    } catch (e) {
      // An unavailable decision must not block preparing the sheet.
      if (alive.current) {
        if (isSessionFailure(e)) props.onSessionLost();
        else if (!initial) fail(e);
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function send(absent: Side | null) {
    const s = await read();
    const winner =
      absent === "home" ? props.game.away : absent ? props.game.home : null;
    const command = saveGameOccurrenceSchema.parse({
      commandId: crypto.randomUUID(),
      disputeId: s.disputeId,
      gameId: s.gameId,
      occurrenceId: s.head?.id ?? crypto.randomUUID(),
      expectedVersion: s.head?.version ?? 0,
      expectedGameVersion: s.gameVersion,
      expectedPublicationVersion: s.publicationVersion,
      expectedRegulationVersion: s.regulationVersion,
      expectedContextFingerprint: s.contextFingerprint,
      effect: winner ? { kind: "wo", winnerRegistrationId: winner.id } : null,
      reason: absent
        ? `W.O.: a equipe ${letter(absent)} (${(absent === "home" ? props.game.home : props.game.away).name}) não se apresentou.`
        : "W.O. desfeito na súmula.",
      acknowledgeImpact: s.publicationVersion > 0 || s.head !== null,
    });
    await api(path, gameOccurrenceSaveResultSchema, command);
  }
  async function register() {
    const absent = props.absent;
    if (!absent || busy) return;
    const present = absent === "home" ? "away" : "home";
    if (!props.document.participants.some((p) => p.side === present)) {
      setError(
        `Relacione os atletas da equipe ${letter(present)}, presente no jogo.`,
      );
      return;
    }
    if (
      state &&
      state.publicationVersion > 0 &&
      !window.confirm(
        "Este jogo já tem resultado publicado. O W.O. substitui esse resultado na classificação. Continuar?",
      )
    )
      return;
    setError("");
    setStatus("");
    if (!(await props.saveDraft())) return;
    setBusy(true);
    setActing(true);
    try {
      await send(absent);
      const s = await read();
      if (!alive.current) return;
      setState(s);
      setStatus("W.O. registrado.");
      props.onSaved();
    } catch (e) {
      if (alive.current) {
        if (e instanceof ApiFailure && e.status === 409)
          setError(
            "O jogo mudou enquanto o W.O. era registrado. Confira e tente novamente.",
          );
        else fail(e);
      }
    } finally {
      if (alive.current) setBusy(false);
      setActing(false);
    }
  }
  async function undo() {
    if (busy || !registered) return;
    if (!window.confirm("Desfazer o W.O. deste jogo?")) return;
    setBusy(true);
    setActing(true);
    setError("");
    setStatus("");
    try {
      await send(null);
      const s = await read();
      if (!alive.current) return;
      setState(s);
      props.onAbsentChange(null);
      setStatus("W.O. desfeito.");
      props.onSaved();
    } catch (e) {
      if (alive.current) fail(e);
    } finally {
      if (alive.current) setBusy(false);
      setActing(false);
    }
  }
  const locked = props.disabled || busy || !state;
  return (
    <section
      className="sheet-walkover"
      aria-labelledby={`sheet-walkover-${props.game.id}`}
    >
      <h4
        className="sheet-section-heading"
        id={`sheet-walkover-${props.game.id}`}
      >
        W.O.
      </h4>
      {error && (
        <p role="alert" className="access-error">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {!state && !busy && (
        <button
          type="button"
          className="secondary"
          disabled={props.disabled}
          onClick={() => void load(true)}
        >
          Carregar opção de W.O.
        </button>
      )}
      {registered ? (
        <>
          <p>
            Jogo decidido por W.O.: a equipe {letter(registered)} (
            {(registered === "home" ? props.game.home : props.game.away).name})
            não se apresentou. O resultado segue a regra de W.O. da competição e
            não entra nas estatísticas dos atletas.
          </p>
          <button
            type="button"
            className="secondary"
            disabled={locked}
            onClick={() => void undo()}
          >
            Desfazer W.O.
          </button>
        </>
      ) : (
        <>
          <label>
            Equipe ausente
            <select
              value={props.absent ?? ""}
              disabled={locked || otherDecision}
              onChange={(e) =>
                props.onSelect(
                  e.target.value === "home" || e.target.value === "away"
                    ? e.target.value
                    : null,
                )
              }
            >
              <option value="">Nenhuma: o jogo foi disputado</option>
              <option value="home">Equipe A · {props.game.home.name}</option>
              <option value="away">Equipe B · {props.game.away.name}</option>
            </select>
          </label>
          {otherDecision && (
            <p>
              Este jogo já tem outra decisão registrada em Dados do jogo,
              Publicação e situação.
            </p>
          )}
          {props.absent && (
            <>
              <p>
                Relacione somente a equipe presente. Não há ações a lançar: o
                resultado segue a regra de W.O. da competição e o jogo não entra
                nas estatísticas dos atletas.
              </p>
              <button
                type="button"
                className="primary"
                disabled={locked}
                onClick={() => void register()}
              >
                Registrar W.O.
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import type { Side } from "../domain/scoresheet";
import {
  gameOccurrenceSaveResultSchema,
  gameOccurrenceStateSchema,
  saveGameOccurrenceSchema,
  type GameOccurrenceState,
} from "../regulation/occurrence-contract";
import {
  gameVisibilityResultSchema,
  gameVisibilityStateSchema,
  saveGameVisibilitySchema,
  type GameVisibilityState,
} from "./visibility-contract";
import type { GameSnapshot } from "./contract";
import type { PersistedSheet } from "./sheet-contract";

type ControllerArgs = {
  game: GameSnapshot;
  document: PersistedSheet | null;
  absent: Side | null;
  reason: string;
  flexible: boolean;
  enabled: boolean;
  reloadKey: number;
  /** Absent side as saved in the game's decision (load and undo). */
  onAbsentChange: (side: Side | null) => void;
  /** Saves the sheet draft; resolves false when it could not be saved. */
  saveDraft: () => Promise<boolean>;
  onLock: (locked: boolean) => void;
  onSessionLost: () => void;
  onSaved: () => void;
  onStatus: (message: string) => void;
  onClearReason: () => void;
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

function isOccurrenceStale(state: GameOccurrenceState | null): boolean {
  const head = state?.head;
  if (!state || !head?.effect) return false;
  return (
    head.gameVersion !== state.gameVersion ||
    head.publicationVersion !== state.publicationVersion
  );
}

/**
 * Shared state and commands for a game decided by W.O. (FIBA 4.4.4): only the
 * present team is listed in the sheet; the result is a decision of the game
 * that follows the competition's W.O. rule. Nothing is published as played, so
 * no athlete statistics count.
 */
export function useSheetWalkover(args: ControllerArgs) {
  const [state, setState] = useState<GameOccurrenceState | null>(null),
    [visibility, setVisibility] = useState<GameVisibilityState | null>(null),
    [busy, setBusy] = useState(false),
    [acting, setActing] = useState(false),
    [error, setError] = useState(""),
    [unread, setUnread] = useState(false),
    [status, setStatus] = useState("");
  const alive = useRef(true);
  const path = `/api/games/${args.game.id}/occurrence`;
  const visibilityPath = `/api/games/${args.game.id}/visibility`;
  const registered = walkoverAbsent(state, args.game);
  const otherDecision =
    !!state?.head?.effect && state.head.effect.kind !== "wo";
  const stale = !!registered && isOccurrenceStale(state);
  const isDraft = args.flexible && visibility?.visibility === "draft";
  const published = !!registered && !stale && !isDraft;

  useEffect(() => {
    alive.current = true;
    if (args.enabled) void load(true);
    return () => {
      alive.current = false;
    };
  }, [args.game.id, args.enabled, args.reloadKey]);

  useEffect(() => {
    // Reading the decision never locks the sheet; only writing it does.
    args.onLock(acting);
    return () => args.onLock(false);
  }, [acting]);

  function fail(e: unknown) {
    if (isSessionFailure(e)) args.onSessionLost();
    setError(
      e instanceof Error ? e.message : "Não foi possível concluir o W.O.",
    );
  }

  async function read() {
    const s = await api(path, gameOccurrenceStateSchema);
    if (s.gameId !== args.game.id)
      throw new Error("A resposta não corresponde ao jogo aberto.");
    return s;
  }

  async function readVisibility(): Promise<GameVisibilityState | null> {
    if (!args.flexible) return null;
    try {
      const v = await api(visibilityPath, gameVisibilityStateSchema);
      return v.gameId === args.game.id ? v : null;
    } catch (e) {
      if (isSessionFailure(e)) {
        args.onSessionLost();
        throw e;
      }
      // Visibility endpoint may be absent in non-flexible environments or fixtures.
      return null;
    }
  }

  async function load(initial = false) {
    setBusy(true);
    setError("");
    try {
      const [s, v] = await Promise.all([read(), readVisibility()]);
      if (!alive.current) return;
      setState(s);
      setVisibility(v);
      setUnread(false);
      if (initial) {
        const side = walkoverAbsent(s, args.game);
        if (side) args.onAbsentChange(side);
      }
    } catch (e) {
      // An unavailable decision must not block preparing the sheet.
      if (alive.current) {
        if (isSessionFailure(e)) args.onSessionLost();
        else if (initial) setUnread(true);
        else fail(e);
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function sendOccurrence(
    s: GameOccurrenceState,
    absent: Side | null,
    comment = "",
  ) {
    const winner =
      absent === "home" ? args.game.away : absent ? args.game.home : null;
    const baseReason = absent
      ? `W.O.: a equipe ${letter(absent)} (${(absent === "home" ? args.game.home : args.game.away).name}) não se apresentou.`
      : "W.O. desfeito na súmula.";
    const note = comment.trim();
    const fullReason =
      absent && note ? `${baseReason} ${note}`.slice(0, 2000) : baseReason;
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
      reason: fullReason,
      acknowledgeImpact: s.publicationVersion > 0 || s.head !== null,
    });
    await api(path, gameOccurrenceSaveResultSchema, command);
  }

  async function ensurePublicVisibility() {
    if (!args.flexible) return;
    const v = await readVisibility();
    if (!v || v.visibility !== "draft") return;
    const command = saveGameVisibilitySchema.parse({
      commandId: crypto.randomUUID(),
      gameId: args.game.id,
      expectedVersion: v.version,
      expectedGameVersion: v.gameVersion,
      expectedPublicationVersion: v.publicationVersion,
      visibility: "published",
      reason: "Publicação de jogo decidido por W.O.",
    });
    await api(visibilityPath, gameVisibilityResultSchema, command);
  }

  async function publish() {
    const absent = args.absent;
    if (!absent || !args.document || busy) return;
    const present = absent === "home" ? "away" : "home";
    if (!args.document.participants.some((p) => p.side === present)) {
      setError(
        `Relacione os atletas da equipe ${letter(present)}, presente no jogo.`,
      );
      return;
    }
    if (
      state &&
      state.publicationVersion > 0 &&
      registered !== absent &&
      !window.confirm(
        "Este jogo já tem resultado publicado. O W.O. substitui esse resultado na classificação. Continuar?",
      )
    )
      return;
    setError("");
    setStatus("");
    if (!(await args.saveDraft())) return;
    setBusy(true);
    setActing(true);
    try {
      const s = await read();
      const currentRegistered = walkoverAbsent(s, args.game);
      const currentStale = isOccurrenceStale(s);
      const comment = args.reason.trim();
      if (currentRegistered !== absent || currentStale || comment.length > 0)
        await sendOccurrence(s, absent, comment);
      await ensurePublicVisibility();
      const [fresh, freshVis] = await Promise.all([read(), readVisibility()]);
      if (!alive.current) return;
      const wasPublished = published;
      setState(fresh);
      setVisibility(freshVis);
      args.onClearReason();
      const message = wasPublished ? "W.O. republicado." : "W.O. publicado.";
      setStatus(message);
      args.onStatus(wasPublished ? "W.O. republicado" : "W.O. publicado");
      args.onSaved();
    } catch (e) {
      if (alive.current) {
        if (e instanceof ApiFailure && e.status === 409)
          setError(
            "O jogo mudou enquanto o W.O. era publicado. Confira e tente novamente.",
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
      const s = await read();
      await sendOccurrence(s, null);
      const [fresh, freshVis] = await Promise.all([read(), readVisibility()]);
      if (!alive.current) return;
      setState(fresh);
      setVisibility(freshVis);
      args.onAbsentChange(null);
      setStatus("W.O. desfeito.");
      args.onStatus("W.O. desfeito");
      args.onSaved();
    } catch (e) {
      if (alive.current) fail(e);
    } finally {
      if (alive.current) setBusy(false);
      setActing(false);
    }
  }

  return {
    state,
    busy,
    error,
    status,
    registered,
    otherDecision,
    stale,
    isDraft,
    published,
    unread,
    load,
    publish,
    undo,
  };
}

export type SheetWalkoverController = ReturnType<typeof useSheetWalkover>;

type ChoiceProps = {
  game: GameSnapshot;
  absent: Side | null;
  disabled: boolean;
  controller: SheetWalkoverController;
  onChoose: (side: Side | null) => void;
};

/** First step of Registrar W.O.: which team did not show up. */
export function WalkoverChoice(props: ChoiceProps) {
  const { state, busy, error, status, unread, otherDecision, load } =
    props.controller;
  const id = `walkover-absent-${props.game.id}`;
  const team = (s: Side) => (s === "home" ? props.game.home : props.game.away);
  return (
    <section className="sheet-walkover" aria-label="Equipe ausente">
      {error && (
        <p role="alert" className="access-error">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {unread ? (
        <p className="sheet-situation-unread">
          Não foi possível conferir a situação deste jogo.{" "}
          <button
            type="button"
            className="sheet-text-action"
            disabled={props.disabled || busy}
            onClick={() => void load(true)}
          >
            Tentar novamente
          </button>
        </p>
      ) : otherDecision ? (
        <p role="alert" className="access-error">
          Este jogo já tem outra decisão registrada. O administrador precisa
          retirá-la em Publicação e situação antes do W.O.
        </p>
      ) : (
        <>
          <div className="sheet-walkover-choice">
            <label htmlFor={id}>Equipe que não compareceu</label>
            <select
              id={id}
              value={props.absent ?? ""}
              disabled={props.disabled || busy || !state}
              onChange={(e) =>
                props.onChoose((e.target.value || null) as Side | null)
              }
            >
              <option value="">Selecione</option>
              <option value="home">A · {props.game.home.name}</option>
              <option value="away">B · {props.game.away.name}</option>
            </select>
          </div>
          <p>
            {props.absent
              ? `${team(props.absent === "home" ? "away" : "home").name} vence por W.O. Confira os relacionados da equipe presente e use Salvar e publicar.`
              : "A outra equipe vence. O placar e os pontos seguem a regra de W.O. do campeonato."}
          </p>
        </>
      )}
    </section>
  );
}

type BannerProps = {
  game: GameSnapshot;
  disabled: boolean;
  controller: SheetWalkoverController;
};

/**
 * Shown only when the game has a W.O. registered in its own window (Editar
 * jogo, Publicação e situação). A normal game has no W.O. content here.
 */
export function SheetWalkover(props: BannerProps) {
  const {
    state,
    busy,
    error,
    status,
    registered,
    stale,
    isDraft,
    unread,
    load,
    undo,
  } = props.controller;
  if (!registered) {
    if (unread)
      return (
        <p className="sheet-situation-unread">
          Não foi possível conferir a situação deste jogo.{" "}
          <button
            type="button"
            className="sheet-text-action"
            disabled={props.disabled || busy}
            onClick={() => void load(true)}
          >
            Tentar novamente
          </button>
        </p>
      );
    return status ? <p role="status">{status}</p> : null;
  }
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
      <p>
        Jogo decidido por W.O.: a equipe {letter(registered)} (
        {(registered === "home" ? props.game.home : props.game.away).name}) não
        se apresentou. Relacione somente a equipe presente. O resultado segue a
        regra de W.O. do campeonato e não entra nas estatísticas dos atletas.
      </p>
      {stale && (
        <p role="alert" className="access-error">
          Os dados do jogo mudaram depois do W.O. Clique em Salvar e publicar
          abaixo para atualizar o resultado na classificação.
        </p>
      )}
      {isDraft && (
        <p role="status">
          Este jogo está como rascunho privado. Clique em Salvar e publicar
          abaixo para torná-lo público na classificação.
        </p>
      )}
      <button
        type="button"
        className="secondary"
        disabled={props.disabled || busy || !state}
        onClick={() => void undo()}
      >
        Desfazer W.O.
      </button>
    </section>
  );
}

type PublicationProps = {
  controller: SheetWalkoverController;
  draftAction: ReactNode;
  disabled: boolean;
};

/**
 * Publication panel for a W.O. game, matching the standard "Salvamento e
 * publicação" layout with "Salvar rascunho" and "Salvar e publicar".
 */
export function WalkoverPublicationPanel({
  controller,
  draftAction,
  disabled,
}: PublicationProps) {
  const { state, busy, error, otherDecision, published, publish } = controller;
  return (
    <section
      className="sheet-publication"
      aria-label="Publicar W.O."
      aria-busy={busy}
    >
      <p>
        O resultado de W.O. e a classificação são atualizados ao salvar e
        publicar. O jogo não entra nas estatísticas dos atletas.
      </p>
      {error && (
        <p role="alert" className="access-error">
          {error}
        </p>
      )}
      <div className="competition-actions sheet-save-commands">
        {draftAction}
        <button
          type="button"
          className="primary"
          disabled={disabled || busy || !state || otherDecision}
          onClick={() => void publish()}
        >
          {busy
            ? "Publicando…"
            : published
              ? "Salvar e republicar"
              : "Salvar e publicar"}
        </button>
      </div>
    </section>
  );
}

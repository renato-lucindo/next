import "../ui-system/query-controls.css";
import { SearchInput } from "../ui-system/query-controls";
import { GameFormatAssignment } from "./format-assignment";
import { GameVisibilityPanel } from "./visibility-panel";
import { flexibleCompetitionEnabled } from "../competition/features";
import { ActionMenu, type MenuAction } from "../ui-system/action-menu";
import type { GameListFilters, GameOrder } from "./contract";
import { useEffect, useId, useRef, useState } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import { saveResultSchema } from "../competition/contract";
import { TeamsWorkspace } from "../teams/screen";
import { GameSheetWorkspace } from "./sheet-workspace";
import { changeGameTime, gameTimeFields } from "./time-fields";
import {
  actualTimeFields,
  actualTimeError,
  applyActualTimeFields,
  changeActualTimeField,
  type ActualTimeFields,
} from "./actual-time-fields";
import { GameOccurrencePanel } from "../regulation/occurrence-panel";
import { GamePicker } from "./game-picker";
import "./game-editor.css";
import { VenuePicker } from "./venue-picker";
import {
  OfficiatingEditor,
  emptyOfficialNames,
  type OfficialNames,
} from "./officiating-editor";
import {
  emptyOfficiating,
  officialRoles,
  gameEditorSnapshotSchema,
  saveGameEditorSchema,
  type SaveGameEditor,
  type GameEditorSnapshot,
  type Officiating,
} from "./officiating-contract";
import { AdminDialog } from "../competition/admin-dialog";
import { Icon } from "../ui-system/components";
import { AdminToast } from "../ui-system/admin-toast";
import {
  registrationListingSchema,
  type RegistrationSnapshot,
} from "../teams/contract";
import type { AccessRole } from "../access/provider";
import {
  gameEditAccessNotice,
  gameEditAccessSchema,
  type GameEditAccess,
} from "./edit-access-contract";
import {
  gameListingSchema,
  gameSchema,
  durationMinutes,
  type GameSnapshot,
  type GameListItem,
  type SaveGame,
} from "./contract";
type Props = {
  disputeId: string;
  role?: AccessRole;
  contextLabel?: string;
  gender: "masculino" | "feminino";
  enabled: boolean;
  guard: { current: () => boolean };
  onSessionLost: () => void;
  onSaved: () => void;
  onImportPdfs?: () => void;
};
const document = (s: GameSnapshot) =>
  gameSchema.parse({
    id: s.id,
    disputeId: s.disputeId,
    homeRegistrationId: s.homeRegistrationId,
    awayRegistrationId: s.awayRegistrationId,
    date: s.date,
    time: s.time,
    startAt: s.startAt,
    endAt: s.endAt,
    venue: s.venue,
    number: s.number,
    stageKind: s.stageKind ?? "round_robin",
    round: s.round ?? null,
    knockoutStage: s.knockoutStage ?? null,
  });
const listColumns = [
  ["number", "Nº"],
  ["matchup", "Confronto"],
  ["date", "Data"],
  ["venue", "Local"],
  ["state", "Situação"],
] as const;
const narrowScreen = "(max-width: 639px)";
/** Phones keep only the search visible; the other filters open from the menu. */
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(
    () => window.matchMedia(narrowScreen).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(narrowScreen);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}
const initialOrder: GameOrder = { column: "date", direction: "asc" };
type EditorTab = "game" | "officials" | "status";
const editorTabs: { id: EditorTab; label: string }[] = [
  { id: "game", label: "Jogo" },
  { id: "officials", label: "Oficiais" },
  { id: "status", label: "Publicação e situação" },
];

/** Sem representante gravado nem escolhido, o comando omite a função: assim o
 * envio continua válido para bancos e Workers que conhecem só as seis funções. */
function officiatingCommand(o: Officiating, stored: boolean): Officiating {
  if (o.commissioner || stored) return o;
  const rest = { ...o };
  delete rest.commissioner;
  return rest;
}

export function GamesWorkspace(props: Props) {
  const isAdmin = (props.role ?? "admin") === "admin";
  const flexible = flexibleCompetitionEnabled(),
    formatAction = useRef<() => Promise<string>>(async () => "");
  const [formatDirty, setFormatDirty] = useState(false);
  const narrow = useNarrowScreen(),
    [filtersOpen, setFiltersOpen] = useState(false);
  const [editAccess, setEditAccess] = useState<GameEditAccess | null>(null);
  const listPosition = useRef({ y: 0, top: 0, left: 0, id: "" }),
    listScroll = useRef<HTMLDivElement>(null),
    nextBatch = useRef<HTMLDivElement>(null),
    listVersion = useRef({ scope: "", epoch: -1 }),
    sheetChanged = useRef(false),
    stageId = useId(),
    workspace = useRef<HTMLElement>(null);
  const [list, setList] = useState<{
      items: GameListItem[];
      hasMore: boolean;
      order: GameOrder;
    }>({ items: [], hasMore: false, order: initialOrder }),
    [searchInput, setSearchInput] = useState(""),
    [query, setQuery] = useState(""),
    [filters, setFilters] = useState<GameListFilters>({
      teamId: null,
      state: null,
      date: null,
    }),
    [teams, setTeams] = useState<RegistrationSnapshot[]>([]),
    [teamLoadError, setTeamLoadError] = useState(false),
    [teamAttempt, setTeamAttempt] = useState(0),
    [offset, setOffset] = useState(0),
    [order, setOrder] = useState<GameOrder>(initialOrder),
    [epoch, setEpoch] = useState(0),
    [loading, setLoading] = useState(false),
    [listError, setListError] = useState("");
  const [editor, setEditor] = useState<{
      game: SaveGame["game"];
      version: number;
      officiating: Officiating;
      officialNames: OfficialNames;
      actualTimes: ActualTimeFields;
      roundText: string;
    } | null>(null),
    [baseline, setBaseline] = useState(""),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [conflict, setConflict] = useState(false),
    [error, setError] = useState(""),
    [saveWarning, setSaveWarning] = useState(false),
    [status, setStatus] = useState("");
  const [chosen, setChosen] = useState<RegistrationSnapshot[]>([]),
    [auxiliary, setAuxiliary] = useState(false),
    [tab, setTab] = useState<EditorTab>("game"),
    [statusVisited, setStatusVisited] = useState(false),
    [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const saveAction = useRef<"save" | "next" | "sheet">("save");
  const pending = useRef<SaveGameEditor | null>(null),
    knownAck = useRef<{ id: string; version: number } | null>(null),
    sheetGuard = useRef<() => boolean>(() => true),
    auxGuard = useRef<() => boolean>(() => true),
    occurrenceGuard = useRef<() => boolean>(() => true),
    auxiliaryTrigger = useRef<HTMLButtonElement>(null),
    storedCommissioner = useRef(false),
    tabsId = useId(),
    returningFromAuxiliary = useRef(false),
    heading = useRef<HTMLHeadingElement>(null),
    alert = useRef<HTMLParagraphElement>(null);
  const [savedGame, setSavedGame] = useState<GameSnapshot | null>(null),
    [decisionLocked, setDecisionLocked] = useState(false),
    [sheetVisible, setSheetVisible] = useState(false),
    [walkover, setWalkover] = useState(false);
  const dirty =
    !!editor &&
    JSON.stringify({
      game: editor.game,
      officiating: editor.officiating,
      officialNames: editor.officialNames,
      actualTimes: editor.actualTimes,
      roundText: editor.roundText,
    }) !== baseline;
  function mayLeave() {
    return (
      !busy &&
      sheetGuard.current() &&
      auxGuard.current() &&
      occurrenceGuard.current() &&
      (!(dirty || uncertain || formatDirty) ||
        window.confirm(
          "Há alterações não salvas ou um envio não confirmado. Deseja sair deste jogo?",
        ))
    );
  }
  useEffect(() => {
    props.guard.current = mayLeave;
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
    if (!props.enabled) return;
    if (!auxiliary && returningFromAuxiliary.current) {
      returningFromAuxiliary.current = false;
      auxiliaryTrigger.current?.focus();
    } else if (editor && !auxiliary && !sheetVisible) {
      workspace.current
        ?.querySelector<HTMLInputElement>(
          '.game-editor-dialog input[aria-label="Inscrição mandante"]',
        )
        ?.focus();
    } else heading.current?.parentElement?.focus();
  }, [props.enabled, editor?.game.id, auxiliary]);
  useEffect(() => {
    if (error && props.enabled) alert.current?.focus();
  }, [error, props.enabled]);
  useEffect(() => {
    if (props.enabled && Object.keys(fieldErrors).length)
      workspace.current
        ?.querySelector<HTMLInputElement>(
          '.game-editor-dialog input[aria-invalid="true"]',
        )
        ?.focus();
  }, [fieldErrors, props.enabled]);
  function report(failure: unknown) {
    if (isSessionFailure(failure)) props.onSessionLost();
    else
      setError(
        failure instanceof Error
          ? failure.message
          : "Não foi possível concluir. Tente novamente.",
      );
  }
  useEffect(() => {
    if (searchInput === query) return;
    const timer = setTimeout(() => {
      setQuery(searchInput);
      setOffset(0);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchInput, query]);
  useEffect(() => {
    if (!props.enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    setTeamLoadError(false);
    async function loadTeams() {
      const options: RegistrationSnapshot[] = [];
      for (let teamOffset = 0; ; teamOffset += 20) {
        const params = new URLSearchParams({
          disputeId: props.disputeId,
          offset: String(teamOffset),
        });
        const result = await api(
          `/api/registrations?${params}`,
          registrationListingSchema,
          undefined,
          signal,
        );
        if (signal.aborted) return;
        options.push(...result.items);
        if (!result.hasMore) break;
      }
      setTeams(options);
    }
    void loadTeams().catch((failure: unknown) => {
      if (signal.aborted) return;
      if (isSessionFailure(failure)) props.onSessionLost();
      else setTeamLoadError(true);
    });
    return () => controller.abort();
  }, [props.enabled, props.disputeId, props.onSessionLost, teamAttempt]);
  useEffect(() => {
    if (!props.enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const scope = JSON.stringify([
      props.disputeId,
      query,
      order.column,
      order.direction,
      filters,
    ]);
    const newScope = listVersion.current.scope !== scope;
    const replace =
      offset === 0 || newScope || listVersion.current.epoch !== epoch;
    setLoading(true);
    setListError("");
    async function loadGames() {
      const items: GameListItem[] = [];
      try {
        let more = false;
        for (
          let pageOffset = replace ? 0 : offset;
          pageOffset <= offset;
          pageOffset += 20
        ) {
          const params = new URLSearchParams({
            disputeId: props.disputeId,
            q: query,
            offset: String(pageOffset),
            sort: order.column,
            direction: order.direction,
          });
          if (filters.teamId) params.set("teamId", filters.teamId);
          if (filters.state) params.set("state", filters.state);
          if (filters.date) params.set("date", filters.date);
          const result = await api(
            `/api/games?${params}`,
            gameListingSchema,
            undefined,
            signal,
          );
          items.push(...result.items);
          more = result.hasMore;
          if (!more) break;
        }
        if (signal.aborted) return;
        listVersion.current = { scope, epoch };
        if (newScope && listScroll.current) listScroll.current.scrollTop = 0;
        setList((previous) => ({
          items: [
            ...new Map(
              (replace ? items : [...previous.items, ...items]).map((game) => [
                game.id,
                game,
              ]),
            ).values(),
          ],
          hasMore: more,
          order,
        }));
      } catch (failure) {
        if (signal.aborted) return;
        if (isSessionFailure(failure)) props.onSessionLost();
        setListError(
          failure instanceof Error
            ? failure.message
            : "Não foi possível carregar os jogos.",
        );
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void loadGames();
    return () => controller.abort();
  }, [
    props.enabled,
    props.disputeId,
    query,
    filters,
    offset,
    order,
    epoch,
    props.onSessionLost,
  ]);
  useEffect(() => {
    const root = listScroll.current;
    const target = nextBatch.current;
    if (
      !root ||
      !target ||
      editor ||
      sheetVisible ||
      !props.enabled ||
      !list.hasMore ||
      loading ||
      listError
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          setOffset((value) => value + 20);
        }
      },
      { root, rootMargin: "0px 0px 96px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [editor, sheetVisible, props.enabled, list, loading, listError]);
  function accept(snapshot: GameEditorSnapshot) {
    const s = snapshot.game;
    if (s.disputeId !== props.disputeId)
      throw Error("Este jogo pertence a outro campeonato.");
    const g = document(s);
    setSavedGame(s);
    const names = emptyOfficialNames(),
      officiating = emptyOfficiating() as Officiating;
    for (const role of officialRoles) {
      const official = snapshot.officiating[role];
      if (official) {
        names[role] = official.name;
        officiating[role] = { kind: "existing", id: official.id };
      }
    }
    storedCommissioner.current = !!snapshot.officiating.commissioner;
    setEditor({
      game: g,
      version: s.version,
      officiating,
      officialNames: names,
      actualTimes: actualTimeFields(g),
      roundText: g.round == null ? "" : String(g.round),
    });
    setChosen([s.home, s.away]);
    setFieldErrors({});
    setBaseline(
      JSON.stringify({
        game: g,
        officiating,
        officialNames: names,
        actualTimes: actualTimeFields(g),
        roundText: g.round == null ? "" : String(g.round),
      }),
    );
    pending.current = null;
    knownAck.current = null;
    setUncertain(false);
    setConflict(false);
  }
  async function load(id: string, directSheet = false) {
    if (!mayLeave()) return;
    if (!editor) {
      listPosition.current = {
        y: window.scrollY,
        top: listScroll.current?.scrollTop ?? 0,
        left: listScroll.current?.scrollLeft ?? 0,
        id: `${directSheet ? "open-sheet-" : "open-game-"}${id}`,
      };
      sheetChanged.current = false;
    }
    setBusy(true);
    setError("");
    try {
      const [snapshot, access] = await Promise.all([
        api(`/api/games/${id}/editor`, gameEditorSnapshotSchema),
        isAdmin
          ? Promise.resolve<GameEditAccess | null>(null)
          : api(`/api/games/${id}/edit-access`, gameEditAccessSchema),
      ]);
      if (snapshot.game.id !== id)
        throw Error("Os dados recebidos não correspondem ao jogo.");
      if (editor?.game.id !== id) {
        setTab("game");
        setStatusVisited(false);
      }
      setEditAccess(access);
      accept(snapshot);
      if (directSheet) {
        setWalkover(false);
        setSheetVisible(true);
      }
      setStatus("");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function save(action: "save" | "next" | "sheet" = "save") {
    if (!editor || busy || conflict) return;
    if (
      !pending.current &&
      savedGame?.state === "finished" &&
      actualTimeError(editor.actualTimes)
    ) {
      setTab("game");
      setError(actualTimeError(editor.actualTimes));
      return;
    }
    if (
      !pending.current &&
      officialRoles.some(
        (role) =>
          editor.officialNames[role].trim() && !editor.officiating[role],
      )
    ) {
      setTab("officials");
      setError(
        "Selecione um oficial da lista ou escolha Usar novo oficial para cada nome digitado.",
      );
      return;
    }
    if (
      !pending.current &&
      ((editor.officiating.umpire1 && !editor.officiating.referee) ||
        (editor.officiating.umpire2 && !editor.officiating.umpire1) ||
        (editor.officiating.timer && !editor.officiating.scorer) ||
        (editor.officiating.shotClock && !editor.officiating.timer))
    ) {
      setTab("officials");
      setError(
        "Preencha as funções de arbitragem em sequência, sem deixar a função anterior vazia.",
      );
      return;
    }
    if (!pending.current) {
      saveAction.current = action;
      const fields: Record<string, string> = {};
      if (!editor.game.homeRegistrationId)
        fields.home = "Selecione uma equipe mandante da lista.";
      if (!editor.game.awayRegistrationId)
        fields.away = "Selecione uma equipe visitante da lista.";
      if (
        editor.game.homeRegistrationId &&
        editor.game.homeRegistrationId === editor.game.awayRegistrationId
      )
        fields.away = "Escolha uma equipe diferente do mandante.";
      if (
        editor.game.round != null &&
        (!Number.isInteger(editor.game.round) ||
          editor.game.round < 1 ||
          editor.game.round > 2147483647)
      )
        fields.round = "Informe um número inteiro maior que zero.";
      setFieldErrors(fields);
      if (Object.keys(fields).length) {
        setTab("game");
        setError("Revise os campos indicados antes de salvar.");
        return;
      }
    }
    const parsed = saveGameEditorSchema.safeParse(
      pending.current ?? {
        commandId: crypto.randomUUID(),
        expectedVersion: editor.version,
        game: editor.game,
        officiating: officiatingCommand(
          editor.officiating,
          storedCommissioner.current,
        ),
      },
    );
    if (!parsed.success) {
      setError(
        "Escolha duas inscrições distintas do campeonato. Confira a data antes do horário e os demais campos.",
      );
      return;
    }
    pending.current = parsed.data;
    setBusy(true);
    setError("");
    try {
      const result =
        knownAck.current ??
        (await api(
          `/api/games/${editor.game.id}/editor`,
          saveResultSchema,
          pending.current,
        ));
      knownAck.current = result;
      const snapshot = await api(
        `/api/games/${result.id}/editor`,
        gameEditorSnapshotSchema,
      );
      const intent = saveAction.current;
      const organizationWarning = flexible ? await formatAction.current() : "";
      setSaveWarning(!!organizationWarning);
      accept(snapshot);
      if (intent === "next") beginNew(snapshot.game);
      // A format warning needs to be read in this window first.
      if (intent === "sheet" && !organizationWarning) {
        setWalkover(false);
        setSheetVisible(true);
      }
      setStatus(
        organizationWarning ||
          (intent === "next"
            ? "Jogo salvo. Preencha o próximo confronto."
            : "Jogo salvo"),
      );
      setEpoch((v) => v + 1);
      props.onSaved();
    } catch (e) {
      if (
        !knownAck.current &&
        e instanceof ApiFailure &&
        [400, 409].includes(e.status)
      ) {
        pending.current = null;
        setUncertain(false);
        setConflict(
          e.status === 409 &&
            e.code !== "official_homonym_confirmation_required",
        );
      } else setUncertain(true);
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function change<K extends keyof SaveGame["game"]>(
    key: K,
    value: SaveGame["game"][K],
  ) {
    if (busy || uncertain || conflict) return;
    setEditor((s) => (s ? { ...s, game: { ...s.game, [key]: value } } : s));
    setFieldErrors({});
    setError("");
    setStatus("");
  }
  function changeTime(field: "date" | "start" | "end", value: string) {
    if (busy || uncertain || conflict) return;
    setEditor((s) =>
      s ? { ...s, game: changeGameTime(s.game, field, value) } : s,
    );
    setStatus("");
  }
  function changeActualTime<K extends keyof ActualTimeFields>(
    field: K,
    value: ActualTimeFields[K],
  ) {
    if (busy || uncertain || conflict) return;
    setEditor((s) => {
      if (!s) return s;
      const actualTimes = changeActualTimeField(s.actualTimes, field, value);
      return {
        ...s,
        actualTimes,
        game: applyActualTimeFields(s.game, actualTimes),
      };
    });
    setError("");
    setStatus("");
  }
  const operatorReadOnly = !isAdmin && !!editAccess && !editAccess.canEdit;
  const matchupLocked =
    !isAdmin && !!editor?.version && !!editAccess && !editAccess.canEditMatchup;
  const accessNotice = !isAdmin ? gameEditAccessNotice(editAccess) : "";
  const timeError =
    editor && savedGame?.state === "finished"
      ? actualTimeError(editor.actualTimes)
      : "";
  const visibleTabs = editorTabs.filter(
      (t) => t.id !== "status" || (savedGame && !operatorReadOnly),
    ),
    officialCount = editor
      ? officialRoles.filter((r) => editor.officialNames[r].trim()).length
      : 0;
  function openTab(next: EditorTab) {
    if (next === "status") setStatusVisited(true);
    setTab(next);
  }
  const needsSave = !operatorReadOnly && (!savedGame || dirty || formatDirty);
  const showDialog = !!editor && !auxiliary && !sheetVisible;
  const feedback = (
    <>
      {error && (
        <p role="alert" ref={alert} tabIndex={-1} className="access-error">
          {error}
        </p>
      )}
      <p role="status">
        {busy
          ? "Aguarde…"
          : uncertain
            ? "Envio não confirmado"
            : conflict
              ? "Conflito de versão"
              : dirty
                ? "Jogo não salvo"
                : status}
      </p>
    </>
  );
  function closeEditor() {
    if (mayLeave()) {
      setSheetVisible(false);
      setEditor(null);
      setEditAccess(null);
      requestAnimationFrame(() => {
        window.document
          .getElementById(listPosition.current.id)
          ?.focus({ preventScroll: true });
        listScroll.current?.scrollTo(
          listPosition.current.left,
          listPosition.current.top,
        );
        window.scrollTo(0, listPosition.current.y);
      });
      if (sheetChanged.current) {
        sheetChanged.current = false;
        setEpoch((value) => value + 1);
      }
      setStatus("");
      pending.current = null;
      knownAck.current = null;
      setUncertain(false);
      setConflict(false);
      setError("");
    }
  }
  function beginNew(previous?: GameSnapshot) {
    setEditAccess(null);
    const fresh = {
      game: {
        id: crypto.randomUUID(),
        disputeId: props.disputeId,
        homeRegistrationId: "",
        awayRegistrationId: "",
        date: previous?.date ?? null,
        time: null,
        startAt: null,
        endAt: null,
        venue: previous?.venue ?? null,
        number: null,
        stageKind: "round_robin" as const,
        round: previous?.round ?? null,
        knockoutStage: null,
      },
      version: 0,
      officiating: emptyOfficiating(),
      officialNames: emptyOfficialNames(),
      actualTimes: { date: "", start: "", end: "", endNextDay: false },
      roundText: previous?.round == null ? "" : String(previous.round),
    };
    setEditor(fresh);
    setBaseline(
      JSON.stringify({
        game: fresh.game,
        officiating: fresh.officiating,
        officialNames: fresh.officialNames,
        actualTimes: fresh.actualTimes,
        roundText: fresh.roundText,
      }),
    );
    setSavedGame(null);
    setChosen([]);
    setError("");
    setStatus("");
    setUncertain(false);
    setConflict(false);
    setFieldErrors({});
    setTab("game");
    setStatusVisited(false);
    storedCommissioner.current = false;
    pending.current = null;
    knownAck.current = null;
    saveAction.current = "save";
  }
  function changeListFilters(next: Partial<GameListFilters>) {
    setFilters((current) => ({ ...current, ...next }));
    setOffset(0);
  }
  const filtered = Boolean(
    searchInput.trim() || filters.teamId || filters.state || filters.date,
  );
  function sortList(column: GameOrder["column"], direction?: "asc" | "desc") {
    setOrder({
      column,
      direction:
        direction ??
        (order.column === column && order.direction === "asc" ? "desc" : "asc"),
    });
    setOffset(0);
  }
  const listActions: MenuAction[] = [];
  if (narrow && !editor)
    listActions.push({
      label: filtersOpen ? "Ocultar filtros" : "Filtrar e ordenar",
      onSelect: () => setFiltersOpen((value) => !value),
    });
  if (isAdmin && props.onImportPdfs)
    listActions.push({
      label: "Importar PDFs",
      onSelect: () => {
        if (mayLeave()) props.onImportPdfs?.();
      },
    });
  const listRetry = listError && (
    <div className="game-list-error">
      <p role="alert">{listError}</p>
      <button
        type="button"
        className="secondary"
        onClick={() => setEpoch((value) => value + 1)}
      >
        Tentar novamente
      </button>
    </div>
  );
  return (
    <section className="games-workspace" ref={workspace}>
      <AdminToast
        tone={error ? "error" : saveWarning ? "warning" : "success"}
        announce={!error}
        message={
          props.enabled && !sheetVisible && !auxiliary && !busy
            ? error || (!uncertain && !conflict && !dirty ? status : "")
            : ""
        }
      />
      {!sheetVisible && !auxiliary && (
        <div className="competition-title" tabIndex={-1}>
          <h3 ref={heading} className="sr-only">
            Jogos
          </h3>
          {!editor && (
            <div
              className={`game-list-filters${filtersOpen ? " is-open" : ""}`}
              role="group"
              aria-label="Filtros dos jogos"
            >
              <label className="bb-query-field">
                <span className="bb-query-label">Buscar jogo</span>
                <SearchInput
                  placeholder="Buscar jogo…"
                  maxLength={120}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </label>
              <label className="bb-query-field">
                <span className="bb-query-label">Equipe</span>
                <select
                  value={filters.teamId ?? ""}
                  onChange={(e) =>
                    changeListFilters({ teamId: e.target.value || null })
                  }
                >
                  <option value="">Todas as equipes</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="bb-query-field">
                <span className="bb-query-label">Situação</span>
                <select
                  value={filters.state ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    changeListFilters({
                      state:
                        value === "finished" || value === "scheduled"
                          ? value
                          : null,
                    });
                  }}
                >
                  <option value="">Todas as situações</option>
                  <option value="finished">Encerrado</option>
                  <option value="scheduled">Sem resultado</option>
                </select>
              </label>
              <label className="bb-query-field">
                <span className="bb-query-label">Data</span>
                <input
                  placeholder="Data…"
                  type="date"
                  min="0001-01-01"
                  max="9999-12-31"
                  value={filters.date ?? ""}
                  onChange={(e) => {
                    if (e.target.validity.valid)
                      changeListFilters({ date: e.target.value || null });
                  }}
                />
              </label>
              {narrow && (
                <label className="bb-query-field">
                  <span className="bb-query-label">Ordenar por</span>
                  <select
                    value={`${order.column}-${order.direction}`}
                    onChange={(e) => {
                      const [column, direction] = e.target.value.split("-");
                      sortList(
                        column as GameOrder["column"],
                        direction as GameOrder["direction"],
                      );
                    }}
                  >
                    {listColumns.flatMap(([column, label]) => [
                      <option key={column} value={`${column}-asc`}>
                        Ordem: {label} ↑
                      </option>,
                      <option key={`${column}-desc`} value={`${column}-desc`}>
                        Ordem: {label} ↓
                      </option>,
                    ])}
                  </select>
                </label>
              )}
            </div>
          )}
          {!editor && filtered && (
            <button
              type="button"
              className="secondary"
              aria-label="Limpar filtros"
              onClick={() => {
                setSearchInput("");
                setQuery("");
                changeListFilters({ teamId: null, state: null, date: null });
              }}
            >
              Limpar
            </button>
          )}
          <button
            type="button"
            className="primary game-list-add"
            disabled={busy || decisionLocked}
            onClick={() => {
              if (!mayLeave()) return;
              beginNew();
            }}
          >
            <Icon name="plus" /> Novo jogo
          </button>
          {listActions.length > 0 && (
            <ActionMenu
              label="Mais ações dos jogos"
              disabled={busy}
              actions={listActions}
            />
          )}
          {!editor && loading && list.items.length > 0 && (
            <span className="game-list-updating" role="status">
              Atualizando jogos…
            </span>
          )}
        </div>
      )}
      {!sheetVisible && !auxiliary && !editor && teamLoadError && (
        <div className="game-list-error">
          <p role="alert">Não foi possível carregar as equipes do filtro.</p>
          <button
            type="button"
            className="secondary"
            onClick={() => setTeamAttempt((current) => current + 1)}
          >
            Recarregar equipes
          </button>
        </div>
      )}
      {!showDialog && feedback}
      {auxiliary ? (
        <>
          <button
            className="secondary"
            onClick={() => {
              if (auxGuard.current()) {
                returningFromAuxiliary.current = true;
                setAuxiliary(false);
                setEpoch((v) => v + 1);
              }
            }}
          >
            Voltar ao jogo
          </button>
          <TeamsWorkspace
            disputeId={props.disputeId}
            role={props.role}
            gender={props.gender}
            enabled={props.enabled}
            guard={auxGuard}
            onSessionLost={props.onSessionLost}
            onSaved={() => {
              setEpoch((v) => v + 1);
              props.onSaved();
            }}
          />
        </>
      ) : sheetVisible && savedGame ? (
        <GameSheetWorkspace
          key={savedGame.id}
          game={savedGame}
          role={props.role}
          editAccess={editAccess}
          walkover={walkover}
          gender={props.gender}
          enabled={props.enabled}
          guard={sheetGuard}
          onSessionLost={props.onSessionLost}
          onSaved={() => {
            sheetChanged.current = true;
            props.onSaved();
          }}
          onBack={() => setSheetVisible(false)}
          onBackToGames={closeEditor}
        />
      ) : editor ? (
        <AdminDialog
          title={
            editor.version
              ? ["Editar jogo", savedGame?.number].filter(Boolean).join(" ")
              : "Novo jogo"
          }
          open={props.enabled}
          busy={busy}
          onClose={closeEditor}
          closeLabel="Voltar à lista de jogos"
          iconClose
          className="game-editor-dialog"
          closeOnBackdrop
          footer={
            <>
              <span className="game-save-note" role="status">
                {busy
                  ? "Salvando…"
                  : uncertain
                    ? "Envio não confirmado"
                    : dirty || formatDirty
                      ? "Alterações não salvas"
                      : status ||
                        (savedGame
                          ? "Nenhuma alteração pendente"
                          : "Preencha o confronto para salvar")}
              </span>
              <div className="game-footer-actions">
                {!editor.version && !uncertain && (
                  <button
                    className="secondary"
                    disabled={busy || conflict || decisionLocked}
                    onClick={() => void save("next")}
                  >
                    Salvar e adicionar outro
                  </button>
                )}
                {!uncertain && (
                  <button
                    className="secondary"
                    disabled={busy || conflict || decisionLocked}
                    onClick={() => {
                      if (!occurrenceGuard.current()) return;
                      if (needsSave) {
                        void save("sheet");
                        return;
                      }
                      setWalkover(false);
                      setSheetVisible(true);
                    }}
                  >
                    {operatorReadOnly
                      ? "Ver súmula"
                      : needsSave
                        ? "Salvar e abrir súmula"
                        : "Abrir súmula"}
                  </button>
                )}
                <button
                  className={`secondary game-close${dirty || formatDirty ? " game-cancel" : ""}`}
                  disabled={busy}
                  onClick={closeEditor}
                >
                  {dirty || formatDirty ? "Descartar alterações" : "Fechar"}
                </button>
                {conflict && (
                  <button
                    disabled={busy}
                    onClick={() => void load(editor.game.id)}
                  >
                    Recarregar jogo
                  </button>
                )}
                <button
                  className="primary"
                  disabled={
                    busy || conflict || decisionLocked || operatorReadOnly
                  }
                  onClick={() => void save()}
                >
                  {uncertain
                    ? knownAck.current
                      ? "Recuperar jogo salvo"
                      : "Repetir o mesmo envio"
                    : "Salvar jogo"}
                </button>
              </div>
            </>
          }
        >
          {error && (
            <p role="alert" ref={alert} tabIndex={-1} className="access-error">
              {error}
            </p>
          )}
          <div className="teams-inline">
            {props.contextLabel && (
              <p className="game-context">{props.contextLabel}</p>
            )}
            <div
              className="game-tabs"
              role="tablist"
              aria-label="Seções do jogo"
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                const ids = visibleTabs.map((t) => t.id);
                const index = ids.indexOf(tab);
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? ids.length - 1
                      : (index +
                          (event.key === "ArrowRight" ? 1 : -1) +
                          ids.length) %
                        ids.length;
                event.preventDefault();
                openTab(ids[next]);
                window.document
                  .getElementById(`${tabsId}-${ids[next]}-tab`)
                  ?.focus();
              }}
            >
              {visibleTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`${tabsId}-${t.id}-tab`}
                  aria-controls={`${tabsId}-${t.id}`}
                  aria-selected={tab === t.id}
                  tabIndex={tab === t.id ? 0 : -1}
                  className="game-tab"
                  onClick={() => openTab(t.id)}
                >
                  {t.label}
                  {t.id === "officials" && (
                    <span className="game-tab-count">
                      {officialCount}/{officialRoles.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id={`${tabsId}-game`}
              aria-labelledby={`${tabsId}-game-tab`}
              className="game-tab-panel"
              hidden={tab !== "game"}
            >
              {accessNotice && (
                <p className="game-callout" role="status">
                  {accessNotice}
                </p>
              )}
              {!operatorReadOnly &&
                matchupLocked &&
                savedGame?.state !== "finished" && (
                  <p className="game-callout" role="status">
                    Confronto pré-definido: equipes e fase permanecem fixas.
                    Você pode usar Trocar mando, preencher agenda e arbitragem e
                    lançar a súmula.
                  </p>
                )}
              {savedGame?.state === "finished" && !operatorReadOnly && (
                <p className="game-callout">
                  Jogo encerrado: o confronto e a agenda ficam fixos. Atualize
                  os horários reais e os oficiais. Para corrigir a súmula, abra
                  Abrir súmula e use Salvar e republicar.
                </p>
              )}
              <fieldset
                className="game-confrontation"
                disabled={
                  busy ||
                  uncertain ||
                  conflict ||
                  decisionLocked ||
                  operatorReadOnly ||
                  savedGame?.state === "finished"
                }
              >
                <legend>Confronto</legend>
                <div className="game-swap-row">
                  {editor.version > 0 && (
                    <button
                      type="button"
                      className="game-add-registration game-swap-mando"
                      disabled={
                        !editor.game.homeRegistrationId ||
                        !editor.game.awayRegistrationId
                      }
                      onClick={() => {
                        if (
                          busy ||
                          uncertain ||
                          conflict ||
                          decisionLocked ||
                          operatorReadOnly ||
                          savedGame?.state === "finished"
                        )
                          return;
                        setEditor((current) =>
                          current
                            ? {
                                ...current,
                                game: {
                                  ...current.game,
                                  homeRegistrationId:
                                    current.game.awayRegistrationId,
                                  awayRegistrationId:
                                    current.game.homeRegistrationId,
                                },
                              }
                            : current,
                        );
                        setFieldErrors({});
                        setError("");
                        setStatus("");
                      }}
                    >
                      Trocar mando
                    </button>
                  )}
                </div>
                <div className="game-opponents">
                  {(["homeRegistrationId", "awayRegistrationId"] as const).map(
                    (key, i) => (
                      <GamePicker
                        key={key}
                        kind="registration"
                        label={i ? "Visitante" : "Mandante"}
                        accessibleLabel={
                          i ? "Inscrição visitante" : "Inscrição mandante"
                        }
                        value={
                          chosen.find((r) => r.id === editor.game[key])?.name ??
                          ""
                        }
                        excludedId={
                          editor.game[
                            i ? "homeRegistrationId" : "awayRegistrationId"
                          ]
                        }
                        disputeId={props.disputeId}
                        disabled={
                          busy ||
                          uncertain ||
                          conflict ||
                          decisionLocked ||
                          operatorReadOnly ||
                          matchupLocked ||
                          savedGame?.state === "finished"
                        }
                        invalid={fieldErrors[i ? "away" : "home"]}
                        onSessionLost={props.onSessionLost}
                        onChange={(value, r) => {
                          if (r)
                            setChosen((rows) => [
                              ...rows.filter((x) => x.id !== r.id),
                              r,
                            ]);
                          change(key, value);
                        }}
                      />
                    ),
                  )}
                </div>
                {isAdmin && (
                  <div className="game-registration-tools">
                    <button
                      ref={auxiliaryTrigger}
                      type="button"
                      className="game-add-registration"
                      onClick={() => {
                        if (occurrenceGuard.current()) setAuxiliary(true);
                      }}
                    >
                      Criar ou editar inscrição aqui
                    </button>
                  </div>
                )}
              </fieldset>
              <fieldset
                className="game-agenda"
                disabled={
                  busy ||
                  uncertain ||
                  conflict ||
                  decisionLocked ||
                  operatorReadOnly ||
                  savedGame?.state === "finished"
                }
              >
                {savedGame?.state === "finished" ? (
                  <legend className="admin-visually-hidden">
                    Local e número
                  </legend>
                ) : (
                  <legend>
                    Agenda <span>Preenchimento opcional</span>
                  </legend>
                )}
                <div
                  className={`game-agenda-grid${savedGame?.state === "finished" ? " is-fixed" : ""}`}
                >
                  {savedGame?.state !== "finished" && (
                    <>
                      <label>
                        Data do jogo
                        <input
                          type="date"
                          name="gameDate"
                          autoComplete="off"
                          value={gameTimeFields(editor.game).date}
                          onChange={(e) => changeTime("date", e.target.value)}
                        />
                      </label>
                      <label>
                        Hora de início
                        <input
                          type="time"
                          name="gameStart"
                          autoComplete="off"
                          value={gameTimeFields(editor.game).start}
                          disabled={!gameTimeFields(editor.game).date}
                          onChange={(e) => changeTime("start", e.target.value)}
                        />
                      </label>
                      <label>
                        Hora de fim
                        <input
                          type="time"
                          name="gameEnd"
                          autoComplete="off"
                          value={gameTimeFields(editor.game).end}
                          disabled={
                            !gameTimeFields(editor.game).date ||
                            !gameTimeFields(editor.game).start
                          }
                          onChange={(e) => changeTime("end", e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <VenuePicker
                    value={editor.game.venue ?? ""}
                    onChange={(value) => change("venue", value || null)}
                    disabled={
                      busy ||
                      uncertain ||
                      conflict ||
                      decisionLocked ||
                      operatorReadOnly ||
                      savedGame?.state === "finished" ||
                      !props.enabled
                    }
                    onSessionLost={props.onSessionLost}
                  />
                  <label>
                    Nº
                    <input
                      aria-label="Número do jogo"
                      name="gameNumber"
                      autoComplete="off"
                      maxLength={40}
                      placeholder="Ex.: 024…"
                      value={editor.game.number ?? ""}
                      onChange={(e) => change("number", e.target.value || null)}
                    />
                  </label>
                </div>
                {savedGame?.state !== "finished" && (
                  <p className="game-agenda-hint" role="status">
                    {editor.game.endAt &&
                      "Duração total (inclui intervalos): " +
                        `${Math.floor(durationMinutes(editor.game.startAt, editor.game.endAt)! / 60)}h${String(durationMinutes(editor.game.startAt, editor.game.endAt)! % 60).padStart(2, "0")}min.`}
                    {editor.game.startAt &&
                      editor.game.endAt &&
                      editor.game.startAt.slice(0, 10) !==
                        editor.game.endAt.slice(0, 10) &&
                      " Término no dia seguinte."}
                  </p>
                )}
              </fieldset>
              {savedGame?.state === "finished" && (
                <>
                  <fieldset
                    className="competition-form game-actual-times-section"
                    disabled={
                      busy ||
                      uncertain ||
                      conflict ||
                      decisionLocked ||
                      operatorReadOnly
                    }
                  >
                    <legend className="admin-visually-hidden">
                      Horários reais
                    </legend>
                    <div className="game-actual-times">
                      <label>
                        Data dos horários reais
                        <input
                          type="date"
                          name="actualDate"
                          autoComplete="off"
                          value={editor.actualTimes.date}
                          aria-describedby="actual-time-help actual-time-error"
                          aria-invalid={!!timeError && !editor.actualTimes.date}
                          onChange={(e) =>
                            changeActualTime("date", e.target.value)
                          }
                        />
                      </label>
                      <label>
                        Hora de início
                        <input
                          type="time"
                          value={editor.actualTimes.start}
                          name="actualStartTime"
                          autoComplete="off"
                          aria-describedby="actual-time-help actual-time-error"
                          aria-invalid={
                            !!timeError && !editor.actualTimes.start
                          }
                          onChange={(e) =>
                            changeActualTime("start", e.target.value)
                          }
                        />
                      </label>
                      <label>
                        Hora de fim
                        <input
                          type="time"
                          value={editor.actualTimes.end}
                          name="actualEndTime"
                          autoComplete="off"
                          aria-describedby="actual-time-help actual-time-error"
                          aria-invalid={!!timeError}
                          onChange={(e) =>
                            changeActualTime("end", e.target.value)
                          }
                        />
                      </label>
                      <label className="reg-check game-end-next-day">
                        <input
                          type="checkbox"
                          name="actualEndNextDay"
                          checked={editor.actualTimes.endNextDay}
                          aria-describedby="actual-time-help actual-time-error"
                          onChange={(e) =>
                            changeActualTime("endNextDay", e.target.checked)
                          }
                        />
                        Termina no dia seguinte
                      </label>
                      <p role="status">
                        Duração total (inclui intervalos):{" "}
                        {durationMinutes(
                          editor.game.startAt,
                          editor.game.endAt,
                        ) === null || !!timeError
                          ? "Informe início e fim válidos para calcular."
                          : `${durationMinutes(editor.game.startAt, editor.game.endAt)} min`}
                      </p>
                    </div>
                    <p
                      id="actual-time-help"
                      className="game-actual-time-feedback"
                    >
                      Fim anterior ao início marca o dia seguinte
                      automaticamente.
                    </p>
                    <p
                      id="actual-time-error"
                      className={`game-actual-time-feedback${timeError ? " access-error" : ""}`}
                      aria-live="polite"
                    >
                      {timeError}
                    </p>
                  </fieldset>
                </>
              )}
              <fieldset
                className="game-classification"
                disabled={
                  busy ||
                  uncertain ||
                  conflict ||
                  decisionLocked ||
                  operatorReadOnly ||
                  matchupLocked
                }
              >
                <legend>Rodada e fase</legend>
                <GamePicker
                  kind="round"
                  label="Rodada"
                  accessibleLabel="Rodada (opcional)"
                  value={editor.roundText}
                  disputeId={props.disputeId}
                  disabled={
                    busy ||
                    uncertain ||
                    conflict ||
                    decisionLocked ||
                    operatorReadOnly ||
                    matchupLocked
                  }
                  invalid={fieldErrors.round}
                  onSessionLost={props.onSessionLost}
                  onChange={(value) => {
                    if (busy || uncertain || conflict) return;
                    setEditor((s) =>
                      s
                        ? {
                            ...s,
                            roundText: value,
                            game: {
                              ...s.game,
                              round: value ? Number(value) : null,
                            },
                          }
                        : s,
                    );
                    setFieldErrors({});
                    setError("");
                    setStatus("");
                  }}
                />
                <div className="game-knockout-fields">
                  <div className="game-knockout">
                    <label className="game-knockout-check">
                      <input
                        type="checkbox"
                        name="knockout"
                        checked={editor.game.stageKind === "knockout"}
                        aria-controls={stageId}
                        onChange={(e) => {
                          const knockout = e.target.checked;
                          if (busy || uncertain || conflict) return;
                          setEditor((s) =>
                            s
                              ? {
                                  ...s,
                                  game: {
                                    ...s.game,
                                    stageKind: knockout
                                      ? "knockout"
                                      : "round_robin",
                                    knockoutStage: knockout
                                      ? s.game.knockoutStage
                                      : null,
                                  },
                                }
                              : s,
                          );
                          setStatus("");
                        }}
                      />
                      Jogo de eliminatória
                    </label>
                  </div>
                  <div
                    id={stageId}
                    hidden={editor.game.stageKind !== "knockout"}
                  >
                    <GamePicker
                      kind="stage"
                      label="Etapa (opcional)"
                      value={editor.game.knockoutStage ?? ""}
                      disputeId={props.disputeId}
                      disabled={
                        busy ||
                        uncertain ||
                        conflict ||
                        decisionLocked ||
                        operatorReadOnly ||
                        matchupLocked
                      }
                      onSessionLost={props.onSessionLost}
                      onChange={(value) =>
                        change("knockoutStage", value || null)
                      }
                    />
                  </div>
                </div>
              </fieldset>
              {isAdmin && flexible && (
                <GameFormatAssignment
                  key={`format-${editor.game.id}`}
                  disputeId={props.disputeId}
                  gameId={editor.game.id}
                  disabled={busy || uncertain || conflict || !props.enabled}
                  action={formatAction}
                  onDirty={setFormatDirty}
                  onSessionLost={props.onSessionLost}
                />
              )}
            </div>
            <div
              role="tabpanel"
              id={`${tabsId}-officials`}
              aria-labelledby={`${tabsId}-officials-tab`}
              className="game-tab-panel"
              hidden={tab !== "officials"}
            >
              <p className="game-tab-intro">
                Todas as funções são opcionais. Em quadra e na mesa, preencha na
                ordem; o representante é independente.
              </p>
              <OfficiatingEditor
                slots={editor.officiating}
                names={editor.officialNames}
                disabled={
                  busy ||
                  uncertain ||
                  conflict ||
                  decisionLocked ||
                  operatorReadOnly ||
                  !props.enabled
                }
                onSessionLost={props.onSessionLost}
                onChange={(officiating, officialNames) => {
                  setEditor((s) =>
                    s ? { ...s, officiating, officialNames } : s,
                  );
                  setStatus("");
                }}
              />
            </div>
            {savedGame && !operatorReadOnly && statusVisited && (
              <div
                role="tabpanel"
                id={`${tabsId}-status`}
                aria-labelledby={`${tabsId}-status-tab`}
                className="game-tab-panel"
                hidden={tab !== "status"}
              >
                <p className="game-tab-intro">
                  Cada seção grava pelo próprio botão, sem Salvar jogo.
                  {!flexible && " Salvar o jogo não publica o resultado."}
                </p>
                {(dirty || uncertain || conflict) && (
                  <p className="game-callout" role="status">
                    Salve ou descarte as alterações do jogo antes de mudar a
                    publicação ou a situação.
                  </p>
                )}
                {isAdmin && flexible && (
                  <GameVisibilityPanel
                    key={`visibility-${savedGame.id}`}
                    game={savedGame}
                    enabled={
                      props.enabled &&
                      !busy &&
                      !dirty &&
                      !uncertain &&
                      !conflict
                    }
                    onSessionLost={props.onSessionLost}
                    onSaved={() => {
                      setEpoch((v) => v + 1);
                      props.onSaved();
                    }}
                  />
                )}
                <section
                  className="regulation game-walkover"
                  aria-labelledby={`${tabsId}-walkover`}
                >
                  <h4 id={`${tabsId}-walkover`}>W.O.</h4>
                  <p>
                    Escolha a equipe ausente e publique. Um W.O. já registrado é
                    desfeito na mesma tela.
                  </p>
                  <button
                    type="button"
                    className="secondary"
                    disabled={
                      !props.enabled ||
                      busy ||
                      dirty ||
                      uncertain ||
                      conflict ||
                      decisionLocked
                    }
                    onClick={() => {
                      if (!occurrenceGuard.current()) return;
                      setWalkover(true);
                      setSheetVisible(true);
                    }}
                  >
                    Registrar W.O.
                  </button>
                </section>
                {isAdmin && (
                  <GameOccurrencePanel
                    key={`occurrence-${savedGame.id}`}
                    game={savedGame}
                    walkoverElsewhere
                    enabled={
                      props.enabled &&
                      !busy &&
                      !dirty &&
                      !uncertain &&
                      !conflict
                    }
                    guard={occurrenceGuard}
                    onLockedChange={setDecisionLocked}
                    onSessionLost={props.onSessionLost}
                    onSaved={props.onSaved}
                  />
                )}
              </div>
            )}
          </div>
        </AdminDialog>
      ) : (
        <>
          {offset === 0 && listRetry}
          <div
            className="admin-table-scroll game-list-scroll"
            ref={listScroll}
            role="region"
            aria-label="Tabela de jogos"
            aria-busy={loading}
            tabIndex={0}
          >
            <table className="admin-data-table" role="table">
              <caption className="admin-visually-hidden">
                Jogos do campeonato
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  {listColumns.map(([column, label]) => (
                    <th
                      key={column}
                      role="columnheader"
                      scope="col"
                      className={column === "number" ? "numeric" : undefined}
                      aria-sort={
                        list.order.column === column
                          ? list.order.direction === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        className="admin-sort"
                        aria-label={`Ordenar por ${label}`}
                        onClick={() => sortList(column)}
                      >
                        {label}
                        {list.order.column === column && (
                          <span aria-hidden="true">
                            {list.order.direction === "asc" ? " ↑" : " ↓"}
                          </span>
                        )}
                      </button>
                    </th>
                  ))}
                  <th
                    role="columnheader"
                    scope="col"
                    className="game-list-operations"
                  >
                    <span className="admin-visually-hidden">Editar</span>
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {list.items.map((g) => {
                  const score = g.score
                    ? `${g.score.home} × ${g.score.away}`
                    : null;
                  return (
                    <tr key={g.id} role="row">
                      <td role="cell" className="game-list-number numeric">
                        {g.number ?? "—"}
                      </td>
                      <td role="cell" className="game-list-matchup">
                        <button
                          type="button"
                          className="game-list-open"
                          id={`open-sheet-${g.id}`}
                          aria-label={`Súmula de ${g.home.name} × ${g.away.name}${score ? `, placar ${score}` : ""}`}
                          title="Abrir a súmula"
                          disabled={busy}
                          onClick={() => void load(g.id, true)}
                        >
                          {g.home.name}{" "}
                          <span className="game-list-score">
                            {score ?? "×"}
                          </span>{" "}
                          {g.away.name}
                        </button>
                      </td>
                      <td role="cell" className="game-list-date">
                        {g.date ? (
                          <time
                            dateTime={g.date + (g.time ? `T${g.time}` : "")}
                            title={g.date.split("-").reverse().join("/")}
                          >
                            {g.date.split("-").slice(1).reverse().join("/")}
                            {g.time && ` · ${g.time}`}
                          </time>
                        ) : (
                          "A definir"
                        )}
                      </td>
                      <td
                        role="cell"
                        className="game-list-venue"
                        title={g.venue ?? undefined}
                      >
                        {g.venue ?? "A definir"}
                      </td>
                      <td role="cell" className="game-list-status">
                        <span
                          className={`game-list-state${g.state === "finished" || g.decision ? " is-finished" : g.draft ? " is-draft" : ""}`}
                        >
                          <Icon
                            name={
                              g.state === "finished" || g.decision
                                ? "check"
                                : g.draft
                                  ? "edit"
                                  : "clock"
                            }
                          />
                          {g.decision === "wo"
                            ? "W.O."
                            : g.decision === "award"
                              ? "Decisão"
                              : g.state === "finished"
                                ? "Encerrado"
                                : g.draft
                                  ? "Rascunho"
                                  : "Sem resultado"}
                        </span>
                      </td>
                      <td role="cell" className="game-list-operations">
                        <button
                          type="button"
                          className="game-list-edit"
                          id={`open-game-${g.id}`}
                          aria-label={`Editar jogo ${g.home.name} × ${g.away.name}`}
                          title="Editar jogo"
                          disabled={busy}
                          onClick={() => void load(g.id)}
                        >
                          <Icon name="edit" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {loading && list.items.length === 0 && (
              <p role="status">Carregando jogos…</p>
            )}
            {offset > 0 && listRetry}
            {!loading && !listError && !list.items.length && (
              <p>Nenhum jogo encontrado neste campeonato.</p>
            )}
            {list.hasMore && !listError && (
              <div
                ref={nextBatch}
                className="game-list-next"
                aria-hidden="true"
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { z } from "zod";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import { ageWarningText, type AgeWarning } from "./age-warning";
import {
  emptyPerson,
  personSchema,
  personSnapshotSchema,
  personListingSchema,
  savePersonSchema,
  type PersonSnapshot,
  type SavePerson,
} from "./contract";
import {
  rosterListingSchema,
  rosterSnapshotSchema,
  saveRosterSchema,
  saveRosterResultSchema,
  type SaveRoster,
  type RosterSnapshot,
} from "./roster-contract";
import {
  staffListingSchema,
  staffSnapshotSchema,
  saveStaffSchema,
  type SaveStaff,
  type StaffSnapshot,
} from "./staff-contract";
import { ProfileSaveReview } from "./profile-save-review";
import { draftProfile } from "../player-profile/profile-card";
import {
  confirmPlayerProfileSchema,
  playerProfileAckSchema,
  playerProfileWorkspaceSchema,
  type ConfirmPlayerProfile,
} from "../player-profile/contract";
import { JerseyCell, type JerseyState } from "./jersey-cell";
import { PersonFields } from "./person-fields";
import { PersonPicker } from "./person-picker";
import { AdminDialog } from "../competition/admin-dialog";
import { ActionMenu, type MenuAction } from "../ui-system/action-menu";
import { AdminToast } from "../ui-system/admin-toast";
import { InitialProfileBatch } from "../player-profile/initial-batch";
import { ProfilePublicationPanel } from "../player-profile/publication-panel";
import { TransferPanel } from "./transfer-panel";
import { RosterReusePanel } from "./roster-reuse-panel";
import { TextImportWorkspace } from "../text-import/workspace";
import type { RegistrationSnapshot } from "../teams/contract";
import type { AccessRole } from "../access/provider";
import "./workspace.css";
type Target = "athlete" | "head" | "assistant" | "none";
type Summary = RosterSnapshot["person"];
type Editor =
  | {
      kind: "person";
      command: SavePerson;
      target: Target;
      originalAthlete: boolean;
      needsPersonSave: boolean;
      originalProfile: ReturnType<typeof draftProfile> | null;
      roster?: { command: SaveRoster; initialJersey: string | null };
    }
  | { kind: "roster"; command: SaveRoster; person: Summary; wasActive: boolean }
  | { kind: "staff"; command: SaveStaff; person: Summary; wasActive: boolean };
type Props = {
  registration: RegistrationSnapshot;
  role?: AccessRole;
  gender: "masculino" | "feminino";
  enabled: boolean;
  canEdit: boolean;
  globalsReadOnly?: boolean;
  guard: { current: () => boolean };
  onSessionLost: () => void;
  onSaved: () => void;
  /** Actions on the registration itself, listed after the roster ones. */
  registrationActions?: MenuAction[];
  /** A jersey refused after the person had already left this roster. */
  onLateFailure?: (message: string) => void;
};
const summary = (p: PersonSnapshot): Summary => ({
  id: p.id,
  name: p.name,
  nickname: p.nickname,
  publicBirthYear: p.publicBirthYear,
});
/** The server refused the command, so nothing from it was saved. */
const refused = (failure: unknown): failure is ApiFailure =>
  failure instanceof ApiFailure &&
  (failure.status === 400 ||
    (failure.status === 403 && failure.code === "action_forbidden"));
function dialogTitle(target: Target | null, editor: Editor | null) {
  const role = target ?? (editor?.kind === "person" ? editor.target : null);
  if (editor && editor.kind !== "person" && editor.command.expectedVersion > 0)
    return editor.command.entry.active ? "Editar camisa" : "Encerrar vínculo";
  if (role === "athlete" || editor?.kind === "roster")
    return "Adicionar atleta";
  const staffRole = editor?.kind === "staff" ? editor.command.entry.role : role;
  if (staffRole === "head") return "Adicionar técnico";
  if (staffRole === "assistant") return "Adicionar assistente";
  return "Cadastro de pessoa";
}
export function MembersWorkspace({
  registration,
  role = "admin",
  gender,
  enabled,
  canEdit,
  globalsReadOnly = false,
  guard,
  onSessionLost,
  onSaved,
  registrationActions = [],
  onLateFailure,
}: Props) {
  const isAdmin = role === "admin";
  const [importing, setImporting] = useState(false);
  const [reusing, setReusing] = useState(false);
  const reuseGuard = useRef<() => boolean>(() => true);
  const [profiling, setProfiling] = useState<string | null>(null);
  const profileGuard = useRef<() => boolean>(() => true);
  const [batchOpen, setBatchOpen] = useState(false);
  const batchGuard = useRef<() => boolean>(() => true);
  const [transferring, setTransferring] = useState<RosterSnapshot | null>(null);
  const transferGuard = useRef<() => boolean>(() => true);
  const importGuard = useRef<() => boolean>(() => true);
  const [roster, setRoster] = useState<z.infer<typeof rosterListingSchema>>({
    items: [],
    hasMore: false,
  });
  const [staff, setStaff] = useState<z.infer<typeof staffListingSchema>>({
    items: [],
    hasMore: false,
  });
  const [candidates, setCandidates] = useState<
    z.infer<typeof personListingSchema>
  >({ items: [], hasMore: false });
  const [history, setHistory] = useState(false),
    [rosterOffset, setRosterOffset] = useState(0),
    [staffOffset, setStaffOffset] = useState(0);
  const [target, setTarget] = useState<Target | null>(null),
    [query, setQuery] = useState(""),
    [searchOffset, setSearchOffset] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null),
    [baseline, setBaseline] = useState(""),
    [opened, setOpened] = useState(0);
  const [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [loaded, setLoaded] = useState(false),
    [searchLoading, setSearchLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false),
    [conflict, setConflict] = useState(false),
    [duplicate, setDuplicate] = useState(false);
  const [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const [ageWarning, setAgeWarning] = useState<AgeWarning>();
  const [actionFailed, setActionFailed] = useState(false);
  const unsavedJerseys = useRef(new Set<string>());
  const [jerseyErrors, setJerseyErrors] = useState<Record<string, string>>({});
  const heading = useRef<HTMLHeadingElement>(null),
    alert = useRef<HTMLParagraphElement>(null),
    form = useRef<HTMLFormElement>(null),
    search = useRef<HTMLInputElement>(null);
  const jerseyChanged =
    editor?.kind === "person" &&
    editor.roster &&
    editor.roster.initialJersey !== editor.roster.command.entry.jersey;
  const rosterNeedsSave =
    editor?.kind === "person" &&
    editor.roster &&
    (editor.roster.command.expectedVersion === 0 || jerseyChanged);
  const dirty =
    !!editor &&
    (JSON.stringify(editor.command) !== baseline || !!jerseyChanged);
  const [partialSaved, setPartialSaved] = useState(false);
  const [profileReview, setProfileReview] = useState<{
    draft: ReturnType<typeof draftProfile>;
    publicationVersion: number | null;
  } | null>(null);
  const profileChoice = useRef<{
    source: string;
    publication: { version: number; reason: string } | null;
  } | null>(null);
  const [pendingProfile, setPendingProfile] = useState<{
    command: ConfirmPlayerProfile;
    conflict: boolean;
    verify: boolean;
  } | null>(null);
  const deferredProfile = useRef<ConfirmPlayerProfile | null>(null);
  const reviewedProfile = useRef<
    ReturnType<typeof draftProfile>["metadata"] | null
  >(null);
  const acknowledged = useRef(
    new Map<string, { id: string; version: number; ageWarning?: AgeWarning }>(),
  );
  const unconfirmed = useRef(new Set<string>());
  useEffect(() => {
    if (!profiling) heading.current?.focus();
  }, [profiling]);
  function mayLeave() {
    return (
      importGuard.current() &&
      reuseGuard.current() &&
      transferGuard.current() &&
      profileGuard.current() &&
      batchGuard.current() &&
      (!(
        busy ||
        dirty ||
        uncertain ||
        pendingProfile ||
        unsavedJerseys.current.size
      ) ||
        (!busy &&
          window.confirm(
            "Há alterações não salvas ou um envio não confirmado. Deseja sair desta edição?",
          )))
    );
  }
  useEffect(() => {
    guard.current = mayLeave;
    return () => {
      guard.current = () => true;
    };
  });
  useEffect(() => {
    if (!dirty && !uncertain && !pendingProfile) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, uncertain, pendingProfile]);
  useEffect(() => {
    if (!enabled) return;
    if (editor)
      form.current
        ?.querySelector<HTMLInputElement>(
          "input:not([type=checkbox]):not(:disabled)",
        )
        ?.focus();
    else if (target) search.current?.focus();
    else heading.current?.focus();
  }, [editor ? opened : 0, target, enabled, importing]);
  useEffect(() => {
    if (error && enabled) alert.current?.focus();
  }, [error, enabled]);
  function report(failure: unknown) {
    if (isSessionFailure(failure)) onSessionLost();
    else
      setError(
        failure instanceof Error
          ? failure.message
          : "Não foi possível concluir. Tente novamente.",
      );
  }
  useEffect(() => {
    if (!enabled || importing) return;
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    const args = `registrationId=${registration.id}&activeOnly=${history ? 0 : 1}`;
    void Promise.all([
      api(
        `/api/roster?${args}&offset=${rosterOffset}`,
        rosterListingSchema,
        undefined,
        controller.signal,
      ),
      api(
        `/api/staff?${args}&offset=${staffOffset}`,
        staffListingSchema,
        undefined,
        controller.signal,
      ),
    ])
      .then(([a, b]) => {
        if (active) {
          setRoster(a);
          setStaff(b);
          setLoaded(true);
        }
      })
      .catch((failure) => {
        if (active) report(failure);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    enabled,
    registration.id,
    history,
    rosterOffset,
    staffOffset,
    refresh,
    importing,
  ]);
  useEffect(() => {
    if (!enabled || !target) {
      setCandidates({ items: [], hasMore: false });
      setSearchLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = setTimeout(() => {
      void api(
        `/api/people?q=${encodeURIComponent(query.trim())}&kind=all&offset=${searchOffset}`,
        personListingSchema,
        undefined,
        controller.signal,
      )
        .then((value) => {
          if (active) setCandidates(value);
        })
        .catch((failure) => {
          if (active) report(failure);
        })
        .finally(() => {
          if (active) setSearchLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, target, query, searchOffset, refresh]);
  function begin(value: Editor) {
    profileChoice.current = null;
    deferredProfile.current = null;
    acknowledged.current.clear();
    unconfirmed.current.clear();
    setAgeWarning(undefined);
    setActionFailed(false);
    setPartialSaved(false);
    setEditor(value);
    setOpened((v) => v + 1);
    setBaseline(JSON.stringify(value.command));
    setTarget(null);
    setUncertain(false);
    setConflict(false);
    setDuplicate(false);
    setError("");
    setStatus("");
  }
  function cancel() {
    if (!mayLeave()) return;
    setProfileReview(null);
    profileChoice.current = null;
    deferredProfile.current = null;
    setEditor(null);
    setTarget(null);
    setError("");
    setUncertain(false);
    setConflict(false);
    setDuplicate(false);
    setStatus("");
  }
  function chooseTarget(value: Target) {
    if (!mayLeave()) return;
    setEditor(null);
    setTarget(value);
    setQuery("");
    setCandidates({ items: [], hasMore: false });
    setSearchOffset(0);
    setUncertain(false);
    setConflict(false);
    setError("");
    setStatus("");
  }
  function personEditor(
    p: PersonSnapshot | undefined,
    wanted: Target,
    rosterEntry?: RosterSnapshot,
  ) {
    const draft = p
      ? (() => {
          const { version, savedAt, ...value } = p;
          void version;
          void savedAt;
          return personSchema.parse(value);
        })()
      : emptyPerson(crypto.randomUUID());
    if (!p) draft.name = query.trim().replace(/\s+/gu, " ");
    if (wanted === "athlete" && !draft.athlete)
      draft.athlete = {
        sex: gender === "feminino" ? "female" : "male",
        birthDate: null,
        federationRegistration: null,
      };
    if (wanted === "head" || wanted === "assistant") draft.coach = true;
    begin({
      kind: "person",
      target: wanted,
      originalAthlete: !!p?.athlete,
      originalProfile: p?.athlete ? draftProfile(p) : null,
      needsPersonSave:
        !p ||
        p.coach !== draft.coach ||
        (p.athlete === null) !== (draft.athlete === null),
      ...(rosterEntry?.active
        ? {
            roster: {
              initialJersey: rosterEntry.jersey,
              command: {
                commandId: crypto.randomUUID(),
                expectedVersion: rosterEntry.version,
                entry: {
                  id: rosterEntry.id,
                  registrationId: rosterEntry.registrationId,
                  personId: rosterEntry.personId,
                  jersey: rosterEntry.jersey,
                  active: true,
                },
              },
            },
          }
        : wanted === "athlete"
          ? {
              roster: {
                initialJersey: null,
                command: {
                  commandId: crypto.randomUUID(),
                  expectedVersion: 0,
                  entry: {
                    id: crypto.randomUUID(),
                    registrationId: registration.id,
                    personId: draft.id,
                    jersey: null,
                    active: true,
                  },
                },
              },
            }
          : {}),
      command: {
        commandId: crypto.randomUUID(),
        expectedVersion: p?.version ?? 0,
        disputeId: wanted === "none" ? null : registration.disputeId,
        confirmHomonym: false,
        person: draft,
      },
    });
  }
  function membership(p: PersonSnapshot, wanted: Target) {
    if (wanted === "athlete")
      begin({
        kind: "roster",
        person: summary(p),
        wasActive: true,
        command: {
          commandId: crypto.randomUUID(),
          expectedVersion: 0,
          entry: {
            id: crypto.randomUUID(),
            registrationId: registration.id,
            personId: p.id,
            jersey: null,
            active: true,
          },
        },
      });
    else if (wanted === "head" || wanted === "assistant")
      begin({
        kind: "staff",
        person: summary(p),
        wasActive: true,
        command: {
          commandId: crypto.randomUUID(),
          expectedVersion: 0,
          entry: {
            id: crypto.randomUUID(),
            registrationId: registration.id,
            personId: p.id,
            role: wanted,
            active: true,
          },
        },
      });
  }
  async function usePerson(
    id: string,
    wanted: Target,
    rosterEntry?: RosterSnapshot,
  ) {
    if (
      wanted === "athlete" &&
      roster.items.some((r) => r.active && r.personId === id)
    ) {
      setError(
        "Este atleta já está neste elenco. Para mudar a camisa, use Editar pessoa na lista.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const p = await api(`/api/people/${id}`, personSnapshotSchema);
      if (
        wanted === "none" ||
        (wanted === "athlete" && !p.athlete) ||
        (wanted !== "athlete" && !p.coach)
      ) {
        if (globalsReadOnly || !isAdmin) {
          setError(
            !isAdmin
              ? "Selecione um atleta já cadastrado ou crie um novo atleta."
              : "Selecione uma pessoa com o papel já cadastrado.",
          );
          return;
        }
        personEditor(p, wanted, rosterEntry);
      } else membership(p, wanted);
    } catch (failure) {
      report(failure);
    } finally {
      setBusy(false);
    }
  }
  function jerseyState(id: string, state: JerseyState) {
    if (state.dirty) unsavedJerseys.current.add(id);
    else unsavedJerseys.current.delete(id);
    setJerseyErrors((old) =>
      (old[id] ?? "") === state.error ? old : { ...old, [id]: state.error },
    );
  }
  /** Updates the row in place: the list keeps its order and scroll. */
  function jerseySaved(saved: RosterSnapshot, warning?: AgeWarning) {
    setRoster((old) => ({
      ...old,
      items: old.items.map((r) =>
        r.id === saved.id
          ? { ...r, jersey: saved.jersey, version: saved.version }
          : r,
      ),
    }));
    setError("");
    setActionFailed(false);
    setAgeWarning(warning);
    setStatus(`Camisa de ${saved.person.name} salva.`);
    onSaved();
  }
  function editRoster(r: RosterSnapshot, end = false) {
    if (!mayLeave()) return;
    begin({
      kind: "roster",
      person: r.person,
      wasActive: r.active,
      command: {
        commandId: crypto.randomUUID(),
        expectedVersion: r.version,
        entry: {
          id: r.id,
          registrationId: r.registrationId,
          personId: r.personId,
          jersey: r.jersey,
          active: end ? false : r.active,
        },
      },
    });
  }
  function editStaff(r: StaffSnapshot) {
    if (!mayLeave()) return;
    begin({
      kind: "staff",
      person: r.person,
      wasActive: r.active,
      command: {
        commandId: crypto.randomUUID(),
        expectedVersion: r.version,
        entry: {
          id: r.id,
          registrationId: r.registrationId,
          personId: r.personId,
          role: r.role,
          active: false,
        },
      },
    });
  }
  async function persist(
    path: string,
    command: SavePerson | SaveRoster | SaveStaff,
  ) {
    const known = acknowledged.current.get(command.commandId);
    if (known) return known;
    unconfirmed.current.add(command.commandId);
    try {
      const result = await api(
        path,
        saveRosterResultSchema,
        command,
        undefined,
        {
          ageWarnings: path === "/api/roster",
        },
      );
      const expectedId =
        "person" in command ? command.person.id : command.entry.id;
      if (
        result.id !== expectedId ||
        result.version !== command.expectedVersion + 1
      )
        throw new Error("A resposta não corresponde ao cadastro enviado.");
      acknowledged.current.set(command.commandId, result);
      unconfirmed.current.delete(command.commandId);
      return result;
    } catch (failure) {
      // A rejection is definitive; transport failures can hide a commit.
      if (refused(failure)) unconfirmed.current.delete(command.commandId);
      throw failure;
    }
  }
  async function publishProfile(command: ConfirmPlayerProfile, verify = false) {
    setPendingProfile({ command, conflict: false, verify });
    try {
      const path = `/api/people/${command.personId}/profile`;
      if (verify) {
        const { proposal, state } = await api(
          path,
          playerProfileWorkspaceSchema,
        );
        if (
          proposal.personId !== command.personId ||
          proposal.personVersion !== command.expectedPersonVersion ||
          state.version !== command.expectedPublicationVersion ||
          JSON.stringify(draftProfile(proposal.person).metadata) !==
            JSON.stringify(reviewedProfile.current)
        )
          throw new ApiFailure(
            409,
            "Os dados salvos diferem da prévia. Confira antes de publicar.",
          );
      }
      verify = false;
      const ack = await api(path, playerProfileAckSchema, command);
      if (
        ack.commandId !== command.commandId ||
        ack.personId !== command.personId ||
        ack.personVersion !== command.expectedPersonVersion ||
        ack.version !== command.expectedPublicationVersion + 1
      )
        throw new ApiFailure(
          503,
          "Não foi possível conferir a confirmação do envio.",
        );
      setPendingProfile(null);
      setStatus(
        command.expectedPublicationVersion > 0
          ? "Cadastro salvo e ficha atualizada no site."
          : "Perfil publicado.",
      );
    } catch (failure) {
      setPendingProfile({
        command,
        verify,
        conflict:
          failure instanceof ApiFailure &&
          [400, 404, 409, 413].includes(failure.status),
      });
      setStatus("Cadastro salvo. Publicação pendente");
      report(failure);
    }
  }
  /** A published card follows the saved record, without asking again. */
  function publishOnSave(
    source: string,
    metadata: ReturnType<typeof draftProfile>["metadata"],
    version: number,
  ) {
    reviewedProfile.current = metadata;
    profileChoice.current = { source, publication: { version, reason: "" } };
  }
  /** Returns true when saving must wait for the person's answer. */
  async function openProfileReview(
    person: SavePerson["person"],
    version: number,
    source: string,
  ) {
    const draft = draftProfile(person);
    if (!version || (editor?.kind === "person" && !editor.originalAthlete)) {
      setProfileReview({ draft, publicationVersion: 0 });
      return true;
    }
    setBusy(true);
    setError("");
    try {
      const { state, proposal } = await api(
        `/api/people/${person.id}/profile`,
        playerProfileWorkspaceSchema,
      );
      if (state.personId !== person.id || state.personVersion !== version)
        throw new ApiFailure(
          409,
          "O cadastro mudou. Recarregue antes de publicar.",
        );
      if (
        draft.metadata.publicBirthYear === null &&
        editor?.kind === "person" &&
        editor.command.person.publicBirthYear === null &&
        editor.originalProfile?.metadata.publicBirthYear === null &&
        editor.originalProfile?.date === null
      )
        draft.metadata.publicBirthYear = proposal.person.publicBirthYear;
      if (state.version > 0) {
        publishOnSave(source, draft.metadata, state.version);
        return false;
      }
      setProfileReview({ draft, publicationVersion: state.version });
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.status === 409)
        setConflict(true);
      else if (!isSessionFailure(failure))
        setProfileReview({ draft, publicationVersion: null });
      report(failure);
    } finally {
      setBusy(false);
    }
    return true;
  }
  /** Settles a card left behind by an earlier save or by an import. */
  async function openPendingReview(
    person: SavePerson["person"],
    source: string,
    ask: boolean,
  ) {
    setBusy(true);
    setError("");
    try {
      const { state, proposal } = await api(
        `/api/people/${person.id}/profile`,
        playerProfileWorkspaceSchema,
      );
      const current = draftProfile(proposal.person);
      if (
        state.personVersion !==
          (editor?.kind === "person" && editor.command.expectedVersion) ||
        (state.published &&
          JSON.stringify(draftProfile(state.published.person).metadata) ===
            JSON.stringify(current.metadata))
      )
        return false;
      if (state.version > 0) {
        publishOnSave(source, current.metadata, state.version);
        return false;
      }
      if (!ask) return false;
      setProfileReview({
        draft: { ...current, date: draftProfile(person).date },
        publicationVersion: state.version,
      });
      return true;
    } catch (failure) {
      // The card itself was not edited: its state must not block saving.
      if (!isSessionFailure(failure)) return false;
      report(failure);
      return true;
    } finally {
      setBusy(false);
    }
  }
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (!editor || busy || conflict) return;
    const valid =
      editor.kind === "person"
        ? savePersonSchema.safeParse(editor.command)
        : editor.kind === "roster"
          ? saveRosterSchema.safeParse(editor.command)
          : saveStaffSchema.safeParse(editor.command);
    if (
      !valid.success ||
      (editor.kind === "person" &&
        editor.roster &&
        !saveRosterSchema.safeParse(editor.roster.command).success)
    ) {
      setError(
        editor.kind === "person"
          ? editor.command.person.athlete || editor.command.person.coach
            ? "Revise os dados da pessoa e a camisa (0, 00 ou 1–99)."
            : "Marque ao menos um papel: Atleta ou Técnico."
          : "Informe camisa válida: 0, 00 ou 1–99.",
      );
      return;
    }
    if (editor.kind === "person" && editor.command.person.athlete) {
      const person = personSchema.parse(editor.command.person);
      const source = JSON.stringify(draftProfile(person));
      if (
        source !== JSON.stringify(editor.originalProfile) &&
        profileChoice.current?.source !== source &&
        !uncertain &&
        !partialSaved &&
        (await openProfileReview(
          person,
          editor.command.expectedVersion,
          source,
        ))
      )
        return;
      if (
        editor.target === "none" &&
        editor.originalAthlete &&
        profileChoice.current?.source !== source &&
        !uncertain &&
        !partialSaved &&
        (await openPendingReview(
          person,
          source,
          !dirty && !editor.needsPersonSave,
        ))
      )
        return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    setAgeWarning(undefined);
    setActionFailed(false);
    let savedWarning: AgeWarning | undefined;
    try {
      if (editor.kind === "person") {
        const result =
          editor.needsPersonSave || JSON.stringify(editor.command) !== baseline
            ? await persist("/api/people", editor.command)
            : {
                id: editor.command.person.id,
                version: editor.command.expectedVersion,
              };
        const p = await api(`/api/people/${result.id}`, personSnapshotSchema);
        if (p.id !== editor.command.person.id)
          throw new Error("Não foi possível confirmar o cadastro solicitado.");
        if (editor.roster && rosterNeedsSave) {
          const receipt = await persist("/api/roster", editor.roster.command);
          savedWarning = receipt.ageWarning;
          const row = await api(
            `/api/roster/${receipt.id}`,
            rosterSnapshotSchema,
          );
          if (
            row.id !== editor.roster.command.entry.id ||
            row.personId !== p.id ||
            row.registrationId !== registration.id
          )
            throw new Error(
              "Não foi possível confirmar a camisa desta inscrição.",
            );
        }
        const publication =
          profileChoice.current?.source ===
          JSON.stringify(
            draftProfile(personSchema.parse(editor.command.person)),
          )
            ? profileChoice.current.publication
            : null;
        const profileCommand =
          publication &&
          confirmPlayerProfileSchema.parse({
            commandId: crypto.randomUUID(),
            personId: p.id,
            expectedPersonVersion: result.version,
            expectedPublicationVersion: publication.version,
            reason: publication.reason,
            acknowledgeImpact: true,
          });
        if (editor.target === "none" || editor.roster) {
          setEditor(null);
          setStatus(
            editor.target === "athlete" ? "Vínculo salvo." : "Pessoa salva.",
          );
          setPartialSaved(false);
          setUncertain(false);
          setConflict(false);
          if (profileCommand) await publishProfile(profileCommand, true);
        } else {
          membership(p, editor.target);
          deferredProfile.current = profileCommand || null;
        }
      } else {
        const path = editor.kind === "roster" ? "/api/roster" : "/api/staff";
        const result = await persist(path, editor.command);
        savedWarning = result.ageWarning;
        const value =
          editor.kind === "roster"
            ? await api(`${path}/${result.id}`, rosterSnapshotSchema)
            : await api(`${path}/${result.id}`, staffSnapshotSchema);
        if (
          value.registrationId !== registration.id ||
          value.personId !== editor.command.entry.personId
        )
          throw new Error(
            "A resposta não corresponde à inscrição selecionada.",
          );
        setEditor(null);
        setUncertain(false);
        setConflict(false);
        setStatus("Vínculo salvo.");
        const command = deferredProfile.current;
        deferredProfile.current = null;
        if (command) await publishProfile(command, true);
      }
      setAgeWarning(savedWarning);
      setRefresh((v) => v + 1);
      onSaved();
    } catch (failure) {
      setActionFailed(true);
      if (
        failure instanceof ApiFailure &&
        failure.code === "identity_confirmation_required"
      ) {
        setDuplicate(true);
        setUncertain(false);
        setConflict(false);
      } else if (failure instanceof ApiFailure && failure.status === 409) {
        setConflict(true);
        setUncertain(false);
      } else setUncertain(!refused(failure));
      report(failure);
      if (
        editor.kind === "person" &&
        rosterNeedsSave &&
        acknowledged.current.has(editor.command.commandId)
      ) {
        setError(
          `Os dados globais da pessoa já foram salvos. Falta concluir a confirmação da camisa nesta inscrição. ${failure instanceof Error ? failure.message : "Tente novamente."}`,
        );
        if (refused(failure)) continueWithRoster(editor);
        else {
          setPartialSaved(true);
          if (!(failure instanceof ApiFailure && failure.status === 409))
            setUncertain(true);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  /** The person is saved and the membership was refused: only the jersey is left. */
  function continueWithRoster(saved: Extract<Editor, { kind: "person" }>) {
    const { version } = acknowledged.current.get(saved.command.commandId)!;
    const person = personSchema.parse(saved.command.person);
    const command = {
      ...saved.command,
      commandId: crypto.randomUUID(),
      expectedVersion: version,
      confirmHomonym: false,
      person,
    };
    setDuplicate(false);
    setBaseline(JSON.stringify(command));
    setEditor({
      ...saved,
      command,
      needsPersonSave: false,
      originalAthlete: !!person.athlete,
      originalProfile: person.athlete ? draftProfile(person) : null,
      ...(saved.roster && {
        roster: {
          ...saved.roster,
          command: { ...saved.roster.command, commandId: crypto.randomUUID() },
        },
      }),
    });
  }
  async function reload() {
    if (!editor || busy || !mayLeave()) return;
    setBusy(true);
    setError("");
    try {
      if (editor.kind === "person") {
        let rosterEntry: RosterSnapshot | undefined;
        const command = editor.roster?.command;
        if (
          command &&
          (command.expectedVersion > 0 ||
            acknowledged.current.has(command.commandId) ||
            unconfirmed.current.has(command.commandId))
        ) {
          const path = `/api/roster/${command.entry.id}`;
          try {
            rosterEntry = await api(path, rosterSnapshotSchema);
          } catch (failure) {
            if (!(
              command.expectedVersion === 0 &&
              unconfirmed.current.has(command.commandId) &&
              failure instanceof ApiFailure &&
              failure.status === 404 &&
              failure.code === "context_not_found"
            ))
              throw failure;
            // A read can precede a delayed commit. Replay the original intent first.
            await persist("/api/roster", command);
            rosterEntry = await api(path, rosterSnapshotSchema);
          }
        }
        if (
          rosterEntry &&
          (rosterEntry.id !== command?.entry.id ||
            rosterEntry.personId !== editor.command.person.id ||
            rosterEntry.registrationId !== registration.id)
        )
          throw new Error("O vínculo não corresponde a esta inscrição.");
        const saved = await api(
          `/api/people/${editor.command.person.id}`,
          personSnapshotSchema,
        );
        const choice = profileChoice.current;
        personEditor(saved, editor.target, rosterEntry);
        if (
          choice?.publication &&
          saved.version === editor.command.expectedVersion + 1 &&
          choice.source === JSON.stringify(draftProfile(saved))
        )
          profileChoice.current = choice;
      } else if (editor.kind === "roster") {
        const r = await api(
          `/api/roster/${editor.command.entry.id}`,
          rosterSnapshotSchema,
        );
        begin({
          kind: "roster",
          person: r.person,
          wasActive: r.active,
          command: {
            commandId: crypto.randomUUID(),
            expectedVersion: r.version,
            entry: {
              id: r.id,
              registrationId: r.registrationId,
              personId: r.personId,
              jersey: r.jersey,
              active: r.active,
            },
          },
        });
      } else {
        const r = await api(
          `/api/staff/${editor.command.entry.id}`,
          staffSnapshotSchema,
        );
        begin({
          kind: "staff",
          person: r.person,
          wasActive: r.active,
          command: {
            commandId: crypto.randomUUID(),
            expectedVersion: r.version,
            entry: {
              id: r.id,
              registrationId: r.registrationId,
              personId: r.personId,
              role: r.role,
              active: r.active,
            },
          },
        });
      }
    } catch (failure) {
      report(failure);
    } finally {
      setBusy(false);
    }
  }
  function startImport() {
    if (!mayLeave()) return;
    setEditor(null);
    setTarget(null);
    setError("");
    setUncertain(false);
    setConflict(false);
    setImporting(true);
  }
  function startReuse() {
    if (!mayLeave()) return;
    setEditor(null);
    setTarget(null);
    setError("");
    setReusing(true);
  }
  const disabled = busy || !canEdit || !!pendingProfile;
  const feedback = (
    <>
      {error && (
        <p ref={alert} tabIndex={-1} role="alert" className="access-error">
          {error}
        </p>
      )}
      {error && target && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            setError("");
            setRefresh((value) => value + 1);
            search.current?.focus();
          }}
        >
          Tentar novamente
        </button>
      )}
      <p
        role="status"
        className={
          // In the list the toast shows the outcome; a line here would move it.
          !target && !editor && !uncertain && !conflict ? "sr-only" : undefined
        }
      >
        {busy
          ? "Aguarde…"
          : uncertain
            ? "Envio não confirmado"
            : conflict
              ? "Conflito de versão"
              : dirty
                ? "Não salvo"
                : status}
      </p>
    </>
  );
  if (profiling)
    return (
      <ProfilePublicationPanel
        key={profiling}
        personId={profiling}
        enabled={enabled && canEdit}
        guard={profileGuard}
        onSessionLost={onSessionLost}
        onSaved={onSaved}
        onClose={() => {
          setProfiling(null);
          setRefresh((v) => v + 1);
        }}
      />
    );
  if (transferring)
    return (
      <TransferPanel
        key={transferring.id}
        source={transferring}
        enabled={enabled && canEdit}
        guard={transferGuard}
        onSessionLost={onSessionLost}
        onSaved={() => {
          setRefresh((v) => v + 1);
          onSaved();
        }}
        onClose={() => {
          setTransferring(null);
          setRefresh((v) => v + 1);
        }}
      />
    );
  if (importing)
    return (
      <TextImportWorkspace
        disputeId={registration.disputeId}
        gender={gender}
        registration={registration}
        enabled={enabled}
        canEdit={canEdit}
        guard={importGuard}
        onSessionLost={onSessionLost}
        onSaved={() => {
          setRefresh((v) => v + 1);
          onSaved();
        }}
        onClose={() => setImporting(false)}
      />
    );
  if (reusing)
    return (
      <RosterReusePanel
        key={registration.id}
        registration={registration}
        enabled={enabled && canEdit}
        guard={reuseGuard}
        onSessionLost={onSessionLost}
        onSaved={() => {
          setRefresh((v) => v + 1);
          onSaved();
        }}
        onClose={() => setReusing(false)}
      />
    );
  return (
    <section className="members-workspace">
      <AdminToast
        tone={
          actionFailed && error
            ? "error"
            : ageWarning || status === "Cadastro salvo. Publicação pendente"
              ? "warning"
              : "success"
        }
        announce={!(actionFailed && error)}
        message={
          !enabled || busy
            ? ""
            : actionFailed && error
              ? error
              : !uncertain && !conflict && !dirty
                ? ageWarning && status
                  ? (status.startsWith("Camisa")
                      ? status + " "
                      : "Vínculo salvo. ") + ageWarningText(ageWarning)
                  : status
                : ""
        }
      />
      <div className="competition-title member-heading">
        <h4 ref={heading} tabIndex={-1}>
          <span className="sr-only">Elenco de </span>
          {registration.name}
        </h4>
        <button disabled={disabled} onClick={() => chooseTarget("athlete")}>
          Adicionar atleta
        </button>
        {isAdmin && (
          <ActionMenu
            label={`Mais ações da equipe ${registration.name}`}
            actions={[
              {
                label: "Importar elenco",
                disabled,
                onSelect: startImport,
              },
              {
                label: "Reaproveitar atletas",
                disabled,
                onSelect: startReuse,
              },
              {
                label: "Publicar fichas de jogadores",
                disabled: disabled || globalsReadOnly,
                onSelect: () => {
                  if (mayLeave()) setBatchOpen(true);
                },
              },
              ...registrationActions,
            ]}
          />
        )}
      </div>
      {!target && !editor && feedback}
      {isAdmin && batchOpen && (
        <InitialProfileBatch
          enabled={enabled && canEdit}
          guard={batchGuard}
          onClose={() => setBatchOpen(false)}
          onSessionLost={onSessionLost}
        />
      )}
      {pendingProfile && !editor && (
        <button
          type="button"
          disabled={busy || !canEdit}
          onClick={() => {
            if (pendingProfile.conflict) {
              setProfiling(pendingProfile.command.personId);
              setPendingProfile(null);
              setError("");
              return;
            }
            setBusy(true);
            setError("");
            void publishProfile(
              pendingProfile.command,
              pendingProfile.verify,
            ).finally(() => setBusy(false));
          }}
        >
          {pendingProfile.conflict
            ? "Conferir dados novamente"
            : "Retomar publicação"}
        </button>
      )}
      {(target || editor) && (
        <AdminDialog
          title={`${dialogTitle(target, editor)} · ${registration.name}`}
          open={enabled}
          busy={busy}
          onClose={cancel}
          className={`member-dialog${target ? " member-dialog-search" : ""}`}
        >
          {feedback}
          {target && (
            <section aria-label="Localizar pessoa">
              <div className="competition-actions">
                <button
                  disabled={disabled || globalsReadOnly}
                  onClick={() => personEditor(undefined, target)}
                >
                  {target === "athlete"
                    ? "Cadastrar novo atleta"
                    : "Criar nova pessoa"}
                </button>
                <button className="secondary" disabled={busy} onClick={cancel}>
                  Cancelar busca
                </button>
              </div>
              <PersonPicker
                query={query}
                onQuery={(value) => {
                  setQuery(value);
                  setSearchOffset(0);
                }}
                items={candidates.items}
                loading={searchLoading}
                disabled={disabled}
                offset={searchOffset}
                hasMore={candidates.hasMore}
                onPage={setSearchOffset}
                onUse={(id) => void usePerson(id, target)}
                onCreate={
                  globalsReadOnly
                    ? undefined
                    : () => personEditor(undefined, target)
                }
                inputRef={search}
              />
            </section>
          )}
          {editor && (
            <form
              ref={form}
              className="teams-inline member-editor"
              onSubmit={(e) => void save(e)}
            >
              <h4
                className={
                  editor.kind === "person" && editor.command.expectedVersion > 0
                    ? "admin-visually-hidden"
                    : undefined
                }
              >
                {editor.kind === "person"
                  ? editor.command.expectedVersion
                    ? "Editar cadastro global da pessoa"
                    : "Nova pessoa"
                  : editor.command.entry.active
                    ? "Vínculo na inscrição"
                    : "Encerrar vínculo"}
              </h4>
              {editor.kind === "person" &&
                editor.command.expectedVersion > 0 && (
                  <p className="person-editor-note">
                    Este cadastro identifica a mesma pessoa em todas as equipes
                    e funções. Alterações não criam outra identidade.
                  </p>
                )}
              <fieldset
                className="competition-form"
                disabled={disabled || uncertain || partialSaved}
              >
                {editor.kind === "person" ? (
                  <>
                    <PersonFields
                      key={editor.command.person.id}
                      person={editor.command.person}
                      originalAthlete={editor.originalAthlete}
                      athleteOnly={!isAdmin}
                      requiredRole={
                        editor.target === "athlete"
                          ? "athlete"
                          : editor.target === "none"
                            ? null
                            : "coach"
                      }
                      contextual={editor.command.disputeId !== null}
                      gender={gender}
                      contextFields={
                        editor.roster && (
                          <div className="person-context-field">
                            <label htmlFor={`person-jersey-${registration.id}`}>
                              Camisa
                            </label>
                            <input
                              id={`person-jersey-${registration.id}`}
                              aria-describedby={`person-jersey-context-${registration.id}`}
                              name="jersey"
                              autoComplete="off"
                              inputMode="numeric"
                              pattern="00|0|[1-9][0-9]?"
                              maxLength={2}
                              value={editor.roster.command.entry.jersey ?? ""}
                              onChange={(e) =>
                                setEditor((v) =>
                                  v?.kind === "person" && v.roster
                                    ? {
                                        ...v,
                                        roster: {
                                          ...v.roster,
                                          command: {
                                            ...v.roster.command,
                                            entry: {
                                              ...v.roster.command.entry,
                                              jersey: e.target.value || null,
                                            },
                                          },
                                        },
                                      }
                                    : v,
                                )
                              }
                            />
                            <small
                              id={`person-jersey-context-${registration.id}`}
                            >
                              Inscrição: {registration.name}
                            </small>
                          </div>
                        )
                      }
                      change={(person) => {
                        // The homonym confirmation belongs to the name it was given for.
                        const renamed =
                          duplicate &&
                          person.name !== editor.command.person.name;
                        if (renamed) setDuplicate(false);
                        setEditor((v) =>
                          v?.kind === "person"
                            ? {
                                ...v,
                                command: {
                                  ...v.command,
                                  person,
                                  ...(renamed && {
                                    commandId: crypto.randomUUID(),
                                    confirmHomonym: false,
                                  }),
                                },
                              }
                            : v,
                        );
                      }}
                    />
                    {duplicate && (
                      <label className="member-checkbox">
                        <input
                          type="checkbox"
                          checked={editor.command.confirmHomonym}
                          onChange={(e) =>
                            setEditor((v) =>
                              v?.kind === "person"
                                ? {
                                    ...v,
                                    command: {
                                      ...v.command,
                                      commandId: crypto.randomUUID(),
                                      confirmHomonym: e.target.checked,
                                    },
                                  }
                                : v,
                            )
                          }
                        />
                        Confirmo que é outra pessoa com o mesmo nome
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Pessoa: <strong>{editor.person.name}</strong> · Inscrição:{" "}
                      {registration.name}
                    </p>
                    {editor.kind === "roster" &&
                      editor.command.entry.active && (
                        <label>
                          Camisa
                          <input
                            inputMode="numeric"
                            pattern="00|0|[1-9][0-9]?"
                            maxLength={2}
                            value={editor.command.entry.jersey ?? ""}
                            onChange={(e) =>
                              setEditor((v) =>
                                v?.kind === "roster"
                                  ? {
                                      ...v,
                                      command: {
                                        ...v.command,
                                        entry: {
                                          ...v.command.entry,
                                          jersey: e.target.value || null,
                                        },
                                      },
                                    }
                                  : v,
                              )
                            }
                          />
                        </label>
                      )}
                    {editor.kind === "staff" && (
                      <p>
                        Função:{" "}
                        {editor.command.entry.role === "head"
                          ? "Técnico"
                          : "Ass. Técnico"}
                      </p>
                    )}
                    {!editor.command.entry.active && (
                      <p>
                        Encerrar conserva o vínculo anterior no histórico. Esta
                        operação não transfere automaticamente para outra
                        inscrição.
                      </p>
                    )}
                    {!editor.wasActive && (
                      <p>
                        Este vínculo já foi encerrado e não pode ser reaberto
                        nesta edição.
                        {editor.kind === "roster" &&
                          " Para voltar à equipe, use Retornar ou transferir na lista."}
                      </p>
                    )}
                  </>
                )}
              </fieldset>
              <div className="competition-actions">
                <button
                  type="submit"
                  disabled={
                    disabled ||
                    uncertain ||
                    partialSaved ||
                    conflict ||
                    (editor.kind !== "person" && !editor.wasActive) ||
                    (duplicate &&
                      editor.kind === "person" &&
                      !editor.command.confirmHomonym)
                  }
                >
                  {editor.kind === "person"
                    ? "Salvar pessoa"
                    : "Salvar vínculo"}
                </button>
                {uncertain && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void save()}
                  >
                    Repetir o mesmo envio
                  </button>
                )}
                {(conflict || partialSaved) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void reload()}
                  >
                    Recarregar cadastro
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={cancel}
                >
                  Cancelar edição
                </button>
              </div>
            </form>
          )}
        </AdminDialog>
      )}
      {profileReview && editor?.kind === "person" && enabled && (
        <ProfileSaveReview
          draft={profileReview.draft}
          publicationVersion={profileReview.publicationVersion}
          busy={busy}
          onClose={() => setProfileReview(null)}
          onSave={(publish) => {
            if (publish && profileReview.publicationVersion === null) return;
            reviewedProfile.current = profileReview.draft.metadata;
            profileChoice.current = {
              source: JSON.stringify(
                draftProfile(personSchema.parse(editor.command.person)),
              ),
              publication: publish
                ? { version: profileReview.publicationVersion!, reason: "" }
                : null,
            };
            setProfileReview(null);
            void save();
          }}
        />
      )}
      {loading && !loaded ? (
        <p role="status">Carregando elenco e comissão…</p>
      ) : (
        <div className="member-columns" aria-busy={loading}>
          <div className="member-roster">
            {roster.items.length ? (
              <div
                className="member-table-scroll"
                tabIndex={0}
                role="region"
                aria-label={`Tabela de atletas de ${registration.name}`}
              >
                <table>
                  <caption>Atletas de {registration.name}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Camisa</th>
                      <th scope="col">Atleta</th>
                      {isAdmin && (
                        <th scope="col">
                          <span className="sr-only">Ações</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {roster.items.map((r) => (
                      <tr key={r.id} data-testid="roster-row">
                        <td>
                          {isAdmin && r.active ? (
                            <JerseyCell
                              entry={r}
                              disabled={disabled}
                              errorId={`jersey-error-${r.id}`}
                              invalid={!!jerseyErrors[r.id]}
                              onState={jerseyState}
                              onSaved={jerseySaved}
                              onStale={() => setRefresh((v) => v + 1)}
                              onLost={(message) => onLateFailure?.(message)}
                              onSessionLost={onSessionLost}
                            />
                          ) : (
                            (r.jersey ?? "Sem camisa")
                          )}
                        </td>
                        <td>
                          {isAdmin ? (
                            <button
                              type="button"
                              className="member-name"
                              disabled={disabled}
                              aria-label={
                                (globalsReadOnly
                                  ? "Editar camisa de "
                                  : "Editar pessoa ") + r.person.name
                              }
                              title="Editar"
                              onClick={() => {
                                if (globalsReadOnly) editRoster(r);
                                else if (mayLeave())
                                  void usePerson(r.personId, "none", r);
                              }}
                            >
                              {r.person.name}
                            </button>
                          ) : (
                            r.person.name
                          )}
                          {!r.active && <small> · Encerrado</small>}
                          {r.person.nickname && (
                            <small> · {r.person.nickname}</small>
                          )}
                          {jerseyErrors[r.id] && (
                            <span
                              id={`jersey-error-${r.id}`}
                              role="alert"
                              className="member-jersey-error"
                            >
                              {jerseyErrors[r.id]}
                            </span>
                          )}
                        </td>
                        {isAdmin && (
                          <td>
                            <ActionMenu
                              label={`Mais ações de ${r.person.name}`}
                              disabled={disabled}
                              actions={[
                                {
                                  label: "Perfil público",
                                  ariaLabel: `Perfil público de ${r.person.name}`,
                                  disabled: globalsReadOnly,
                                  onSelect: () => {
                                    if (mayLeave()) {
                                      setEditor(null);
                                      setTarget(null);
                                      setProfiling(r.personId);
                                    }
                                  },
                                },
                                {
                                  label: r.active
                                    ? "Transferir ou retornar"
                                    : "Retornar ou transferir",
                                  ariaLabel: `${r.active ? "Transferir ou retornar" : "Retornar ou transferir"} ${r.person.name}`,
                                  onSelect: () => {
                                    if (mayLeave()) {
                                      setEditor(null);
                                      setTarget(null);
                                      setTransferring(r);
                                    }
                                  },
                                },
                                ...(r.active
                                  ? [
                                      {
                                        label: "Encerrar vínculo",
                                        ariaLabel: `Encerrar vínculo de ${r.person.name}`,
                                        danger: true,
                                        separated: true,
                                        onSelect: () => editRoster(r, true),
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <>
                <p>Nenhum atleta neste elenco.</p>
                {isAdmin && (
                  <div className="competition-actions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={disabled}
                      onClick={startImport}
                    >
                      Importar elenco
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={disabled}
                      onClick={startReuse}
                    >
                      Reaproveitar atletas
                    </button>
                  </div>
                )}
              </>
            )}
            <Pages
              offset={rosterOffset}
              hasMore={roster.hasMore}
              change={setRosterOffset}
            />
            <label className="member-checkbox">
              <input
                type="checkbox"
                checked={history}
                onChange={(e) => {
                  setHistory(e.target.checked);
                  setRosterOffset(0);
                  setStaffOffset(0);
                }}
              />
              Mostrar vínculos encerrados
            </label>
          </div>
          <div className="member-staff">
            <h5>Comissão técnica</h5>
            {staff.items.length ? (
              <ul>
                {staff.items.map((s) => (
                  <li key={s.id}>
                    <span className="member-staff-role">
                      {s.role === "head" ? "Técnico" : "Ass. Técnico"}
                    </span>
                    <span className="member-staff-name">
                      {isAdmin ? (
                        <button
                          type="button"
                          className="member-name"
                          disabled={disabled}
                          aria-label={`Editar pessoa ${s.person.name}`}
                          title="Editar"
                          onClick={() => {
                            if (mayLeave()) void usePerson(s.personId, "none");
                          }}
                        >
                          {s.person.name}
                        </button>
                      ) : (
                        <span>{s.person.name}</span>
                      )}
                      {!s.active && <small> · Encerrado</small>}
                    </span>
                    {isAdmin && s.active && (
                      <button
                        type="button"
                        className="member-quiet"
                        disabled={disabled}
                        aria-label={`Encerrar ${s.role === "head" ? "técnico" : "assistente"} ${s.person.name}`}
                        onClick={() => editStaff(s)}
                      >
                        Encerrar
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nenhum técnico vinculado a esta inscrição.</p>
            )}
            {isAdmin && (
              <div className="member-staff-add">
                <button
                  type="button"
                  className="member-quiet"
                  disabled={disabled}
                  onClick={() => chooseTarget("head")}
                >
                  Adicionar técnico
                </button>
                <button
                  type="button"
                  className="member-quiet"
                  disabled={disabled}
                  onClick={() => chooseTarget("assistant")}
                >
                  Adicionar assistente
                </button>
              </div>
            )}
            <Pages
              offset={staffOffset}
              hasMore={staff.hasMore}
              change={setStaffOffset}
            />
          </div>
        </div>
      )}
      {error && !target && !editor && !conflict && !uncertain && (
        <button
          className="secondary"
          onClick={() => {
            setError("");
            setRefresh((v) => v + 1);
          }}
        >
          Tentar novamente
        </button>
      )}
    </section>
  );
}
function Pages({
  offset,
  hasMore,
  change,
}: {
  offset: number;
  hasMore: boolean;
  change: (n: number) => void;
}) {
  if (!offset && !hasMore) return null;
  return (
    <div className="competition-actions">
      {offset > 0 && (
        <button
          className="secondary"
          onClick={() => change(Math.max(0, offset - 20))}
        >
          Página anterior
        </button>
      )}
      {hasMore && (
        <button className="secondary" onClick={() => change(offset + 20)}>
          Próxima página
        </button>
      )}
    </div>
  );
}

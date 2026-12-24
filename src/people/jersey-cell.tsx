import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import type { AgeWarning } from "./age-warning";
import {
  saveRosterResultSchema,
  saveRosterSchema,
  type RosterSnapshot,
  type SaveRoster,
} from "./roster-contract";

export type JerseyState = { dirty: boolean; error: string };

/** The shirt number, changed in the list itself: click, type, Enter. */
export function JerseyCell({
  entry,
  disabled,
  errorId,
  invalid,
  onState,
  onSaved,
  onStale,
  onLost,
  onSessionLost,
}: {
  entry: RosterSnapshot;
  disabled: boolean;
  errorId: string;
  invalid: boolean;
  onState: (id: string, state: JerseyState) => void;
  onSaved: (entry: RosterSnapshot, warning?: AgeWarning) => void;
  /** Someone else changed the entry: the list must be read again. */
  onStale: () => void;
  /** The save failed after the person had already left this roster. */
  onLost: (message: string) => void;
  onSessionLost: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const sending = useRef(false);
  const refocus = useRef(false);
  const pending = useRef<SaveRoster | null>(null);
  // What was on screen when the edit began. A list refreshed meanwhile must
  // not lend its newer version to a number typed over the older one.
  const [base, setBase] = useState(entry);
  const editing = value !== null;
  const dirty = editing && value !== (base.jersey ?? "");

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (editing) input.current?.select();
    else if (refocus.current) button.current?.focus();
    refocus.current = false;
  }, [editing]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function close(focus: boolean) {
    refocus.current = focus;
    setValue(null);
    onState(entry.id, { dirty: false, error: "" });
    // An unconfirmed send may have been saved: show what the server has.
    if (pending.current) {
      pending.current = null;
      onStale();
    }
  }
  async function save(focus: boolean) {
    if (value === null || sending.current) return;
    if (!dirty) {
      close(focus);
      return;
    }
    const jersey = value || null;
    const last = pending.current;
    const command =
      last?.entry.jersey === jersey && last.expectedVersion === base.version
        ? last
        : {
            commandId: crypto.randomUUID(),
            expectedVersion: base.version,
            entry: {
              id: entry.id,
              registrationId: entry.registrationId,
              personId: entry.personId,
              jersey,
              active: true,
            },
          };
    if (!saveRosterSchema.safeParse(command).success) {
      onState(entry.id, {
        dirty: true,
        error: "Informe camisa válida: 0, 00 ou 1–99.",
      });
      return;
    }
    sending.current = true;
    pending.current = command;
    setSaving(true);
    onState(entry.id, { dirty: false, error: "" });
    try {
      const result = await api(
        "/api/roster",
        saveRosterResultSchema,
        command,
        undefined,
        { ageWarnings: true },
      );
      if (
        result.id !== entry.id ||
        result.version !== command.expectedVersion + 1
      )
        throw new Error("A resposta não corresponde à camisa enviada.");
      pending.current = null;
      onSaved({ ...entry, jersey, version: result.version }, result.ageWarning);
      if (alive.current) close(focus);
    } catch (failure) {
      if (
        failure instanceof ApiFailure &&
        [400, 403, 409].includes(failure.status)
      )
        pending.current = null;
      const message =
        failure instanceof Error
          ? failure.message
          : "Não foi possível salvar. Tente novamente.";
      if (!alive.current)
        onLost(`Camisa de ${entry.person.name} não salva. ${message}`);
      else if (failure instanceof ApiFailure && failure.status === 409) {
        // Leave the edit, so that the number saved by the other session is
        // seen before anyone writes over it.
        close(focus);
        onState(entry.id, {
          dirty: false,
          error: `${jersey ? `Camisa ${jersey} não salva` : "Retirada da camisa não salva"}. O cadastro foi alterado em outra sessão: confira o número atual antes de tentar de novo.`,
        });
        onStale();
      } else onState(entry.id, { dirty: true, error: `Não salvo. ${message}` });
      if (isSessionFailure(failure)) onSessionLost();
    } finally {
      sending.current = false;
      if (alive.current) setSaving(false);
    }
  }
  if (!editing)
    return (
      <button
        ref={button}
        type="button"
        className="member-jersey"
        disabled={disabled}
        aria-label={`${entry.jersey ?? "Sem camisa"}, alterar camisa de ${entry.person.name}`}
        title="Alterar camisa"
        onClick={() => {
          setBase(entry);
          setValue(entry.jersey ?? "");
        }}
      >
        {entry.jersey ?? "Sem camisa"}
      </button>
    );
  return (
    <input
      ref={input}
      className="member-jersey-input"
      aria-label={`Camisa de ${entry.person.name}`}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined}
      autoComplete="off"
      autoFocus
      inputMode="numeric"
      maxLength={2}
      value={value}
      readOnly={saving}
      aria-busy={saving}
      onChange={(event) => {
        if (!/^\d{0,2}$/u.test(event.target.value)) return;
        setValue(event.target.value);
        onState(entry.id, {
          dirty: event.target.value !== (base.jersey ?? ""),
          error: "",
        });
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void save(true);
        }
        if (event.key === "Escape" && !saving) {
          event.preventDefault();
          close(true);
        }
      }}
      onBlur={(event) => {
        // Switching to the window with the scoresheet photo keeps the number
        // being typed; only leaving the field inside this page saves it.
        if (document.activeElement === event.currentTarget) return;
        void save(false);
      }}
    />
  );
}

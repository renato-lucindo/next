import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { z } from "zod";
import { api, ApiFailure, isSessionFailure } from "../competition/api";
import { AdminDialog } from "../competition/admin-dialog";
import type { PreparationSide } from "../games/preparation-contract";
import { ageWarningText, type AgeWarning } from "./age-warning";
import {
  emptyPerson,
  personListingSchema,
  personSchema,
  personSnapshotSchema,
  savePersonSchema,
  type SavePerson,
} from "./contract";
import {
  saveRosterResultSchema,
  saveRosterSchema,
  type SaveRoster,
} from "./roster-contract";
import "./quick-athlete.css";

type Match = z.infer<typeof personListingSchema>["items"][number];
export type AddedAthlete = {
  rosterEntryId: string;
  name: string;
  jersey: string | null;
  notice: string;
};
type Props = {
  registration: { id: string; name: string; disputeId: string };
  gender: "masculino" | "feminino";
  /** False for profiles that cannot change an existing person. */
  canEditPeople: boolean;
  roster: PreparationSide["roster"];
  /** People already listed in this game, by either team. */
  related: ReadonlySet<string>;
  initialName: string;
  /** Jerseys already taken by this team in this game. */
  usedJerseys: ReadonlySet<string>;
  /** False when the team already has twelve players: only the roster changes. */
  relates: boolean;
  /** Lists the enrolled athlete in the game. Rejects when it could not be done. */
  onAdded: (athlete: AddedAthlete) => Promise<void>;
  onClose: () => void;
  onSessionLost: () => void;
};

/**
 * One-step enrollment used while preparing a game: picks an existing athlete or
 * creates one, links it to the team's roster and lists it in the game. Each
 * confirmed step is kept, so a retry never creates the person twice.
 */
export function QuickAthleteDialog(props: Props) {
  const { registration } = props;
  const [name, setName] = useState(props.initialName),
    [nickname, setNickname] = useState(""),
    [birthDate, setBirthDate] = useState(""),
    [federation, setFederation] = useState(""),
    [jersey, setJersey] = useState(""),
    [matches, setMatches] = useState<Match[]>([]),
    [person, setPerson] = useState<{
      id: string;
      name: string;
      /** A coach who still has to receive the athlete role. */
      coachOnly?: boolean;
    } | null>(null),
    [created, setCreated] = useState(false),
    [enrolled, setEnrolled] = useState<AddedAthlete | null>(null),
    [homonym, setHomonym] = useState(false),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError] = useState("");
  const personId = useRef(crypto.randomUUID()),
    entryId = useRef(crypto.randomUUID()),
    pendingPerson = useRef<SavePerson | null>(null),
    pendingRoster = useRef<SaveRoster | null>(null),
    nameRef = useRef<HTMLInputElement>(null),
    jerseyRef = useRef<HTMLInputElement>(null),
    alert = useRef<HTMLParagraphElement>(null),
    formId = useId();
  const query = name.trim().replace(/\s+/gu, " ");

  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);
  useEffect(() => {
    if (person || query.length < 2) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api(
        `/api/people?q=${encodeURIComponent(query)}&kind=all&offset=0`,
        personListingSchema,
        undefined,
        controller.signal,
      )
        .then((r) => {
          if (!controller.signal.aborted) setMatches(r.items);
        })
        .catch((e) => {
          if (controller.signal.aborted) return;
          setMatches([]);
          if (isSessionFailure(e)) props.onSessionLost();
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, person]);

  function choose(match: Match) {
    setPerson({
      id: match.id,
      name: match.name,
      coachOnly: !match.athlete,
    });
    setHomonym(false);
    setError("");
    pendingPerson.current = null;
    const own = props.roster.find((r) => r.personId === match.id);
    if (own?.jersey && !jersey) setJersey(own.jersey);
    jerseyRef.current?.focus();
  }

  async function send(confirmHomonym = false) {
    if (busy) return;
    if (jersey && !/^(00|0|[1-9][0-9]?)$/u.test(jersey)) {
      setError("Informe camisa válida: 0, 00 ou 1–99.");
      return;
    }
    if (jersey && props.relates && props.usedJerseys.has(jersey)) {
      setError(`A camisa ${jersey} já está em uso neste jogo.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      let target = person;
      if (!target || target.coachOnly) {
        if (!pendingPerson.current && target) {
          // Same person, one more role: everything else is sent as it is saved.
          const { version, savedAt, ...current } = await api(
            `/api/people/${target.id}`,
            personSnapshotSchema,
          );
          void savedAt;
          if (current.athlete)
            // Someone else gave the role meanwhile: only the roster is missing.
            target = { id: target.id, name: target.name };
          else
            pendingPerson.current = savePersonSchema.parse({
              commandId: crypto.randomUUID(),
              expectedVersion: version,
              disputeId: registration.disputeId,
              confirmHomonym: false,
              person: personSchema.parse({
                ...current,
                athlete: {
                  sex: props.gender === "feminino" ? "female" : "male",
                  birthDate: null,
                  federationRegistration: null,
                },
              }),
            });
        } else if (!pendingPerson.current) {
          const draft = savePersonSchema.safeParse({
            commandId: crypto.randomUUID(),
            expectedVersion: 0,
            disputeId: registration.disputeId,
            confirmHomonym,
            person: {
              ...emptyPerson(personId.current),
              name: query,
              nickname: nickname || null,
              athlete: {
                sex: props.gender === "feminino" ? "female" : "male",
                birthDate: birthDate || null,
                federationRegistration: federation || null,
              },
            },
          });
          if (!draft.success) {
            setError(
              "Revise o nome, a data de nascimento e o registro federativo (6 números).",
            );
            return;
          }
          pendingPerson.current = draft.data;
        }
        const command = pendingPerson.current;
        if (command) {
          const saved = await api(
            "/api/people",
            saveRosterResultSchema,
            command,
          );
          if (saved.id !== command.person.id)
            throw new Error("A resposta não corresponde ao cadastro enviado.");
          target = { id: saved.id, name: command.person.name };
          pendingPerson.current = null;
          setCreated(true);
        }
        setPerson(target);
        setHomonym(false);
      }
      if (!target) return;
      let athlete = enrolled;
      if (!athlete) {
        const own = props.roster.find((r) => r.personId === target.id);
        if (own)
          athlete = {
            rosterEntryId: own.id,
            name: target.name,
            jersey: jersey || own.jersey,
            notice: "",
          };
        else {
          // The roster keeps one jersey per athlete. A number that belongs to a
          // teammate who is not in this game is used only in the sheet.
          pendingRoster.current ??= saveRosterSchema.parse({
            commandId: crypto.randomUUID(),
            expectedVersion: 0,
            entry: {
              id: entryId.current,
              registrationId: registration.id,
              personId: target.id,
              jersey:
                jersey && !props.roster.some((r) => r.jersey === jersey)
                  ? jersey
                  : null,
              active: true,
            },
          });
          const command = pendingRoster.current;
          const saved: { id: string; ageWarning?: AgeWarning } = await api(
            "/api/roster",
            saveRosterResultSchema,
            command,
            undefined,
            { ageWarnings: true },
          );
          if (saved.id !== command.entry.id)
            throw new Error("A resposta não corresponde ao vínculo enviado.");
          pendingRoster.current = null;
          athlete = {
            rosterEntryId: saved.id,
            name: target.name,
            jersey: jersey || null,
            notice: saved.ageWarning ? ageWarningText(saved.ageWarning) : "",
          };
        }
        setEnrolled(athlete);
      }
      setUncertain(false);
      await props.onAdded(athlete);
    } catch (e) {
      if (isSessionFailure(e)) {
        props.onSessionLost();
        return;
      }
      // Only an explicit rejection allows changing what was sent; anything else
      // may have been saved and must be repeated as it was.
      const rejected =
        e instanceof ApiFailure && [400, 403, 404, 409].includes(e.status);
      if (rejected) {
        pendingPerson.current = null;
        pendingRoster.current = null;
      }
      setUncertain(!!pendingPerson.current || !!pendingRoster.current);
      setHomonym(
        e instanceof ApiFailure && e.code === "identity_confirmation_required",
      );
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível concluir o cadastro.",
      );
    } finally {
      setBusy(false);
    }
  }
  function close() {
    if (
      !busy &&
      (!(uncertain || created) ||
        window.confirm(
          "O cadastro do atleta não foi concluído neste jogo. Fechar mesmo assim?",
        ))
    )
      props.onClose();
  }
  const locked = busy || uncertain || !!enrolled;
  return (
    <AdminDialog
      title={`Adicionar atleta · ${registration.name}`}
      open
      busy={busy}
      onClose={close}
      initialFocus={nameRef}
      className="quick-athlete-dialog"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancelar
          </button>
          {homonym && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void send(true)}
            >
              É outra pessoa: cadastrar
            </button>
          )}
          <button
            type="submit"
            form={formId}
            className="primary"
            disabled={busy || (!person && !query)}
          >
            {busy
              ? "Adicionando…"
              : uncertain
                ? "Repetir envio"
                : props.relates
                  ? "Adicionar ao jogo"
                  : "Adicionar ao elenco"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="quick-athlete"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send();
        }}
      >
        {error && (
          <p ref={alert} tabIndex={-1} role="alert" className="access-error">
            {error}
          </p>
        )}
        {!props.relates && (
          <p>
            A equipe já tem 12 relacionados: o atleta entra somente no elenco.
          </p>
        )}
        <fieldset disabled={locked}>
          <legend className="sr-only">Dados do atleta</legend>
          <label className="quick-athlete-name">
            Nome do atleta
            <input
              ref={nameRef}
              name="athleteName"
              autoComplete="off"
              maxLength={120}
              value={person?.name ?? name}
              readOnly={!!person}
              onChange={(e) => {
                setName(e.target.value);
                setHomonym(false);
              }}
            />
          </label>
          <label className="quick-athlete-jersey">
            Camisa
            <input
              ref={jerseyRef}
              name="athleteJersey"
              autoComplete="off"
              inputMode="numeric"
              maxLength={2}
              value={jersey}
              onChange={(e) => {
                if (/^\d{0,2}$/u.test(e.target.value))
                  setJersey(e.target.value);
              }}
            />
          </label>
          {person && !created && (
            <p className="quick-athlete-chosen">
              {person.coachOnly
                ? "Já cadastrado como técnico. Será incluído também como atleta."
                : "Atleta já cadastrado."}{" "}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setPerson(null);
                  nameRef.current?.focus();
                }}
              >
                Trocar atleta
              </button>
            </p>
          )}
          {created && (
            <p className="quick-athlete-chosen" role="status">
              Atleta cadastrado. Falta incluir no elenco.
            </p>
          )}
          {!person && matches.length > 0 && (
            <section
              className="quick-athlete-matches"
              aria-label="Pessoas já cadastradas"
            >
              <h4>Já cadastrados com nome parecido</h4>
              <ul>
                {matches.map((m) => {
                  const inGame = props.related.has(m.id),
                    blocked = !m.athlete && !props.canEditPeople,
                    context = m.contexts[0];
                  return (
                    <li key={m.id}>
                      <span>
                        <strong>{m.name}</strong>
                        {m.nickname && ` · ${m.nickname}`}
                        {m.publicBirthYear && ` · ${m.publicBirthYear}`}
                        <small>
                          {!m.athlete && "Técnico · "}
                          {props.roster.some((r) => r.personId === m.id)
                            ? "Já está neste elenco"
                            : context
                              ? `${context.teamName} · ${context.year} · ${context.category}`
                              : "Sem participação registrada"}
                          {blocked &&
                            " · Só o administrador pode incluir como atleta"}
                        </small>
                      </span>
                      <button
                        type="button"
                        className="secondary"
                        disabled={inGame || blocked}
                        aria-label={
                          inGame
                            ? `${m.name} já está neste jogo`
                            : `Usar ${m.name}`
                        }
                        onClick={() => choose(m)}
                      >
                        {inGame ? "Neste jogo" : "Usar"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!person && (
            <>
              <label>
                Apelido
                <input
                  name="athleteNickname"
                  autoComplete="off"
                  maxLength={120}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                />
              </label>
              <label>
                Data de nascimento
                <input
                  type="date"
                  name="athleteBirthDate"
                  autoComplete="off"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                />
              </label>
              <label>
                Registro federativo
                <input
                  name="athleteFederation"
                  autoComplete="off"
                  inputMode="numeric"
                  maxLength={6}
                  value={federation}
                  onChange={(e) => {
                    if (/^\d*$/u.test(e.target.value))
                      setFederation(e.target.value);
                  }}
                />
              </label>
            </>
          )}
        </fieldset>
      </form>
    </AdminDialog>
  );
}

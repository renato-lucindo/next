import { SearchInput } from "../ui-system/query-controls";
import { useState, useId, useEffect, useRef } from "react";
import { changeSheetJersey, duplicateJerseysForSide } from "./sheet-identity";
import type {
  PreparationCandidate,
  PreparationContext,
} from "./preparation-contract";
import type { PersistedSheet, SheetSnapshot } from "./sheet-contract";
import type { GameSnapshot } from "./contract";
import {
  applySuggestion,
  matchingSources,
  savedPreparations,
  shirtOrder,
  suggestedJerseys,
} from "./preparation";
import { QuickAthleteDialog } from "../people/quick-athlete";
import type { Side } from "../domain/scoresheet";

const formatBrDate = (date: string) =>
  date.replace(/^(\d{4})-(\d{2})-(\d{2})$/u, "$3/$2/$1");

function JerseyField({
  label,
  value,
  conflict,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  conflict: boolean;
  disabled: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value),
    [error, setError] = useState("");
  const errorId = useId();
  useEffect(() => {
    setDraft(value);
    setError("");
  }, [value]);
  function commit() {
    if (draft === value) return;
    try {
      onCommit(draft);
      setError("");
    } catch (e) {
      setDraft(value);
      setError(
        e instanceof Error ? e.message : "Não foi possível alterar a camisa.",
      );
    }
  }
  return (
    <>
      <input
        aria-label={label}
        inputMode="numeric"
        name="jersey"
        autoComplete="off"
        spellCheck={false}
        maxLength={2}
        value={draft}
        disabled={disabled}
        className={error || conflict ? "sheet-jersey-conflict" : undefined}
        aria-invalid={!!error || conflict}
        aria-describedby={error ? errorId : undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          if (/^\d{0,2}$/u.test(e.target.value)) {
            setDraft(e.target.value);
            setError("");
          }
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setDraft(value);
            setError("");
          }
        }}
      />
      {error && (
        <small id={errorId} role="alert">
          {error}
        </small>
      )}
    </>
  );
}
function AthletePicker({
  label,
  value,
  registration,
  candidates,
  disabled,
  onSelect,
  onCreate,
}: {
  label: string;
  value: string;
  registration: string | null;
  candidates: PreparationCandidate[];
  disabled: boolean;
  onSelect: (id: string) => void;
  /** Opens the one-step enrollment with the text typed so far. */
  onCreate: (name: string) => void;
}) {
  const [query, setQuery] = useState<string | null>(null),
    [active, setActive] = useState(0),
    listId = useId(),
    listboxRef = useRef<HTMLDivElement>(null),
    creating = useRef(false);
  const folded = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const matches = candidates.filter((c) =>
    folded(
      `${c.person.name} ${c.person.nickname ?? ""} ${c.jersey ?? ""} ${c.federationRegistration ?? ""}`,
    ).includes(folded(query ?? "")),
  );
  useEffect(() => {
    if (query === null) return;
    listboxRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [query, active]);
  const pick = (id: string) => {
    onSelect(id);
    setQuery(null);
    setActive(0);
  };
  const typed = (query ?? "").trim();
  const create = () => {
    // The dialog gives the focus back here; that must not reopen the list.
    creating.current = true;
    setQuery(null);
    setActive(0);
    onCreate(/\d/u.test(typed) ? "" : typed);
  };
  const showRegistration = query === null && !!registration;
  return (
    <div className="sheet-athlete-picker">
      <div
        className="sheet-athlete-field"
        onMouseEnter={({ currentTarget }) => {
          const input = currentTarget.querySelector("input");
          if (input && input.scrollWidth > input.clientWidth)
            currentTarget.title = input.value;
        }}
        onMouseLeave={({ currentTarget }) =>
          currentTarget.removeAttribute("title")
        }
      >
        <SearchInput
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={query !== null}
          aria-controls={listId}
          aria-activedescendant={
            query !== null && active <= matches.length
              ? `${listId}-${active}`
              : undefined
          }
          disabled={disabled}
          value={query ?? value}
          placeholder="Buscar por nome ou registro"
          autoComplete="off"
          onFocus={() => {
            if (creating.current) {
              creating.current = false;
              return;
            }
            setQuery("");
            setActive(0);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onBlur={(e) => {
            if (
              !e.currentTarget
                .closest(".sheet-athlete-picker")
                ?.contains(e.relatedTarget)
            )
              setQuery(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setQuery(null);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setQuery((q) => q ?? "");
              setActive((i) =>
                Math.max(
                  0,
                  Math.min(
                    matches.length,
                    i + (e.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
              );
            }
            if (e.key === "Enter" && query !== null) {
              e.preventDefault();
              if (matches[active]) pick(matches[active].id);
              else create();
            }
          }}
        />
        {showRegistration && (
          <span
            className="sheet-athlete-reg"
            title={`Registro: ${registration}`}
          >
            {registration}
          </span>
        )}
      </div>
      {query !== null && (
        <div
          ref={listboxRef}
          role="listbox"
          id={listId}
          aria-label={label + " disponíveis"}
          className="sheet-athlete-options"
        >
          {matches.length ? (
            matches.map((c, i) => (
              <button
                type="button"
                role="option"
                className="sheet-athlete-option"
                aria-label={
                  c.federationRegistration
                    ? `${c.person.name} · registro ${c.federationRegistration}`
                    : c.person.name
                }
                aria-selected={i === active}
                key={c.id}
                id={`${listId}-${i}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(c.id)}
              >
                <span className="sheet-athlete-option-main">
                  {c.person.name}
                  {c.jersey !== null && <small> · #{c.jersey}</small>}
                </span>
                {c.federationRegistration && (
                  <span className="sheet-athlete-option-reg">
                    {c.federationRegistration}
                  </span>
                )}
              </button>
            ))
          ) : (
            <p className="sheet-athlete-empty">
              Nenhum atleta disponível no elenco.
            </p>
          )}
          <button
            type="button"
            role="option"
            className="sheet-athlete-option sheet-athlete-create"
            aria-selected={active === matches.length}
            id={`${listId}-${matches.length}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={create}
          >
            {typed && !/\d/u.test(typed)
              ? `+ Adicionar “${typed}”`
              : "+ Adicionar outro atleta"}
          </button>
        </div>
      )}
    </div>
  );
}
type Props = {
  document: PersistedSheet;
  context: PreparationContext;
  game: GameSnapshot;
  snapshot: SheetSnapshot | null;
  disabled: boolean;
  onChange: (d: PersistedSheet) => boolean;
  onError: (message: string) => void;
  /** Absent for profiles that cannot edit the team roster. */
  onManage?: (side: Side) => void;
  gender: "masculino" | "feminino";
  onStatus: (message: string) => void;
  onSessionLost: () => void;
  /** Reads rosters and staff again, after an athlete is enrolled from here. */
  onReload: () => Promise<PreparationContext>;
  /** Team absent in a game decided by W.O.: it gets no players or staff. */
  absent?: Side | null;
};
export function SheetPreparation({
  document: d,
  context,
  game,
  snapshot,
  disabled,
  onChange,
  onError,
  onManage,
  gender,
  onStatus,
  onSessionLost,
  onReload,
  absent = null,
}: Props) {
  const [adding, setAdding] = useState<{
    side: Side;
    /** Athlete whose place is taken; undefined fills an empty place. */
    replaces?: string;
    name: string;
  } | null>(null);
  const selectedPeople = new Set(
    d.participants.flatMap((p) => {
      const person =
        context.sides[p.side].roster.find((r) => r.id === p.rosterEntryId)
          ?.personId ??
        snapshot?.participants.find((r) => r.rosterEntryId === p.rosterEntryId)
          ?.person.id;
      return person ? [person] : [];
    }),
  );
  function place(
    side: Side,
    rosterEntryId: string,
    jersey: string,
    replaces?: string,
  ) {
    const entry = {
        rosterEntryId,
        side,
        jersey,
        starter: false,
        played: false,
      },
      staff = d.staff[side];
    return onChange({
      ...d,
      participants: replaces
        ? d.participants.map((p) => (p.rosterEntryId === replaces ? entry : p))
        : [...d.participants, entry],
      staff: {
        ...d.staff,
        [side]: {
          ...staff,
          captainRosterEntryId:
            replaces && staff.captainRosterEntryId === replaces
              ? null
              : staff.captainRosterEntryId,
        },
      },
    });
  }
  const addingRows = adding
      ? d.participants.filter(
          (p) => p.side === adding.side && p.rosterEntryId !== adding.replaces,
        )
      : [],
    addingTeam = adding?.side === "away" ? game.away : game.home;
  return (
    <div className="sheet-desktop-teams">
      {adding && (
        <QuickAthleteDialog
          registration={{
            id: addingTeam.id,
            name: addingTeam.name,
            disputeId: game.disputeId,
          }}
          gender={gender}
          canEditPeople={!!onManage}
          roster={context.sides[adding.side].roster}
          related={selectedPeople}
          usedJerseys={new Set(addingRows.map((p) => p.jersey))}
          relates={addingRows.length < 12}
          initialName={adding.name}
          onClose={() => setAdding(null)}
          onSessionLost={onSessionLost}
          onAdded={async (athlete) => {
            const latest = await onReload();
            const { side, replaces } = adding;
            if (
              !latest.sides[side].roster.some(
                (r) => r.id === athlete.rosterEntryId,
              )
            )
              throw Error(
                "O atleta foi inscrito, mas ainda não aparece no elenco. Tente novamente.",
              );
            const relates = addingRows.length < 12;
            if (
              relates &&
              !place(
                side,
                athlete.rosterEntryId,
                athlete.jersey ??
                  suggestedJerseys(latest.sides[side], "frequent").get(
                    athlete.rosterEntryId,
                  ) ??
                  "",
                replaces,
              )
            )
              throw Error(
                "O atleta foi inscrito, mas não pôde ser relacionado neste jogo.",
              );
            setAdding(null);
            onStatus(
              `${athlete.name} ${relates ? "adicionado ao jogo" : "adicionado ao elenco"}. ${athlete.notice}`.trim(),
            );
            requestAnimationFrame(() =>
              window.document
                .querySelector<HTMLInputElement>(
                  `[data-roster-entry="${athlete.rosterEntryId}"] input`,
                )
                ?.focus(),
            );
          }}
        />
      )}
      {(["home", "away"] as const).map((side) => {
        const letter = side === "home" ? "A" : "B",
          c = context.sides[side],
          rows = d.participants.filter((p) => p.side === side).sort(shirtOrder),
          reg = side === "home" ? game.home : game.away,
          staff = d.staff[side],
          duplicates = duplicateJerseysForSide(d.participants, side),
          duplicateSet = new Set(duplicates),
          missingJerseys = rows.some((p) => !p.jersey),
          startersCount = rows.filter((p) => p.starter).length,
          captainRow = staff.captainRosterEntryId
            ? rows.find((p) => p.rosterEntryId === staff.captainRosterEntryId)
            : undefined;
        const name = (id: string) =>
          c.roster.find((r) => r.id === id)?.person.name ??
          snapshot?.participants.find((r) => r.rosterEntryId === id)?.person
            .name ??
          "Atleta relacionado";
        const registrationOf = (id: string) => {
          const fromRoster = c.roster.find((r) => r.id === id);
          if (fromRoster) return fromRoster.federationRegistration ?? null;
          const personId = snapshot?.participants.find(
            (r) => r.rosterEntryId === id,
          )?.person.id;
          return (
            (personId && context.federationRegistrations?.[personId]) || null
          );
        };
        const update = (
          id: string,
          patch: Partial<PersistedSheet["participants"][number]>,
        ) =>
          onChange({
            ...d,
            participants: d.participants.map((p) =>
              p.rosterEntryId === id ? { ...p, ...patch } : p,
            ),
          });
        const changeStaff = (patch: Partial<typeof staff>) =>
          onChange({
            ...d,
            staff: { ...d.staff, [side]: { ...staff, ...patch } },
          });
        if (side === absent)
          return (
            <section
              className="sheet-team-card"
              key={side}
              aria-label={`Preparação da equipe ${letter}`}
            >
              <h4>
                Equipe {letter} · {reg.name}
              </h4>
              <p className="sheet-source">
                Equipe ausente (W.O.): não há atletas nem comissão a relacionar.
              </p>
            </section>
          );
        const saved = savedPreparations(c),
          matching = matchingSources(d, c, side),
          equalSources = matching.length === 2,
          jerseys = suggestedJerseys(
            c,
            matching.includes("last") && !equalSources ? "last" : "frequent",
          );
        // Refilling would drop who already has actions or was confirmed.
        const canRefill =
          saved.length > 0 &&
          !equalSources &&
          !snapshot?.confirmed &&
          !d.events.some((e) => e.side === side);
        const isLaterSuggestion =
          !!c.previous?.date && !!game.date && c.previous.date > game.date;
        const lastLabel = c.previous
          ? `${isLaterSuggestion ? "Sugestão da súmula salva mais próxima" : "Sugestão da última súmula salva"}${c.previous.date ? " · " + formatBrDate(c.previous.date) : ""}, versão ${c.previous.version}.`
          : "";
        const sourceLabel = !saved.length
          ? snapshot
            ? "Preparação salva deste jogo."
            : "Primeiro jogo: elenco preenchido por camisa."
          : !matching.length
            ? snapshot
              ? "Preparação salva deste jogo."
              : "Preenchimento ajustado para este jogo."
            : matching.includes("frequent") && saved.length > 1
              ? `Sugestão da escalação mais usada em ${saved.length} jogos${equalSources ? ", igual à do último" : ""}.`
              : lastLabel;
        return (
          <section
            className="sheet-team-card"
            key={side}
            aria-label={`Preparação da equipe ${letter}`}
          >
            <h4>
              Equipe {letter} · {reg.name}
            </h4>
            <div className="sheet-source">
              <div className="sheet-source-heading">
                <p className="sheet-source-origin">{sourceLabel}</p>
                {canRefill && (
                  <div
                    className="sheet-source-choice"
                    role="group"
                    aria-label={`Preencher equipe ${letter} com`}
                    title={sourceLabel}
                  >
                    {(
                      [
                        ["frequent", "Mais usada"],
                        ["last", "Último jogo"],
                      ] as const
                    ).map(([source, label]) => (
                      <button
                        key={source}
                        type="button"
                        aria-pressed={matching.includes(source)}
                        disabled={disabled}
                        onClick={() =>
                          !matching.includes(source) &&
                          onChange(applySuggestion(d, c, side, source))
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="sheet-source-metrics">
                <span>{rows.length}/12 relacionados</span>
                <span
                  className={
                    startersCount !== 5 ? "sheet-source-warn" : undefined
                  }
                >
                  {startersCount}/5 titulares
                </span>
                <span className={!captainRow ? "sheet-source-warn" : undefined}>
                  {captainRow
                    ? `Capitão: ${captainRow.jersey ? `#${captainRow.jersey}` : name(captainRow.rosterEntryId)}`
                    : "Sem capitão"}
                </span>
                {duplicates.length > 0 && (
                  <span className="sheet-source-danger">
                    {duplicates.length === 1
                      ? `Camisa ${duplicates[0]} duplicada`
                      : `Camisas ${duplicates.join(", ")} duplicadas`}
                  </span>
                )}
                {missingJerseys && (
                  <span className="sheet-source-danger">Falta camisa</span>
                )}
              </div>
            </div>
            <table
              className="sheet-preparation-table"
              aria-label={`Preparação equipe ${letter}`}
            >
              <thead>
                <tr>
                  <th scope="col">Nº</th>
                  <th scope="col">Atleta</th>
                  <th scope="col">Titular</th>
                  <th scope="col" aria-label="Capitão" title="Capitão">
                    Cap.
                  </th>
                  <th scope="col">Entrou</th>
                  <th scope="col">
                    <span className="sr-only">Remover</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 12 }, (_, i) => {
                  const row = rows[i],
                    id = row?.rosterEntryId,
                    currentName = row ? name(row.rosterEntryId) : "",
                    currentRegistration = row
                      ? registrationOf(row.rosterEntryId)
                      : null,
                    hasActions =
                      !!row &&
                      d.events.some(
                        (e) =>
                          e.side === side &&
                          ((e.playerRosterEntryId
                            ? e.playerRosterEntryId === id
                            : e.target === row.jersey) ||
                            (!staff.coachStaffEntryId &&
                              staff.captainRosterEntryId === id &&
                              ["B", "C"].includes(e.target))),
                      );
                  const candidates = c.roster
                    .filter((r) => !selectedPeople.has(r.personId))
                    .map((r) => ({
                      ...r,
                      jersey: jerseys.get(r.id) ?? null,
                    }))
                    .sort(shirtOrder);
                  const jerseyConflict =
                    !!row && (!row.jersey || duplicateSet.has(row.jersey));
                  return (
                    <tr key={id ?? `empty-${i}`} data-roster-entry={id}>
                      <td>
                        {row && (
                          <JerseyField
                            label={`Camisa de ${currentName}`}
                            value={row.jersey}
                            conflict={jerseyConflict}
                            disabled={disabled}
                            onCommit={(jersey) => {
                              if (
                                !onChange(
                                  changeSheetJersey(
                                    d,
                                    row.rosterEntryId,
                                    jersey,
                                    { allowDuplicate: true },
                                  ),
                                )
                              )
                                throw Error(
                                  "Não foi possível alterar a camisa. Revise o aviso da súmula.",
                                );
                            }}
                          />
                        )}
                      </td>
                      <td>
                        <AthletePicker
                          label={`Atleta ${letter} vaga ${i + 1}`}
                          value={currentName}
                          registration={currentRegistration}
                          candidates={candidates}
                          disabled={
                            disabled || !!snapshot?.confirmed || hasActions
                          }
                          onSelect={(selected) => {
                            if (selected === id) return;
                            place(
                              side,
                              selected,
                              jerseys.get(selected) ?? "",
                              id,
                            );
                          }}
                          onCreate={(name) =>
                            setAdding({ side, replaces: id, name })
                          }
                        />
                      </td>
                      <td>
                        {row && (
                          <input
                            type="checkbox"
                            aria-label={`Titular ${currentName}`}
                            checked={row.starter}
                            disabled={disabled}
                            onChange={(e) => {
                              if (
                                e.target.checked &&
                                rows.filter((p) => p.starter).length === 5
                              ) {
                                onError(
                                  "Selecione no máximo 5 titulares por equipe.",
                                );
                                return;
                              }
                              update(row.rosterEntryId, {
                                starter: e.target.checked,
                                played: e.target.checked || row.played,
                              });
                            }}
                          />
                        )}
                      </td>
                      <td>
                        {row && (
                          <input
                            type="radio"
                            name={`captain-${side}`}
                            aria-label={`Capitão ${currentName}`}
                            checked={staff.captainRosterEntryId === id}
                            disabled={disabled}
                            onChange={() =>
                              changeStaff({ captainRosterEntryId: id! })
                            }
                          />
                        )}
                      </td>
                      <td>
                        {row && (
                          <input
                            type="checkbox"
                            aria-label={`Participou ${currentName}`}
                            checked={row.played}
                            disabled={disabled || row.starter || hasActions}
                            onChange={(e) =>
                              update(row.rosterEntryId, {
                                played: e.target.checked,
                              })
                            }
                          />
                        )}
                      </td>
                      <td>
                        {row && (
                          <button
                            type="button"
                            aria-label={`Remover ${currentName} deste jogo`}
                            disabled={
                              disabled || !!snapshot?.confirmed || hasActions
                            }
                            onClick={() =>
                              onChange({
                                ...d,
                                participants: d.participants.filter(
                                  (p) => p.rosterEntryId !== id,
                                ),
                                staff: {
                                  ...d.staff,
                                  [side]: {
                                    ...staff,
                                    captainRosterEntryId:
                                      staff.captainRosterEntryId === id
                                        ? null
                                        : staff.captainRosterEntryId,
                                  },
                                },
                              })
                            }
                          >
                            ×
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="sheet-staff-footer">
              <label>
                Técnico {letter}
                <select
                  aria-label={`Técnico ${letter}`}
                  disabled={disabled}
                  value={staff.coachStaffEntryId ?? ""}
                  onChange={(e) =>
                    changeStaff({
                      coachStaffEntryId: e.target.value || null,
                      ...(!e.target.value
                        ? { assistantStaffEntryId: null }
                        : {}),
                    })
                  }
                >
                  <option value="">Sem técnico: capitão assume</option>
                  {staff.coachStaffEntryId &&
                    !c.staff.some((s) => s.id === staff.coachStaffEntryId) && (
                      <option value={staff.coachStaffEntryId}>
                        {snapshot?.staff[side].coach?.name ??
                          "Técnico salvo deste jogo"}
                      </option>
                    )}
                  {c.staff
                    .filter(
                      (s) =>
                        (d.formatVersion === 2 || s.role === "head") &&
                        s.personId !==
                          c.staff.find(
                            (a) => a.id === staff.assistantStaffEntryId,
                          )?.personId,
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.person.name}
                      </option>
                    ))}
                </select>
              </label>
              {staff.coachStaffEntryId && (
                <label>
                  Ass. Técnico {letter}
                  <select
                    aria-label={`Ass. Técnico ${letter}`}
                    disabled={disabled}
                    value={staff.assistantStaffEntryId ?? ""}
                    onChange={(e) =>
                      changeStaff({
                        assistantStaffEntryId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">Sem assistente</option>
                    {staff.assistantStaffEntryId &&
                      !c.staff.some(
                        (s) => s.id === staff.assistantStaffEntryId,
                      ) && (
                        <option value={staff.assistantStaffEntryId}>
                          {snapshot?.staff[side].assistant?.name ??
                            "Assistente salvo deste jogo"}
                        </option>
                      )}
                    {c.staff
                      .filter(
                        (s) =>
                          (d.formatVersion === 2 || s.role === "assistant") &&
                          s.personId !==
                            c.staff.find(
                              (a) => a.id === staff.coachStaffEntryId,
                            )?.personId,
                      )
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.person.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {!staff.coachStaffEntryId && (
                <p>
                  Técnico:{" "}
                  {staff.captainRosterEntryId
                    ? name(staff.captainRosterEntryId)
                    : "selecione o capitão"}
                  .
                </p>
              )}
              <button
                type="button"
                disabled={disabled || !!snapshot?.confirmed}
                aria-label={`Adicionar atleta ${letter}`}
                onClick={() => setAdding({ side, name: "" })}
              >
                Adicionar atleta
              </button>
              {onManage && (
                <button
                  id={`sheet-manage-${side}`}
                  type="button"
                  aria-label={`Editar elenco ${letter} aqui`}
                  disabled={disabled}
                  onClick={() => onManage(side)}
                >
                  Editar elenco
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

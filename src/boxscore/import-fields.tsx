import type { ReactNode } from "react";
import type { StaffSnapshot } from "../people/staff-contract";
import type { Bench, Lineup, LineupRow } from "./import-plan";
import type { PdfSetupContext, PdfSetupPerson } from "./setup-contract";
import {
  rowKey,
  type GameChoice,
  type RowChoice,
  type SetupEdits,
  type SetupPlan,
  type TeamChoice,
} from "./setup-plan";
import { sourceMarkers, type PdfReviewSnapshot } from "./source-contract";

export const shortDate = (value: string) =>
  value.split("-").reverse().join("/");
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
/** Records the confirmation will create, or "" when everything already exists. */
export function creationSummary({ counts: c }: SetupPlan) {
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
  return parts.join(", ");
}
const describe = (p: PdfSetupPerson) =>
  [
    p.entry?.jersey != null ? `camisa ${p.entry.jersey}` : "",
    p.contexts.slice(0, 2).join(", "),
    p.federationRegistration ? `reg. ${p.federationRegistration}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

type Shared = {
  parsed: PdfReviewSnapshot["source"]["parsed"];
  context: PdfSetupContext;
  plan: SetupPlan;
  edits: SetupEdits;
  locked: boolean;
};

export function GameFields({
  plan,
  edits,
  locked,
  patch,
}: Shared & { patch: (change: Partial<SetupEdits>) => void }) {
  return (
    <fieldset disabled={locked}>
      <legend>Jogo</legend>
      <div className="pdf-setup-fields">
        <label className="pdf-setup-wide">
          Jogo no sistema
          <select
            value={plan.game}
            onChange={(e) => patch({ game: e.target.value as GameChoice })}
          >
            <option value="" disabled>
              Escolha
            </option>
            <option value="new">Criar jogo novo</option>
            {plan.games.map((g) => (
              <option key={g.id} value={`game:${g.id}`}>
                Usar o jogo de {g.date ? shortDate(g.date) : "data a definir"}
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
  );
}

export function TeamFields(
  props: Shared & {
    side: 0 | 1;
    lineup: Lineup;
    staff: StaffSnapshot[];
    /** Which parts to ask for: all of them when editing, only the doubts when checking. */
    show: {
      team: boolean;
      bench: boolean;
      lineup: boolean;
      match: (key: string) => boolean;
    };
    onTeam: (side: 0 | 1, change: Partial<SetupEdits>) => void;
    onRow: (key: string, change: { choice?: RowChoice; name?: string }) => void;
    onJersey: ((key: string, jersey: string) => void) | null;
    onLineup: (key: string, change: Partial<LineupRow>) => void;
    onCaptain: (side: 0 | 1, key: string) => void;
    onBench: (side: 0 | 1, bench: Bench) => void;
  },
) {
  const { parsed, context, plan, edits, locked, side, lineup, show } = props,
    row = props.onRow,
    team = parsed.teams[side],
    bench = lineup.staff[side],
    rows = plan.rows.filter(
      (r) => r.side === side && (show.lineup || show.match(r.key)),
    ),
    roster = context.people.filter(
      (p) => p.entry && p.entry.registrationId === plan.registrations[side],
    ),
    staff = (role: "head" | "assistant", selected: string) =>
      props.staff.filter(
        (s) =>
          s.registrationId === plan.registrations[side] &&
          s.role === role &&
          (s.active || s.id === selected),
      );
  const patch = (change: Partial<SetupEdits>) => props.onTeam(side, change);
  if (!show.team && !show.bench && !rows.length) return null;
  const match = (r: SetupPlan["rows"][number]): ReactNode => {
    const label = `Cadastro de ${r.source.name}, camisa ${r.jersey}`,
      others = roster.filter(
        (p) => !r.compatible.some((c) => c.person.id === p.id),
      );
    return (
      <>
        <select
          aria-label={label}
          value={r.choice}
          aria-invalid={r.blocked ? true : undefined}
          aria-describedby={
            r.blocked && r.choice ? `setup-${r.key}` : undefined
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
                  p.entry.registrationId !== plan.registrations[side];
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
                  {p.entry?.jersey != null ? ` · camisa ${p.entry.jersey}` : ""}
                </option>
              ))}
            </optgroup>
          )}
          <option value="new">Criar atleta novo</option>
        </select>
        {r.choice === "new" && (
          <input
            aria-label={`Nome do atleta novo, camisa ${r.jersey} de ${team.name}`}
            value={r.name}
            maxLength={120}
            onChange={(e) => row(r.key, { name: e.target.value })}
          />
        )}
        {r.choice === "new" && r.homonym && (
          <p>Já existe cadastro com este nome. Será criado um homônimo.</p>
        )}
        {!r.choice &&
          r.compatible
            .filter(
              (c) =>
                c.person.sex !== null &&
                (!c.person.entry ||
                  c.person.entry.registrationId === plan.registrations[side]),
            )
            .slice(0, 2)
            .map(({ person: p, score }) => (
              <button
                key={p.id}
                type="button"
                className="secondary"
                onClick={() => row(r.key, { choice: `person:${p.id}` })}
              >
                Usar {p.name} ({Math.round(score * 100)}%)
              </button>
            ))}
        {r.blocked && r.choice && (
          <p id={`setup-${r.key}`} className="pdf-setup-issue">
            {r.blocked}
          </p>
        )}
      </>
    );
  };
  return (
    <fieldset disabled={locked}>
      <legend>{team.name}</legend>
      {show.team && (
        <>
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
                props.onTeam(side, {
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
        </>
      )}
      {show.bench && (
        <div className="pdf-setup-fields">
          <label>
            Técnico
            <select
              aria-label={`Técnico de ${team.name}`}
              value={bench.coach}
              onChange={(e) =>
                props.onBench(side, {
                  coach: e.target.value,
                  assistant: ["unknown", "captain"].includes(e.target.value)
                    ? ""
                    : bench.assistant,
                })
              }
            >
              <option value="unknown">Não informado</option>
              {staff("head", bench.coach).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.person.name}
                </option>
              ))}
              <option value="captain">Sem técnico: capitão assumiu</option>
            </select>
          </label>
          <label>
            Assistente (opcional)
            <select
              aria-label={`Assistente de ${team.name}`}
              value={bench.assistant}
              disabled={["unknown", "captain"].includes(bench.coach)}
              onChange={(e) =>
                props.onBench(side, { ...bench, assistant: e.target.value })
              }
            >
              <option value="">Nenhum</option>
              {staff("assistant", bench.assistant).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.person.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <ol className="pdf-setup-rows">
        {rows.map((r) => {
          const asked = show.match(r.key),
            chosen = r.compatible.find(
              (c) => r.choice === `person:${c.person.id}`,
            ),
            line = lineup.rows[r.key],
            who = `${r.source.name}, camisa ${r.jersey}`,
            played = sourceMarkers(parsed, r.source).participation === "played";
          return (
            <li
              key={rowKey(side, r.index)}
              data-blocked={asked && r.blocked ? "" : undefined}
            >
              <div className="pdf-setup-name">
                <strong>
                  {props.onJersey ? (
                    <input
                      className="pdf-setup-jersey"
                      aria-label={`Camisa de ${r.source.name}`}
                      inputMode="numeric"
                      maxLength={2}
                      value={r.jersey}
                      onChange={(e) =>
                        props.onJersey?.(r.key, e.target.value.trim())
                      }
                    />
                  ) : (
                    <span>#{r.jersey}</span>
                  )}{" "}
                  {r.source.name}
                </strong>
                {asked && (
                  <span>
                    {r.choice === "new"
                      ? "Novo"
                      : chosen
                        ? `${Math.round(chosen.score * 100)}% compatível`
                        : r.choice
                          ? "Escolhido no elenco"
                          : "Conferir"}
                  </span>
                )}
              </div>
              {asked && match(r)}
              {show.lineup && (
                <div className="pdf-setup-lineup">
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Jogou: ${who}`}
                      checked={line.played}
                      // Statistics in the PDF already prove it.
                      disabled={played}
                      onChange={(e) =>
                        props.onLineup(r.key, {
                          played: e.target.checked,
                          ...(!e.target.checked && { starter: false }),
                        })
                      }
                    />
                    Jogou
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Titular: ${who}`}
                      checked={line.starter}
                      onChange={(e) =>
                        props.onLineup(r.key, {
                          starter: e.target.checked,
                          ...(e.target.checked && { played: true }),
                        })
                      }
                    />
                    Titular
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`pdf-captain-${side}`}
                      aria-label={`Capitão: ${who}`}
                      checked={lineup.captains[side] === r.key}
                      onChange={() => props.onCaptain(side, r.key)}
                    />
                    Capitão
                  </label>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </fieldset>
  );
}

import { SearchInput } from "../ui-system/query-controls";
import { useState } from "react";
import type { CompetitionSetup } from "./format";
import type { CompetitionSetupView } from "./setup-contract";
import type { RegulationDefinition } from "./persistence-contract";
import { SetupPicker } from "./setup-picker";
import type { PhasePlan } from "./phases";
import { assignmentTargets } from "./assignment-targets";
import { criteriaLabels } from "./definition-editor";
import {
  createFibaRules,
  createDefaultDefinition,
  hasCustomRules,
} from "./defaults";
const numberValue = (n: number) => (Number.isFinite(n) ? n : "");
const comparisonLabels = {
  league_points_per_game: "Pontos de classificação por jogo",
  difference_per_game: "Saldo médio",
  points_for_per_game: "Pontos marcados médios",
  wins_per_game: "Aproveitamento de vitórias",
  league_points: "Pontos de classificação",
  difference: "Saldo de pontos",
  points_for: "Pontos marcados",
  wins: "Vitórias",
};
type Props = {
  document: CompetitionSetup;
  view: CompetitionSetupView;
  definition: RegulationDefinition;
  plan: PhasePlan;
  change: (f: (d: CompetitionSetup) => void) => void;
  disabled: boolean;
};
export function SetupOptions({
  document: d,
  view,
  definition,
  plan,
  change,
  disabled,
}: Props) {
  const [gameQuery, setGameQuery] = useState(""),
    [gameOffset, setGameOffset] = useState(0),
    names = new Map(view.registrations.map((r) => [r.id, r.name])),
    fold = (v: string) =>
      v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR"),
    games = view.games.filter((g) =>
      fold(
        `${g.number ?? ""} ${names.get(g.homeRegistrationId)} ${names.get(g.awayRegistrationId)}`,
      ).includes(fold(gameQuery)),
    ),
    teamOptions = view.registrations.map((r) => ({
      value: r.id,
      label: r.name,
    })),
    customRules = hasCustomRules({
      ...createDefaultDefinition(),
      occurrenceRules: d.occurrenceRules,
      groupPhases: [
        { phaseId: view.disputeId, name: "Regras", rules: d.rules, groups: [] },
      ],
    }),
    targets = assignmentTargets(definition),
    qualifying = plan.phases.filter((p) => p.outputs.qualified.length),
    compares = plan.phases.some((p) => p.phase.type === "groups"),
    manual =
      !!d.phases?.some((p) => p.manualOrder) ||
      Object.values(d.manualEntrants).some((e) => e.home || e.away),
    pendingGames = view.organizationPendingGameIds.length;
  return (
    <div className="setup-options">
      {(qualifying.length > 0 || definition.series.length > 0) && (
        <details>
          <summary>
            <span>Classificados e cruzamentos manuais</span>{" "}
            <span className="setup-count">
              {manual ? "Manual" : "Automático"}
            </span>
          </summary>
          <p className="setup-hint">
            Para definir quem passa antes do fim dos jogos ou em um empate. A
            escolha permanece até voltar ao automático.
          </p>
          {qualifying.map((p) => {
            const count = p.outputs.qualified.length,
              order = d.phases!.find((v) => v.id === p.phase.id)?.manualOrder,
              setOrder = (value: string[] | undefined) =>
                change((v) => {
                  const phase = v.phases!.find((x) => x.id === p.phase.id)!;
                  if (value) phase.manualOrder = value;
                  else delete phase.manualOrder;
                });
            return (
              <div key={p.phase.id}>
                <label className="setup-check">
                  <input
                    type="checkbox"
                    checked={!!order}
                    disabled={disabled}
                    onChange={(e) =>
                      setOrder(e.target.checked ? [] : undefined)
                    }
                  />
                  Escolher classificados: {p.name}
                </label>
                {order && (
                  <div className="setup-members">
                    {Array.from(
                      { length: Math.min(count, order.length + 1) },
                      (_, i) => (
                        <SetupPicker
                          key={i}
                          label={`Classificado ${i + 1}: ${p.name}`}
                          value={order[i] ?? ""}
                          empty="A definir"
                          options={teamOptions.filter(
                            (o) =>
                              o.value === order[i] || !order.includes(o.value),
                          )}
                          disabled={disabled}
                          onChange={(value) =>
                            setOrder(
                              value
                                ? Object.assign([...order], { [i]: value })
                                : order.filter((_, n) => n !== i),
                            )
                          }
                        />
                      ),
                    )}
                    {order.length < count && (
                      <p className="setup-hint">
                        {order.length} de {count} escolhidos.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {definition.series.map((s) => (
            <details
              key={s.id}
              className="setup-match"
              // Up to the quarterfinals every match is shown at once.
              open={definition.series.length <= 8}
            >
              <summary>{s.name}</summary>
              <div className="setup-fields">
                {(["home", "away"] as const).map((side, i) => (
                  <SetupPicker
                    key={side}
                    label={`${s.name}: equipe ${i + 1}`}
                    value={d.manualEntrants[s.id]?.[side] ?? ""}
                    options={teamOptions}
                    disabled={disabled}
                    onChange={(value) =>
                      change((v) => {
                        v.manualEntrants[s.id] = {
                          home: v.manualEntrants[s.id]?.home ?? null,
                          away: v.manualEntrants[s.id]?.away ?? null,
                          [side]: value || null,
                        };
                      })
                    }
                  />
                ))}
              </div>
            </details>
          ))}
        </details>
      )}
      <details>
        <summary>
          <span>Transferências de atletas</span>{" "}
          <span className="setup-count">
            {d.transfers === "allowed"
              ? "Permitidas"
              : d.transfers === "forbidden"
                ? "Proibidas"
                : "Não definido"}
          </span>
        </summary>
        <label className="setup-field">
          Transferências entre equipes
          <select
            aria-label="Transferências entre equipes"
            value={d.transfers ?? ""}
            disabled={disabled}
            onChange={(e) =>
              change((v) => {
                if (e.target.value === "") delete v.transfers;
                else v.transfers = e.target.value as "allowed" | "forbidden";
              })
            }
          >
            <option value="">Não definido</option>
            <option value="allowed">Permitidas</option>
            <option value="forbidden">Proibidas</option>
          </select>
        </label>
        <p className="setup-hint">
          Sem definição, o atleta não pode trocar de equipe neste campeonato. O
          retorno à mesma equipe é sempre permitido.
        </p>
      </details>
      <details>
        <summary>
          <span>Associação dos jogos</span>{" "}
          <span
            className={pendingGames ? "setup-count pending" : "setup-count"}
          >
            {pendingGames
              ? `${pendingGames} pendente${pendingGames > 1 ? "s" : ""}`
              : "Nenhum pendente"}
          </span>
        </summary>
        <label className="setup-field bb-query-field">
          <span className="bb-query-label">Buscar jogo</span>
          <SearchInput
            placeholder="Buscar jogo…"
            type="search"
            value={gameQuery}
            onChange={(e) => {
              setGameQuery(e.target.value);
              setGameOffset(0);
            }}
          />
        </label>
        {games.slice(gameOffset, gameOffset + 20).map((g) => {
          const a = d.assignments.find((a) => a.gameId === g.id),
            value =
              a?.kind === "series"
                ? `s:${a.seriesId}`
                : a?.kind === "group"
                  ? `g:${a.groupId}`
                  : a?.kind === "unassigned"
                    ? "none"
                    : "";
          return (
            <div key={g.id} className="setup-game-assignment">
              <SetupPicker
                label={`${g.number ? `Jogo ${g.number}: ` : ""}${names.get(g.homeRegistrationId)} × ${names.get(g.awayRegistrationId)}`}
                value={value}
                empty="Associar automaticamente"
                options={[
                  { value: "none", label: "Manter sem associação" },
                  ...targets,
                ]}
                disabled={disabled}
                onChange={(target) =>
                  change((v) => {
                    v.assignments = v.assignments.filter(
                      (a) => a.gameId !== g.id,
                    );
                    if (target === "none")
                      v.assignments.push({ kind: "unassigned", gameId: g.id });
                    else if (target.startsWith("g:"))
                      v.assignments.push({
                        kind: "group",
                        gameId: g.id,
                        groupId: target.slice(2),
                      });
                    else if (target.startsWith("s:")) {
                      const seriesId = target.slice(2),
                        used = new Set(
                          v.assignments.flatMap((a) =>
                            a.kind === "series" && a.seriesId === seriesId
                              ? [a.slot]
                              : [],
                          ),
                        );
                      v.assignments.push({
                        kind: "series",
                        gameId: g.id,
                        seriesId,
                        slot:
                          [1, 2, 3, 4, 5, 6, 7].find((n) => !used.has(n)) ?? 1,
                      });
                    }
                  })
                }
              />
              {a?.kind === "series" && (
                <label className="setup-field">
                  Partida na série
                  <input
                    type="number"
                    required
                    min={1}
                    max={7}
                    value={numberValue(a.slot)}
                    disabled={disabled}
                    onChange={(e) =>
                      change((v) => {
                        const assignment = v.assignments.find(
                          (a) => a.gameId === g.id,
                        );
                        if (assignment?.kind === "series")
                          assignment.slot = e.target.valueAsNumber;
                      })
                    }
                  />
                </label>
              )}
            </div>
          );
        })}
        <div className="setup-inline-actions">
          {gameOffset > 0 && (
            <button
              type="button"
              className="setup-link"
              onClick={() => setGameOffset((i) => Math.max(0, i - 20))}
            >
              Jogos anteriores
            </button>
          )}
          {gameOffset + 20 < games.length && (
            <button
              type="button"
              className="setup-link"
              onClick={() => setGameOffset((i) => i + 20)}
            >
              Próximos jogos
            </button>
          )}
        </div>
      </details>
      {compares && (
        <details>
          <summary>
            <span>Comparação entre grupos</span>
          </summary>
          <p className="setup-hint">
            Usada para ordenar classificados e escolher vagas extras. Médias
            consideram apenas jogos válidos para a classificação.
          </p>
          <ol className="setup-criteria">
            {d.comparison.map((c, i) => (
              <li key={c}>
                <select
                  aria-label={`Critério entre grupos ${i + 1}`}
                  value={c}
                  onChange={(e) =>
                    change((v) => {
                      v.comparison[i] = e.target.value as typeof c;
                    })
                  }
                >
                  {Object.entries(comparisonLabels)
                    .filter(
                      ([value]) =>
                        value === c ||
                        !d.comparison.includes(value as typeof c),
                    )
                    .map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="setup-link"
                  disabled={i === 0 || disabled}
                  aria-label={`Subir ${comparisonLabels[c]}`}
                  onClick={() =>
                    change((v) => {
                      [v.comparison[i - 1], v.comparison[i]] = [
                        v.comparison[i],
                        v.comparison[i - 1],
                      ];
                    })
                  }
                >
                  Subir
                </button>
                <button
                  type="button"
                  className="setup-link"
                  disabled={d.comparison.length === 1 || disabled}
                  aria-label={`Retirar ${comparisonLabels[c]}`}
                  onClick={() =>
                    change((v) => {
                      v.comparison.splice(i, 1);
                    })
                  }
                >
                  Retirar
                </button>
              </li>
            ))}
          </ol>
          <div className="setup-inline-actions">
            <button
              type="button"
              className="setup-link"
              disabled={disabled || d.comparison.length === 8}
              onClick={() =>
                change((v) => {
                  const next = (
                    Object.keys(
                      comparisonLabels,
                    ) as (keyof typeof comparisonLabels)[]
                  ).find((k) => !v.comparison.includes(k));
                  if (next) v.comparison.push(next);
                })
              }
            >
              Adicionar critério
            </button>
          </div>
        </details>
      )}
      <details className="setup-rules">
        <summary>
          <span>Regras de classificação</span>{" "}
          <span className={customRules ? "setup-badge custom" : "setup-badge"}>
            {customRules ? "Personalizadas" : "Padrão FIBA"}
          </span>
        </summary>
        <div className="setup-fields">
          {(["win", "loss"] as const).map((k) => (
            <label key={k} className="setup-field">
              {k === "win" ? "Pontos por vitória" : "Pontos por derrota"}
              <input
                type="number"
                required
                min={-1000000}
                max={1000000}
                value={numberValue(d.rules.points[k])}
                onChange={(e) =>
                  change((v) => {
                    v.rules.points[k] = e.target.valueAsNumber;
                  })
                }
              />
            </label>
          ))}
          {d.occurrenceRules.wo &&
            (["winnerLeaguePoints", "loserLeaguePoints"] as const).map((k) => (
              <label key={k} className="setup-field">
                {k === "winnerLeaguePoints"
                  ? "Pontos por vitória em W.O."
                  : "Pontos por derrota em W.O."}
                <input
                  type="number"
                  required
                  value={numberValue(d.occurrenceRules.wo![k])}
                  onChange={(e) =>
                    change((v) => {
                      if (v.occurrenceRules.wo)
                        v.occurrenceRules.wo[k] = e.target.valueAsNumber;
                    })
                  }
                />
              </label>
            ))}
          {d.occurrenceRules.wo?.score &&
            (["winner", "loser"] as const).map((k) => (
              <label key={k} className="setup-field">
                Placar W.O.: {k === "winner" ? "vencedor" : "perdedor"}
                <input
                  type="number"
                  required
                  min={0}
                  value={numberValue(d.occurrenceRules.wo!.score![k])}
                  onChange={(e) =>
                    change((v) => {
                      if (v.occurrenceRules.wo?.score)
                        v.occurrenceRules.wo.score[k] = e.target.valueAsNumber;
                    })
                  }
                />
              </label>
            ))}
        </div>
        <h5>Ordem dos desempates</h5>
        <ol className="setup-criteria">
          {d.rules.tieBreakers.map((c, i) => (
            <li key={c}>
              <select
                aria-label={`Critério de desempate ${i + 1}`}
                value={c}
                onChange={(e) =>
                  change((v) => {
                    v.rules.tieBreakers[i] = e.target.value as typeof c;
                  })
                }
              >
                {Object.entries(criteriaLabels)
                  .filter(
                    ([value]) =>
                      value === c ||
                      !d.rules.tieBreakers.includes(value as typeof c),
                  )
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                className="setup-link"
                disabled={i === 0 || disabled}
                aria-label={`Subir ${criteriaLabels[c]}`}
                onClick={() =>
                  change((v) => {
                    [v.rules.tieBreakers[i - 1], v.rules.tieBreakers[i]] = [
                      v.rules.tieBreakers[i],
                      v.rules.tieBreakers[i - 1],
                    ];
                  })
                }
              >
                Subir
              </button>
              <button
                type="button"
                className="setup-link"
                disabled={disabled}
                aria-label={`Retirar ${criteriaLabels[c]}`}
                onClick={() =>
                  change((v) => {
                    v.rules.tieBreakers.splice(i, 1);
                  })
                }
              >
                Retirar
              </button>
            </li>
          ))}
        </ol>
        <div className="setup-inline-actions">
          <button
            type="button"
            className="setup-link"
            disabled={disabled || d.rules.tieBreakers.length === 6}
            onClick={() =>
              change((v) => {
                const next = (
                  Object.keys(criteriaLabels) as (keyof typeof criteriaLabels)[]
                ).find((k) => !v.rules.tieBreakers.includes(k));
                if (next) v.rules.tieBreakers.push(next);
              })
            }
          >
            Adicionar desempate
          </button>
          <button
            type="button"
            className="setup-link"
            disabled={disabled}
            onClick={() =>
              change((v) => {
                v.rules = createFibaRules();
                v.occurrenceRules = createDefaultDefinition().occurrenceRules;
              })
            }
          >
            Restaurar regras FIBA
          </button>
        </div>
      </details>
    </div>
  );
}

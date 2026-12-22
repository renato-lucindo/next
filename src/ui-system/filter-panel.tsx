import "./filter-panel.css";
// Painel "Filtros" no modelo de boxscore-statistics-explorer.tsx (base-do-basquete):
// um botão discreto (azul, com contador, quando há filtro) abre campos curtos de
// Jogos, Fase, Equipes, Mínimo de jogos e Condições; os filtros ativos aparecem
// como etiquetas removíveis acima da tabela.
import { useEffect, useRef, useState } from "react";
import type { FilterOperator, PlayerRole } from "../statistics/query-contract";
import {
  MAX_CONDITIONS,
  conditionLimit,
  OPERATOR_LABELS,
  ROLE_LABELS,
  SCOPE_LABELS,
  addCondition,
  clearedFilters,
  countActiveFilters,
  describeActiveFilters,
  type FilterPanelPatch,
  type FilterPanelState,
  type FilterScope,
} from "./filter-panel-model";

export interface FilterMetricOption<M extends string> {
  key: M;
  label: string;
  name: string;
}
interface Props<M extends string> {
  state: FilterPanelState<M>;
  metrics: FilterMetricOption<M>[];
  onChange: (patch: FilterPanelPatch<M>) => void;
}

export function FilterPanel<M extends string>({
  state,
  metrics,
  onChange,
}: Props<M>) {
  const [open, setOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [metric, setMetric] = useState<M | "">("");
  const [operator, setOperator] = useState<FilterOperator>(">=");
  const [value, setValue] = useState("");
  const container = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    valueInput = useRef<HTMLInputElement>(null);
  const count = countActiveFilters(state);
  const chosen = metrics.some((m) => m.key === metric)
    ? (metric as M)
    : metrics[0]?.key;
  const parsed = Number(value.replace(",", "."));
  const limit = conditionLimit(state);
  const canAdd =
    chosen !== undefined &&
    value.trim() !== "" &&
    Number.isFinite(parsed) &&
    (state.conditions.length < limit ||
      state.conditions.some(
        (c) => c.metric === chosen && c.operator === operator,
      ));
  useEffect(() => {
    if (!open) setTeamsOpen(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const teams = state.teams;
  const selectedTeams = new Set(
    teams?.selected ?? teams?.options.map((t) => t.id) ?? [],
  );
  // Todas/Nenhuma disable themselves; keep focus inside the panel on the first team.
  const focusFirstTeam = () =>
    requestAnimationFrame(() =>
      container.current
        ?.querySelector<HTMLInputElement>("input[data-team]")
        ?.focus(),
    );
  const setTeams = (ids: string[]) =>
    teams &&
    onChange({
      teams: {
        ...teams,
        selected: ids.length === teams.options.length ? null : ids,
      },
    });
  return (
    <div
      ref={container}
      className="filter-panel"
      data-source-component="FilterPanel"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget) &&
          // WebKit may focus the enclosing main on clicks inside the panel.
          !e.relatedTarget.contains(e.currentTarget)
        )
          setOpen(false);
      }}
    >
      <button
        id="filter-panel-toggle"
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "filter-panel-popup" : undefined}
        data-active={count > 0}
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 3h12l-4.5 5.5V13l-3-1.5V8.5L2 3z" />
        </svg>
        {`Filtros${count ? ` · ${count}` : ""}`}
      </button>
      {open ? (
        <div
          id="filter-panel-popup"
          className="team-filter-panel filter-panel-popup"
          role="group"
          aria-label="Filtros"
        >
          {state.role !== undefined && (
            <label className="filter-panel-row">
              <span>Jogos</span>
              <select
                value={state.role}
                onChange={(e) =>
                  onChange({ role: e.currentTarget.value as PlayerRole })
                }
              >
                {(Object.keys(ROLE_LABELS) as PlayerRole[]).map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="filter-panel-row">
            <span>Fase</span>
            <select
              value={state.scope}
              onChange={(e) =>
                onChange({ scope: e.currentTarget.value as FilterScope })
              }
            >
              {(Object.keys(SCOPE_LABELS) as FilterScope[]).map((scope) => (
                <option key={scope} value={scope}>
                  {SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </label>
          {teams && (
            <div className="filter-panel-row filter-panel-teams">
              <span id="filter-panel-teams-label">Equipes</span>
              <button
                type="button"
                aria-expanded={teamsOpen}
                aria-controls={
                  teamsOpen ? "filter-panel-teams-list" : undefined
                }
                aria-labelledby="filter-panel-teams-label filter-panel-teams-value"
                onClick={() => setTeamsOpen((v) => !v)}
              >
                <span id="filter-panel-teams-value">
                  {selectedTeams.size} de {teams.options.length}
                </span>
                <span aria-hidden="true">⌄</span>
              </button>
              {teamsOpen && (
                <div
                  id="filter-panel-teams-list"
                  className="filter-panel-team-list"
                >
                  <fieldset className="reference-team-actions">
                    <legend className="sr-only">
                      Ações de seleção de equipes
                    </legend>
                    <button
                      type="button"
                      aria-label="Selecionar todas as equipes"
                      disabled={
                        !teams.options.length || teams.selected === null
                      }
                      onClick={() => {
                        setTeams(teams.options.map((t) => t.id));
                        focusFirstTeam();
                      }}
                    >
                      Todas
                    </button>
                    <button
                      type="button"
                      aria-label="Não selecionar nenhuma equipe"
                      disabled={!teams.options.length || !selectedTeams.size}
                      onClick={() => {
                        setTeams([]);
                        focusFirstTeam();
                      }}
                    >
                      Nenhuma
                    </button>
                  </fieldset>
                  <div className="reference-team-options">
                    {teams.options.map((team) => (
                      <label key={team.id}>
                        <input
                          type="checkbox"
                          data-team={team.id}
                          checked={selectedTeams.has(team.id)}
                          onChange={() => {
                            const next = new Set(selectedTeams);
                            if (next.has(team.id)) next.delete(team.id);
                            else next.add(team.id);
                            setTeams(
                              teams.options
                                .filter((t) => next.has(t.id))
                                .map((t) => t.id),
                            );
                          }}
                        />
                        <span>{team.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {state.minimumGames !== undefined && (
            <label className="filter-panel-row">
              <span>Mínimo de jogos</span>
              <input
                id="filter-panel-minimum"
                type="number"
                inputMode="numeric"
                min={0}
                max={9999}
                step={1}
                value={state.minimumGames || ""}
                // A new minimum needs a free slot among the 5 URL conditions.
                disabled={
                  !state.minimumGames &&
                  state.conditions.length >= MAX_CONDITIONS
                }
                onChange={(e) => {
                  const n = Number(e.currentTarget.value);
                  if (Number.isSafeInteger(n) && n >= 0 && n <= 9999)
                    onChange({ minimumGames: n });
                }}
              />
            </label>
          )}
          <fieldset className="filter-panel-section filter-panel-conditions">
            <legend>
              Condições · {state.conditions.length}/{limit}
            </legend>
            <div className="filter-panel-editor">
              <label className="filter-panel-field">
                <span>Métrica</span>
                <select
                  value={chosen ?? ""}
                  onChange={(e) => setMetric(e.currentTarget.value as M)}
                >
                  {metrics.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} · {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filter-panel-field">
                <span>Condição</span>
                <select
                  value={operator}
                  onChange={(e) =>
                    setOperator(e.currentTarget.value as FilterOperator)
                  }
                >
                  {(Object.keys(OPERATOR_LABELS) as FilterOperator[]).map(
                    (op) => (
                      <option key={op} value={op}>
                        {OPERATOR_LABELS[op]}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <label className="filter-panel-field">
                <span>Valor</span>
                <input
                  ref={valueInput}
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.currentTarget.value)}
                />
              </label>
              <button
                type="button"
                disabled={!canAdd}
                onClick={() => {
                  if (!canAdd || chosen === undefined) return;
                  onChange({
                    conditions: addCondition(
                      state.conditions,
                      { metric: chosen, operator, value: parsed },
                      limit,
                    ),
                  });
                  setValue("");
                  // The button disables itself; keep focus in the editor for the next condition.
                  valueInput.current?.focus();
                }}
              >
                Adicionar
              </button>
            </div>
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}

export function ActiveFilters<M extends string>({
  state,
  metricLabel,
  onChange,
}: {
  state: FilterPanelState<M>;
  metricLabel: (metric: M) => string;
  onChange: (patch: FilterPanelPatch<M>) => void;
}) {
  const chips = describeActiveFilters(state, metricLabel);
  if (!chips.length) return null;
  return (
    <div className="active-filters">
      <ul aria-label="Filtros ativos">
        {chips.map((chip) => (
          <li key={chip.id}>
            {chip.label}
            <button
              type="button"
              aria-label={`Remover filtro ${chip.label}`}
              onClick={() => onChange(chip.clear)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="active-filters-clear"
        aria-label="Limpar todos os filtros"
        onClick={() => onChange(clearedFilters(state))}
      >
        Limpar
      </button>
    </div>
  );
}

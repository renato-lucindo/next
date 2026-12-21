import { columnHasDecimal, formatStatistic } from "../ui-system/metric-layout";
import "../ui-system/query-controls.css";
import { QueryTableLayout } from "../ui-system/query-table-layout";
import { SearchInput } from "../ui-system/query-controls";
import {
  publicPlayerHistoryAccessibleName,
  publicPlayerHistoryName,
} from "../public-ui/player-name";
import { usePublicPosition } from "../public-ui/position";
import { publicDetailLink } from "../public-ui/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { PublicHeader, PublicFooter } from "../public-ui/shell";
import { ActiveFilters, FilterPanel } from "../ui-system/filter-panel";
import type {
  FilterPanelPatch,
  FilterPanelState,
} from "../ui-system/filter-panel-model";
import { ColumnPicker } from "./reference/column-picker";
import { TooltipProvider } from "./reference/tooltip";
import {
  ScoresheetStatisticsTable,
  StatisticsLegend,
  referenceMetric,
} from "./reference/scoresheet-statistics-table";
import { ResourceState } from "./reference/resource-state";
import { api, ApiFailure } from "../competition/api";
import { statisticsPageSchema, type StatisticsPage } from "./page-contract";
import {
  STATISTICS_COLUMN_KEYS,
  STATISTICS_METRICS,
  type StatisticsMetric,
} from "./metrics";
import {
  parseStatisticsQuery,
  serializeStatisticsQuery,
  updateStatisticsQuery,
  STATISTICS_COLUMN_PRESETS,
  SCORESHEET_PLAYER_COLUMNS,
  type StatisticsQuery,
} from "./query-contract";

const metricKeys = STATISTICS_COLUMN_KEYS;
const scoreKeys = SCORESHEET_PLAYER_COLUMNS;
const display = (values: string[]) =>
  values.length === 1 ? values[0] : "var.";
type Row = StatisticsPage["rows"][number];
function Cell({
  value,
  decimalColumn = false,
}: {
  value: Row["metrics"][StatisticsMetric];
  decimalColumn?: boolean;
}) {
  return value.status === "available" ? (
    <>{formatStatistic(value.value, decimalColumn)}</>
  ) : value.status === "insufficient-sample" ? (
    <span className="statistics-insufficient" aria-label="Amostra insuficiente">
      -
    </span>
  ) : (
    <span aria-label="Não informado para este cálculo">—</span>
  );
}
function location() {
  const [id = "", search = ""] = window.location.hash.slice(1).split("?", 2);
  const params = new URLSearchParams(search);
  if (params.get("view") === "boxscore") params.set("dataset", "boxscore");
  if (!params.has("mode")) params.set("mode", "total");
  params.set("pageSize", "100");
  // Mobile starts with all metrics enabled; explicit URLs and saved choices win.
  const query = parseStatisticsQuery(
    params,
    window.matchMedia("(max-width: 600px)").matches ? "all" : "essentials",
  );
  const saved = sessionStorage.getItem("statistics-selected-columns");
  if (!params.has("columns") && saved !== null) {
    query.preset = "custom";
    query.columns = saved
      .split(",")
      .filter((key): key is StatisticsMetric =>
        Object.hasOwn(STATISTICS_METRICS, key),
      );
  }
  return {
    id: z.uuid().safeParse(id).success ? id.toLowerCase() : null,
    query,
  };
}
export function StatisticsPageView() {
  const [route, setRoute] = useState(location),
    [draft, setDraft] = useState(route.query),
    [loadedData, setData] = useState<StatisticsPage | null>(null),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0),
    [share, setShare] = useState(false),
    [comparisonEnabled, setComparisonEnabled] = useState(
      route.query.compare.length > 0,
    ),
    [showTeam, setShowTeam] = useState(() => {
      const saved = sessionStorage.getItem("statistics-team-column");
      return (
        saved === "visible" ||
        (saved === null && !window.matchMedia("(max-width: 600px)").matches)
      );
    });
  // Source capability bounds presentation, including old URL/session preferences.
  // Keep the saved selection intact for disputes that do provide boxscores.
  const scoresheetOnly = loadedData?.hasBoxscore === false;
  const data = useMemo(
    () =>
      loadedData?.hasBoxscore === false
        ? {
            ...loadedData,
            // Apply the desktop order even for mobile's "all" preset.
            columns: scoreKeys.filter((key) =>
              loadedData.columns.includes(key),
            ),
          }
        : loadedData,
    [loadedData],
  );
  const selectedColumns = scoresheetOnly
    ? draft.columns.filter((key) => scoreKeys.includes(key))
    : draft.columns;
  const latestRoute = useRef(route);
  const form = useRef<HTMLFormElement>(null),
    resultHeading = useRef<HTMLHeadingElement>(null),
    focusResult = useRef(false),
    focusTarget = useRef<string | null>(null),
    shareInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const read = () => {
      const next = location();
      if (
        next.id === latestRoute.current.id &&
        serializeStatisticsQuery(next.query).toString() ===
          serializeStatisticsQuery(latestRoute.current.query).toString()
      )
        return;
      latestRoute.current = next;
      setRoute(next);
      setDraft(next.query);
      setShare(false);
    };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  usePublicPosition(!loading && !!data && !error);
  const serialized = serializeStatisticsQuery(route.query).toString();
  useEffect(() => {
    if (!route.id) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setData((current) => (current?.disputeId === route.id ? current : null));
    setError(null);
    setLoading(true);
    void api(
      `/api/public/statistics/${route.id}?${serialized}`,
      statisticsPageSchema,
      undefined,
      controller.signal,
    )
      .then((next) => {
        if (
          controller.signal.aborted ||
          latestRoute.current.id !== route.id ||
          serializeStatisticsQuery(latestRoute.current.query).toString() !==
            serialized
        )
          return;
        const requested = parseStatisticsQuery(new URLSearchParams(serialized));
        if (
          next.disputeId !== route.id ||
          next.mode !== requested.mode ||
          next.scope !== requested.scope ||
          next.dataset !== requested.dataset ||
          next.pageSize !== requested.pageSize ||
          next.compared.some((r) => !requested.compare.includes(r.personId))
        )
          throw new ApiFailure(
            503,
            "A resposta não corresponde à consulta. Tente novamente.",
          );
        setData(next);
        const canonical = serializeStatisticsQuery({
          ...requested,
          page: next.page,
        });
        window.history.replaceState(null, "", `#${route.id}?${canonical}`);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(e);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [route.id, serialized, retry]);
  useLayoutEffect(() => {
    if (!data) return;
    // Network completion does not imply that React has committed the replacement table.
    if (focusTarget.current) {
      const target = focusTarget.current;
      focusTarget.current = null;
      (document.getElementById(target) ?? resultHeading.current)?.focus();
    } else if (focusResult.current) {
      focusResult.current = false;
      resultHeading.current?.focus();
    }
  }, [data]);
  function navigate(next: StatisticsQuery, focus = false, validate = true) {
    if (
      !route.id ||
      (validate && form.current && !form.current.reportValidity())
    )
      return;
    const normalized = parseStatisticsQuery(serializeStatisticsQuery(next));
    focusResult.current = focus;
    // Commit the query before the browser delivers its queued fragment event.
    // A later notification for this same query must not replace an edited draft.
    const nextRoute = { id: route.id, query: normalized };
    latestRoute.current = nextRoute;
    setRoute(nextRoute);
    setDraft(normalized);
    const hash = `#${route.id}?${serializeStatisticsQuery(normalized)}`;
    if (window.location.hash === hash) {
      setRetry((n) => n + 1);
    } else window.location.hash = hash;
  }
  function quickChange(patch: Partial<StatisticsQuery>) {
    navigate(updateStatisticsQuery(draft, patch), false, false);
  }
  function change(patch: Partial<StatisticsQuery>, focus = false) {
    navigate(updateStatisticsQuery(draft, patch), focus);
  }
  useEffect(() => {
    if (draft.search === route.query.search) return;
    const timer = window.setTimeout(
      () => navigate(updateStatisticsQuery(draft, { page: 1 }), false, false),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [draft.search, route.query.search]);
  useEffect(() => {
    const media = window.matchMedia("(max-width:600px)");
    const resize = () => {
      if (sessionStorage.getItem("statistics-team-column") === null)
        setShowTeam(!media.matches);
    };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  function selectColumns(columns: StatisticsMetric[], team = showTeam) {
    setShowTeam(team);
    sessionStorage.setItem(
      "statistics-team-column",
      team ? "visible" : "hidden",
    );
    sessionStorage.setItem("statistics-selected-columns", columns.join(","));
    const sort =
      columns.length > 0 &&
      draft.sort !== "player" &&
      draft.sort !== "team" &&
      !columns.includes(draft.sort)
        ? columns.includes("points")
          ? "points"
          : columns[0]
        : draft.sort;
    quickChange({
      preset: "custom",
      columns,
      sort,
      direction: sort === draft.sort ? draft.direction : "desc",
    });
  }
  function togglePerson(id: string, focusId?: string) {
    const compared = draft.compare.includes(id)
      ? draft.compare.filter((v) => v !== id)
      : [...draft.compare, id];
    if (compared.length <= 2) {
      focusTarget.current = focusId ?? null;
      change({ compare: compared }, !focusId);
    }
  }
  const hasQueryFilters = !!(
    draft.search.trim() ||
    draft.teams !== null ||
    draft.filters.length ||
    draft.scope !== "all" ||
    draft.role !== "all" ||
    draft.dataset !== "all"
  );
  const isMinimum = (f: StatisticsQuery["filters"][number]) =>
    f.metric === "games" && f.operator === ">=";
  const minimumGames = draft.filters.find(isMinimum)?.value ?? 0;
  const panelState: FilterPanelState<StatisticsMetric> = {
    scope: draft.scope,
    ...(data
      ? {
          teams: {
            options: data.teams.map((t) => ({
              id: t.id,
              name: t.names.join(" / "),
            })),
            selected: draft.teams,
          },
        }
      : {}),
    // Only disputes with known starters offer the role; a role already in the URL stays removable.
    ...(data?.hasKnownStarters || draft.role !== "all"
      ? { role: draft.role }
      : {}),
    minimumGames,
    conditions: draft.filters.filter((f) => !isMinimum(f)),
  };
  // J/T is not a condition: "Mínimo de jogos" already filters by games.
  const conditionMetrics = (scoresheetOnly ? scoreKeys : metricKeys)
    .filter((k) => k !== "games")
    .filter((k) => draft.mode !== "per-30" || k !== "minutes")
    .map((key) => ({ key, ...referenceMetric(key) }));
  const hasMinutes =
    draft.mode === "per-30" ||
    !!data?.rows.some((r) => r.metrics.minutes.status === "available");
  function applyFilters(patch: FilterPanelPatch<StatisticsMetric>) {
    const next: Partial<StatisticsQuery> = { page: 1 };
    if (patch.scope) next.scope = patch.scope;
    if (patch.teams)
      next.teams =
        patch.teams.selected === null ||
        patch.teams.selected.length === patch.teams.options.length
          ? null
          : patch.teams.selected;
    if (patch.role) next.role = patch.role;
    if (patch.minimumGames !== undefined || patch.conditions) {
      const minimum = patch.minimumGames ?? minimumGames;
      next.filters = [
        ...(minimum
          ? [
              {
                metric: "games" as const,
                operator: ">=" as const,
                value: minimum,
              },
            ]
          : []),
        ...(patch.conditions ?? panelState.conditions),
      ].slice(0, 5);
    }
    quickChange(next);
  }
  const compareNames = (data?.comparisonSummaries ?? []).map((summary) => ({
    id: summary.personId,
    name: publicPlayerHistoryName(summary.names, summary.nicknames),
    accessibleName: publicPlayerHistoryAccessibleName(
      summary.names,
      summary.nicknames,
    ),
  }));
  return (
    <div className="public-site statistics-public">
      <TooltipProvider>
        <a
          className="skip"
          href="#statistics-content"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("statistics-content")?.focus();
          }}
        >
          Ir para estatísticas
        </a>
        <PublicHeader disputeId={route.id} section="jogadores" />
        <main id="statistics-content" tabIndex={-1} className="wrap">
          <QueryTableLayout>
            <h1 className="sr-only">Estatísticas dos atletas</h1>
            {route.query.dataset === "boxscore" && (
              <p>Esta consulta inclui somente jogos com boxscore publicado.</p>
            )}
            {!route.id ? (
              <p role="alert">Abra as estatísticas a partir de uma disputa.</p>
            ) : (
              <>
                <section
                  className="statistics"
                  aria-label="Estatísticas e filtros"
                >
                  <form
                    className="filters"
                    role="search"
                    aria-label="Filtrar atletas"
                    onSubmit={(e) => {
                      e.preventDefault();
                      quickChange({ search: draft.search, page: 1 });
                    }}
                  >
                    <label
                      className="search-label bb-query-field"
                      htmlFor="search"
                    >
                      <span className="bb-query-label">
                        <span className="local-search-label">
                          Buscar atleta
                        </span>
                      </span>
                      <SearchInput
                        id="search"
                        type="search"
                        aria-label="Buscar atleta ou equipe"
                        placeholder="Nome do atleta"
                        autoComplete="off"
                        maxLength={80}
                        value={draft.search}
                        onChange={(e) =>
                          setDraft({ ...draft, search: e.target.value })
                        }
                      />
                    </label>
                  </form>
                  <div
                    className="statistics-results-block"
                    data-compact-desktop={
                      data?.hasBoxscore === false || undefined
                    }
                  >
                    <div className="table-toolbar">
                      <p role="status" aria-live="polite">
                        {loading
                          ? "Carregando atletas…"
                          : data && !error
                            ? `${data.total} ${data.total === 1 ? "registro por equipe" : "registros por equipe"} · Página ${data.page} de ${data.totalPages}`
                            : ""}
                      </p>
                      {hasQueryFilters && (
                        <button
                          className="clear-button toolbar-clear"
                          type="button"
                          onClick={() =>
                            quickChange({
                              search: "",
                              teams: null,
                              filters: [],
                              scope: "all",
                              role: "all",
                              dataset: "all",
                              page: 1,
                            })
                          }
                        >
                          Limpar filtros
                        </button>
                      )}
                      <div className="table-display-controls">
                        <FilterPanel
                          state={panelState}
                          metrics={conditionMetrics}
                          onChange={applyFilters}
                        />
                        <ColumnPicker
                          options={[
                            { key: "team", label: "Equipe", name: "" },
                            ...[
                              ...new Set([
                                ...scoreKeys,
                                ...(scoresheetOnly ? [] : draft.columns),
                              ]),
                            ].map((key) => ({
                              key,
                              label: referenceMetric(key).label,
                              name: referenceMetric(key).name,
                            })),
                          ]}
                          value={[
                            ...(showTeam ? ["team"] : []),
                            ...selectedColumns,
                          ]}
                          onChange={(keys) =>
                            selectColumns(
                              keys.filter((k): k is StatisticsMetric =>
                                Object.hasOwn(STATISTICS_METRICS, k),
                              ),
                              keys.includes("team"),
                            )
                          }
                        />
                        <fieldset className="mode-control">
                          <legend className="bb-query-label">
                            Arremessos e faltas
                          </legend>
                          <div className="segmented">
                            <button
                              type="button"
                              aria-pressed={draft.mode === "total"}
                              onClick={() =>
                                quickChange({ mode: "total", page: 1 })
                              }
                            >
                              Total
                            </button>
                            <button
                              type="button"
                              aria-pressed={draft.mode === "per-game"}
                              onClick={() =>
                                quickChange({ mode: "per-game", page: 1 })
                              }
                            >
                              Por jogo
                            </button>
                          </div>
                        </fieldset>
                      </div>
                    </div>
                    <ActiveFilters
                      state={panelState}
                      metricLabel={(key) => referenceMetric(key).label}
                      onChange={applyFilters}
                    />
                    <p className="scroll-hint">
                      Deslize a tabela para ver todas as estatísticas{" "}
                      <span aria-hidden="true">↔</span>
                    </p>
                    {loading && !data && (
                      <ResourceState
                        kind="loading"
                        title="Carregando estatísticas"
                        detail="Aguarde um instante."
                      />
                    )}
                    {error ? (
                      <ResourceState
                        kind={
                          error instanceof ApiFailure && error.status === 404
                            ? "empty"
                            : "error"
                        }
                        title={
                          error instanceof ApiFailure && error.status === 404
                            ? "Ainda não há resultados publicados"
                            : "Não foi possível consultar as estatísticas"
                        }
                        detail={
                          error instanceof Error
                            ? error.message
                            : "Tente novamente em alguns instantes."
                        }
                        action={
                          <button
                            type="button"
                            onClick={() => {
                              focusResult.current = true;
                              setRetry((n) => n + 1);
                            }}
                          >
                            Tentar novamente
                          </button>
                        }
                      />
                    ) : null}
                    {data && !error && (
                      <section
                        aria-label="Resultado da consulta"
                        aria-busy={loading}
                      >
                        <h2
                          className="statistics-result-heading"
                          ref={resultHeading}
                          tabIndex={-1}
                        >
                          Participações no contexto
                        </h2>
                        {!data.total ? (
                          <ResourceState
                            kind="empty"
                            title="Nenhum atleta encontrado"
                            detail="Nenhuma participação atende à consulta."
                            action={
                              hasQueryFilters ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    quickChange({
                                      search: "",
                                      teams: null,
                                      filters: [],
                                      scope: "all",
                                      role: "all",
                                      dataset: "all",
                                      page: 1,
                                    });
                                    document.getElementById("search")?.focus();
                                  }}
                                >
                                  Limpar filtros
                                </button>
                              ) : undefined
                            }
                          />
                        ) : (
                          <ScoresheetStatisticsTable
                            data={data}
                            showTeam={showTeam}
                            compare={draft.compare}
                            comparisonEnabled={
                              comparisonEnabled || draft.compare.length > 0
                            }
                            onCompare={togglePerson}
                            onSort={(key) =>
                              quickChange({
                                sort: key,
                                direction:
                                  draft.sort === key &&
                                  draft.direction === "desc"
                                    ? "asc"
                                    : "desc",
                              })
                            }
                          />
                        )}
                        <nav
                          className="statistics-actions"
                          aria-label="Paginação estatística"
                        >
                          <button
                            className="statistics-secondary"
                            disabled={data.page <= 1}
                            onClick={() =>
                              change({ page: data.page - 1 }, true)
                            }
                          >
                            Página anterior
                          </button>
                          <span>
                            {data.page} / {data.totalPages}
                          </span>
                          <button
                            className="statistics-secondary"
                            disabled={data.page >= data.totalPages}
                            onClick={() =>
                              change({ page: data.page + 1 }, true)
                            }
                          >
                            Próxima página
                          </button>
                        </nav>
                        <StatisticsLegend columns={data.columns} />
                        {!!draft.compare.length && (
                          <section aria-label="Comparação de atletas">
                            <h2>Comparação</h2>
                            <p>
                              O resumo considera todas as inscrições do atleta
                              neste recorte. A tabela seguinte preserva cada
                              inscrição.
                            </p>
                            <div
                              className="statistics-scroll"
                              role="region"
                              aria-label="Resumo comparativo rolável"
                              tabIndex={0}
                            >
                              <table aria-label="Resumo comparativo dos atletas">
                                <thead>
                                  <tr>
                                    <th>Métrica</th>
                                    {data.comparisonSummaries.map((s) => (
                                      <th
                                        key={s.personId}
                                        title={s.names.join(" / ")}
                                      >
                                        <span>Resumo: </span>
                                        {publicPlayerHistoryName(
                                          s.names,
                                          s.nicknames,
                                        )}
                                        <small>
                                          {s.registrationIds.length} inscrições
                                          · {s.gamesPlayed} jogos
                                        </small>
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {data.columns.map((key) => (
                                    <tr key={key}>
                                      <th scope="row">
                                        {STATISTICS_METRICS[key].name}
                                      </th>
                                      {data.comparisonSummaries.map((s, i) => {
                                        const state =
                                            data.comparisonStates[key][
                                              i === 0 ? "left" : "right"
                                            ],
                                          cell = s.metrics[key],
                                          description =
                                            state === "better"
                                              ? "Melhor valor"
                                              : state === "worse"
                                                ? "Pior valor"
                                                : state === "equal"
                                                  ? "Mesmo valor"
                                                  : "Sem comparação";
                                        return (
                                          <td
                                            key={s.personId}
                                            className={`statistics-comparison-${state}`}
                                            aria-label={`${description}: ${cell.status === "available" ? formatStatistic(cell.value, columnHasDecimal(data.comparisonSummaries.map((row) => row.metrics[key].value)) || (data.mode === "per-game" && STATISTICS_METRICS[key].normalizable)) : cell.status === "insufficient-sample" ? "-" : "—"}`}
                                          >
                                            <Cell
                                              value={cell}
                                              decimalColumn={
                                                columnHasDecimal(
                                                  data.comparisonSummaries.map(
                                                    (row) =>
                                                      row.metrics[key].value,
                                                  ),
                                                ) ||
                                                (data.mode === "per-game" &&
                                                  STATISTICS_METRICS[key]
                                                    .normalizable)
                                              }
                                            />
                                            <small aria-hidden="true">
                                              {description}
                                            </small>
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <p>
                              Inscrições são exibidas separadamente. ER, FC e GD
                              têm melhor valor quando menores. A ausência não
                              recebe valor nem vence uma comparação.
                            </p>
                            {compareNames.map((comparison) => (
                              <button
                                key={comparison.id}
                                className="statistics-secondary"
                                aria-label={`Remover ${comparison.accessibleName} da comparação`}
                                onClick={() => togglePerson(comparison.id)}
                              >
                                Remover {comparison.name} da comparação
                              </button>
                            ))}
                            {draft.compare.some(
                              (id) =>
                                !data.compared.some((r) => r.personId === id),
                            ) && (
                              <p>
                                Um atleta selecionado não tem participação neste
                                recorte.
                              </p>
                            )}
                            <div
                              className="statistics-scroll"
                              role="region"
                              aria-label="Tabela comparativa rolável"
                              tabIndex={0}
                            >
                              <table>
                                <thead>
                                  <tr>
                                    <th>Atleta</th>
                                    <th>Inscrição</th>
                                    {data.columns.map((key) => (
                                      <th
                                        key={key}
                                        className="bb-metric-column"
                                        title={STATISTICS_METRICS[key].name}
                                      >
                                        {STATISTICS_METRICS[key].label}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {data.compared.map((r) => (
                                    <tr
                                      key={`${r.personId}/${r.registrationId}`}
                                    >
                                      <th
                                        scope="row"
                                        title={r.names.join(" / ")}
                                      >
                                        <a
                                          title={r.names.join(" / ")}
                                          aria-label={publicPlayerHistoryAccessibleName(
                                            r.names,
                                            r.nicknames,
                                          )}
                                          href={publicDetailLink(
                                            `/atleta.html#${r.personId}`,
                                            data.disputeId,
                                          )}
                                        >
                                          {publicPlayerHistoryName(
                                            r.names,
                                            r.nicknames,
                                          )}
                                        </a>
                                      </th>
                                      <td>
                                        <a
                                          href={publicDetailLink(
                                            `/equipe.html#${r.teamId}?disputeId=${data.disputeId}&registrationId=${r.registrationId}`,
                                            data.disputeId,
                                          )}
                                        >
                                          {display(r.registrationNames)}
                                        </a>
                                      </td>
                                      {data.columns.map((key) => (
                                        <td key={key}>
                                          <Cell
                                            value={r.metrics[key]}
                                            decimalColumn={
                                              columnHasDecimal(
                                                data.compared.map(
                                                  (row) =>
                                                    row.metrics[key].value,
                                                ),
                                              ) ||
                                              (data.mode === "per-game" &&
                                                STATISTICS_METRICS[key]
                                                  .normalizable)
                                            }
                                          />
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </section>
                        )}
                      </section>
                    )}
                  </div>
                </section>
              </>
            )}
            {data?.hasBoxscore && (
              <details className="statistics-advanced">
                <summary>Mais opções</summary>
                <form
                  ref={form}
                  className="statistics-controls"
                  onSubmit={(e) => {
                    e.preventDefault();
                    change({ page: 1 }, true);
                  }}
                >
                  <label className="statistics-check">
                    <input
                      type="checkbox"
                      checked={comparisonEnabled || draft.compare.length > 0}
                      onChange={(e) => setComparisonEnabled(e.target.checked)}
                    />
                    Comparar atletas na tabela
                  </label>
                  <div className="statistics-fields">
                    <label className="bb-query-field">
                      <span className="bb-query-label">Modo</span>
                      <select
                        value={draft.mode}
                        onChange={(e) =>
                          change({
                            mode: e.target.value as StatisticsQuery["mode"],
                          })
                        }
                      >
                        <option value="per-game">Por jogo</option>
                        <option value="total">Total</option>
                        {hasMinutes && (
                          <option value="per-30">Por 30 minutos</option>
                        )}
                      </select>
                    </label>
                    <label className="bb-query-field">
                      <span className="bb-query-label">Busca avançada</span>
                      <SearchInput
                        placeholder="Busca avançada…"
                        type="search"
                        maxLength={80}
                        value={draft.search}
                        onChange={(e) =>
                          setDraft({ ...draft, search: e.target.value })
                        }
                      />
                    </label>
                    <label className="bb-query-field">
                      <span className="bb-query-label">Ordenar por</span>
                      <select
                        value={draft.sort}
                        onChange={(e) =>
                          change({
                            sort: e.target.value as StatisticsQuery["sort"],
                          })
                        }
                      >
                        <option value="player">Atleta</option>
                        <option value="team">Inscrição</option>
                        {metricKeys
                          .filter(
                            (k) => draft.mode !== "per-30" || k !== "minutes",
                          )
                          .map((k) => (
                            <option key={k} value={k}>
                              {STATISTICS_METRICS[k].name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="bb-query-field">
                      <span className="bb-query-label">Direção</span>
                      <select
                        value={draft.direction}
                        onChange={(e) =>
                          change({
                            direction: e.target.value as "asc" | "desc",
                          })
                        }
                      >
                        <option value="desc">Decrescente</option>
                        <option value="asc">Crescente</option>
                      </select>
                    </label>
                    <label className="bb-query-field">
                      <span className="bb-query-label">
                        Conjunto de colunas
                      </span>
                      <select
                        value={draft.preset}
                        onChange={(e) => {
                          const preset = e.target
                            .value as StatisticsQuery["preset"];
                          const columns =
                            preset === "custom"
                              ? draft.columns
                              : [...STATISTICS_COLUMN_PRESETS[preset]];
                          sessionStorage.setItem(
                            "statistics-selected-columns",
                            columns.join(","),
                          );
                          change({ preset, columns });
                        }}
                      >
                        <option value="essentials">
                          Essenciais do boxscore
                        </option>
                        <option value="simple">Súmula</option>
                        <option value="all">Todas as colunas</option>
                        <option value="custom">Personalizadas</option>
                      </select>
                    </label>
                  </div>
                  <details>
                    <summary>Personalizar colunas</summary>
                    <fieldset className="statistics-column-options">
                      <legend>Colunas visíveis</legend>
                      {metricKeys.map((key) => (
                        <label key={key}>
                          <input
                            type="checkbox"
                            checked={draft.columns.includes(key)}
                            disabled={
                              key === "minutes" && draft.mode === "per-30"
                            }
                            onChange={(e) =>
                              selectColumns(
                                e.target.checked
                                  ? [...draft.columns, key]
                                  : draft.columns.filter((k) => k !== key),
                              )
                            }
                          />
                          {STATISTICS_METRICS[key].name} (
                          {STATISTICS_METRICS[key].label})
                        </label>
                      ))}
                    </fieldset>
                  </details>
                  {draft.mode === "per-30" && (
                    <p>
                      MIN fica oculta neste modo e volta ao trocar de modo. J,
                      percentuais, GD e saldo em quadra não são escalados.
                    </p>
                  )}
                  <div className="statistics-actions">
                    <button type="submit">Aplicar consulta</button>
                    <button
                      type="button"
                      className="statistics-secondary"
                      onClick={() => {
                        setShare(true);
                        requestAnimationFrame(() => {
                          shareInput.current?.focus();
                          shareInput.current?.select();
                        });
                      }}
                    >
                      Compartilhar consulta
                    </button>
                  </div>
                  {share && (
                    <label className="bb-query-field">
                      <span className="bb-query-label">
                        Endereço desta consulta
                      </span>
                      <SearchInput
                        placeholder="Endereço desta consulta…"
                        ref={shareInput}
                        readOnly
                        value={window.location.href}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </label>
                  )}
                </form>
              </details>
            )}
          </QueryTableLayout>
        </main>
        <PublicFooter />
      </TooltipProvider>
    </div>
  );
}

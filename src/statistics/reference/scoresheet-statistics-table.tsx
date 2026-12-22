import {
  columnHasDecimal,
  metricColumnStyle,
} from "../../ui-system/metric-layout";
import { metricSampleSize } from "./metric-layout";
import {
  publicPlayerHistoryAccessibleName,
  publicPlayerHistoryName,
} from "../../public-ui/player-name";
import { publicDetailLink } from "../../public-ui/navigation";
// Adaptado do ScoresheetStatisticsTable aprovado: mantém estrutura e estilos;
// valores, cobertura e posições são fornecidos pela projeção pública.
import { ScrollableTable } from "./scrollable-table";
import { StatisticsSortHeader } from "./sort-header";
import type { CSSProperties } from "react";
import { STATISTICS_METRICS, type StatisticsMetric } from "../metrics";
import type { StatisticsPage } from "../page-contract";
import type { StatisticsQuery } from "../query-contract";
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const referenceMetric = (key: StatisticsMetric) =>
  key === "foulsCommitted"
    ? { ...STATISTICS_METRICS[key], label: "F" }
    : key === "games"
      ? { ...STATISTICS_METRICS[key], label: "J/T", name: "Jogos/Titular" }
      : STATISTICS_METRICS[key];
/** Filter conditions compare games played only, so they read "J", not "J/T". */
export const conditionMetric = (key: StatisticsMetric) =>
  key === "games" ? STATISTICS_METRICS.games : referenceMetric(key);
type Cell = StatisticsPage["rows"][number]["metrics"][StatisticsMetric];
/** "9/7" when every start is known, "9" when any game's starters are unknown. */
export function formatGamesCell(
  games: Pick<Cell, "status" | "value">,
  started: Pick<Cell, "status" | "value">,
) {
  if (games.status !== "available" || games.value === null) return "—";
  return games.value > 0 &&
    started.status === "available" &&
    started.value !== null
    ? `${number.format(games.value)}/${number.format(started.value)}`
    : number.format(games.value);
}

const playerMetric = referenceMetric;
type Row = StatisticsPage["rows"][number];
export function MetricCell({
  value,
  metric,
  mode,
  forceDecimal = false,
}: {
  value: Row["metrics"][StatisticsMetric];
  metric?: StatisticsMetric;
  mode?: StatisticsPage["mode"];
  forceDecimal?: boolean;
}) {
  if (value.status !== "available")
    return (
      <span
        className="missing"
        role={value.status === "insufficient-sample" ? "img" : undefined}
        aria-label={
          value.status === "insufficient-sample"
            ? "Amostra insuficiente"
            : "Não informado para este cálculo"
        }
      >
        {value.status === "insufficient-sample" ? "-" : "—"}
      </span>
    );
  return (
    <>
      {(forceDecimal ||
      metric === "pointsShare" ||
      metric === "pointsPerGame" ||
      (mode === "per-game" &&
        metric &&
        [
          "twoMade",
          "threeMade",
          "freeMade",
          "foulsCommitted",
          "technicalFouls",
          "unsportsmanlikeFouls",
        ].includes(metric))
        ? decimal
        : number
      ).format(value.value)}
      {metric === "pointsShare" ? "%" : ""}
    </>
  );
}
function gamesColumnStyle(rows: Pick<Row, "metrics">[]) {
  const reserve = rows
    .map((row) => formatGamesCell(row.metrics.games, row.metrics.gamesStarted))
    .reduce(
      (longest, text) => (text.length > longest.length ? text : longest),
      "",
    );
  return {
    "--bb-number-reserve": JSON.stringify(reserve),
    "--bb-reserve-units": reserve.length,
  } as CSSProperties;
}
function SortHeader({
  metric,
  data,
  onSort,
}: {
  metric: StatisticsMetric;
  data: StatisticsPage;
  onSort: (key: StatisticsMetric) => void;
}) {
  return (
    <StatisticsSortHeader
      definition={playerMetric(metric)}
      active={data.sort === metric}
      direction={data.direction}
      onSort={() => onSort(metric)}
      metricKey={metric}
      style={
        metric === "games"
          ? gamesColumnStyle([...data.rows, ...data.compared])
          : metricColumnStyle(
              [...data.rows, ...data.compared].map((row) => ({
                value: row.metrics[metric].value,
                averageDivisor:
                  metric !== "points" &&
                  (STATISTICS_METRICS[metric].normalizable ||
                    ["minutes", "plusMinus"].includes(metric))
                    ? metricSampleSize(row, metric)
                    : undefined,
                totalFactor:
                  data.mode === "per-game" &&
                  metric !== "points" &&
                  (STATISTICS_METRICS[metric].normalizable ||
                    ["minutes", "plusMinus"].includes(metric))
                    ? metricSampleSize(row, metric)
                    : 1,
              })),
              playerMetric(metric).label.includes("%"),
              metric === "pointsShare" || metric === "pointsPerGame",
            )
      }
    />
  );
}
export function ScoresheetStatisticsTable({
  data,
  showTeam,
  onSort,
  compare,
  onCompare,
  comparisonEnabled,
  teamProfile = false,
}: {
  data: StatisticsPage;
  showTeam: boolean;
  onSort: (key: StatisticsMetric) => void;
  compare: StatisticsQuery["compare"];
  onCompare: (id: string, focusId: string) => void;
  comparisonEnabled: boolean;
  teamProfile?: boolean;
}) {
  const decimalColumns = new Set(
    data.columns.filter((key) =>
      columnHasDecimal(
        [...data.rows, ...data.compared].map((row) => row.metrics[key].value),
      ),
    ),
  );
  return (
    <div
      className="reference-explorer statistics-explorer"
      data-source-component="ScoresheetStatisticsTable"
    >
      <ScrollableTable label="Tabela estatística rolável">
        <table
          aria-label="Estatísticas dos atletas"
          className={`statistics-table statistics-table-scoresheet${teamProfile ? " statistics-table-team-profile" : ""}`}
        >
          <caption className="sr-only">
            Estatísticas publicadas. Selecione um cabeçalho para ordenar.
            Legenda ao final da tabela.
          </caption>
          <colgroup>
            <col className="column-position" />
            <col className="column-player" />
            {showTeam && <col className="column-team" />}
            {data.columns.length > 0 && (
              <col span={data.columns.length} className="column-metric" />
            )}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="statistics-position bb-rank">
                Pos
              </th>
              <th scope="col" className="statistics-player">
                Atleta
              </th>
              {showTeam && (
                <th scope="col" className="team-column-header">
                  Equipe
                </th>
              )}
              {data.columns.map((key) => (
                <SortHeader
                  key={key}
                  metric={key}
                  data={data}
                  onSort={onSort}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={`${row.personId}/${row.registrationId}`}>
                <td className="statistics-position bb-rank">
                  {row.rank ?? "—"}
                </td>
                <th
                  scope="row"
                  className="reference-player statistics-player"
                  title={row.names.join(" / ")}
                >
                  <span className="player">
                    {comparisonEnabled && (
                      <input
                        className="reference-compare"
                        id={`compare-${row.personId}-${row.registrationId}`}
                        type="checkbox"
                        aria-label={`Comparar ${row.names.join(" / ")} na inscrição ${row.registrationNames.join(" / ")}`}
                        checked={compare.includes(row.personId)}
                        disabled={
                          compare.length >= 2 && !compare.includes(row.personId)
                        }
                        onChange={(e) =>
                          onCompare(row.personId, e.currentTarget.id)
                        }
                      />
                    )}
                    <span className="player-line">
                      <a
                        className="player-name"
                        title={row.names.join(" / ")}
                        aria-label={
                          teamProfile
                            ? teamPlayerAccessibleName(row)
                            : publicPlayerHistoryAccessibleName(
                                row.names,
                                row.nicknames,
                              )
                        }
                        href={publicDetailLink(
                          `/atleta.html#${row.personId}`,
                          data.disputeId,
                        )}
                      >
                        {publicPlayerHistoryName(row.names, row.nicknames)}
                      </a>{" "}
                      {teamProfile && row.jerseys.length > 0 && (
                        <JerseyTag jerseys={row.jerseys} />
                      )}
                    </span>
                    {!showTeam && !teamProfile && (
                      // Plain text: two stacked links would force a 48px row.
                      <span
                        className="player-team-mobile"
                        title={row.registrationNames.join(" / ")}
                      >
                        <span className="team-label">
                          {row.registrationNames.join(" / ")}
                        </span>{" "}
                        <JerseyTag jerseys={row.jerseys} />
                      </span>
                    )}
                  </span>
                </th>
                {showTeam && (
                  <td className="team-name">
                    <span className="team-cell">
                      <a
                        className="team-label"
                        href={publicDetailLink(
                          `/equipe.html#${row.teamId}?disputeId=${data.disputeId}&registrationId=${row.registrationId}`,
                          data.disputeId,
                        )}
                      >
                        {row.registrationNames.length === 1
                          ? row.registrationNames[0]
                          : "var."}
                      </a>{" "}
                      <JerseyTag jerseys={row.jerseys} />
                    </span>
                  </td>
                )}
                {data.columns.map((key) => (
                  <td
                    key={key}
                    data-public-metric={key}
                    className={
                      data.sort === key
                        ? "bb-metric-value reference-sorted active-column"
                        : "bb-metric-value"
                    }
                    data-leader={
                      data.leaders[key]?.some(
                        (ref) =>
                          ref.personId === row.personId &&
                          ref.registrationId === row.registrationId,
                      ) || undefined
                    }
                  >
                    {key === "games" &&
                    row.metrics.games.status === "available" ? (
                      formatGamesCell(
                        row.metrics.games,
                        row.metrics.gamesStarted,
                      )
                    ) : (
                      <MetricCell
                        metric={key}
                        mode={data.mode}
                        value={row.metrics[key]}
                        forceDecimal={decimalColumns.has(key)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollableTable>
    </div>
  );
}
export function StatisticsLegend({ columns }: { columns: StatisticsMetric[] }) {
  if (!columns.length) return null;
  return (
    <section
      className="table-legend reference-legend"
      aria-labelledby="legend-title"
    >
      <h2 id="legend-title">Legenda</h2>
      <dl>
        {columns.map((key) => (
          <div key={key}>
            <dt>{playerMetric(key).label}</dt>
            <dd>{playerMetric(key).name}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Shirt number(s); beside the team name so the athlete name gets the space. */
function JerseyTag({ jerseys }: { jerseys: string[] }) {
  return (
    <span
      className="player-jersey"
      aria-label={
        jerseys.length
          ? `Camisa ${jerseys.join(" / ")}`
          : "Camisa não informada"
      }
    >
      {jerseys.length ? `#${jerseys.join(" / ")}` : "—"}
    </span>
  );
}

function teamPlayerAccessibleName(row: StatisticsPage["rows"][number]) {
  const display = publicPlayerHistoryName(row.names, row.nicknames);
  const history = publicPlayerHistoryAccessibleName(row.names, row.nicknames);
  const visible = [
    display,
    row.jerseys.map((jersey) => `#${jersey}`).join(" / "),
  ]
    .filter(Boolean)
    .join(" ");
  return history === display ? visible : `${visible}, ${history}`;
}

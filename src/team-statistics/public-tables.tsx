import {
  columnHasDecimal,
  formatStatistic,
  metricColumnStyle,
} from "../ui-system/metric-layout";
import {
  publicPlayerHistoryAccessibleName,
  publicPlayerHistoryName,
} from "../public-ui/player-name";
import { publicDetailLink } from "../public-ui/navigation";
import type { TeamsPage } from "./contract";
import type { TeamDetailPage } from "./detail-contract";
import type { StatisticsMetric } from "../statistics/metrics";
import { teamDetailLink } from "./navigation";
import { TEAM_METRICS, sheetTeamMetric, type TeamMetric } from "./metrics";
import {
  MetricCell,
  referenceMetric,
} from "../statistics/reference/scoresheet-statistics-table";
import { TooltipProvider } from "../statistics/reference/tooltip";
import { StatisticsSortHeader } from "../statistics/reference/sort-header";
import { ScrollableTable } from "../statistics/reference/scrollable-table";
type Detail = Extract<TeamDetailPage, { kind: "confirmed-team-detail-v1" }>;
export const teamNumber = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});
export const teamStamp = (s: string) =>
  new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const date = (s: string | null) =>
  s ? s.split("-").reverse().join("/") : "Data não informada";
export function TeamPager({
  page,
  totalPages,
  total,
  kind,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  kind: "inscrições" | "participantes" | "jogos";
  onChange: (p: number) => void;
}) {
  return (
    <div className="statistics-actions">
      <button
        type="button"
        disabled={page === 1}
        aria-label={`Página anterior de ${kind}`}
        onClick={() => onChange(page - 1)}
      >
        Anterior
      </button>
      <span>
        Página {page} de {totalPages} · {total} {kind}
      </span>
      <button
        type="button"
        disabled={page === totalPages}
        aria-label={`Próxima página de ${kind}`}
        onClick={() => onChange(page + 1)}
      >
        Próxima
      </button>
    </div>
  );
}
export function TeamsTable({
  data: d,
  onPage,
  onSort,
}: {
  data: TeamsPage;
  onPage: (p: number) => void;
  onSort: (key: TeamsPage["query"]["sort"]) => void;
}) {
  const decimalColumns = new Set(
    d.query.columns.filter(
      (metric) =>
        (d.query.mode === "per-game" &&
          metric !== "games" &&
          !metric.endsWith("Percentage")) ||
        columnHasDecimal(d.rows.map((row) => row.statistics[metric].value)),
    ),
  );
  if (!d.total)
    return (
      <p className="statistics-empty">
        Nenhuma inscrição com resultados confirmados neste recorte.
      </p>
    );
  return (
    <>
      <TooltipProvider>
        <div className="public-site statistics-public">
          <div className="reference-explorer team-statistics-explorer">
            <ScrollableTable label="Tabela de equipes">
              <table className="statistics-table">
                <caption className="sr-only">
                  Equipes com resultados confirmados
                </caption>
                <colgroup>
                  {d.scoresheet && <col className="column-position" />}
                  <col className="column-team-identity" />
                  {d.query.columns.length > 0 && (
                    <col
                      span={d.query.columns.length}
                      className="column-metric"
                    />
                  )}
                </colgroup>
                <thead>
                  <tr>
                    {d.scoresheet && (
                      <th
                        scope="col"
                        className="bb-rank"
                        aria-label="Posição no ranking estatístico"
                        title="Posição no ranking estatístico; empates compartilham posição. Selecione uma métrica para ranquear."
                      >
                        Pos
                      </th>
                    )}
                    <StatisticsSortHeader
                      definition={{ label: "Equipe", name: "Nome da equipe" }}
                      metricKey="name"
                      metricAttribute="data-team-metric"
                      active={d.query.sort === "name"}
                      direction={d.query.direction}
                      onSort={() => onSort("name")}
                    />
                    {d.query.columns.map((metric) => (
                      <StatisticsSortHeader
                        key={metric}
                        definition={
                          d.scoresheet
                            ? sheetTeamMetric(metric)
                            : metric === "pointsAgainst" ||
                                metric === "difference"
                              ? TEAM_METRICS[metric]
                              : referenceMetric(metric)
                        }
                        active={d.query.sort === metric}
                        direction={d.query.direction}
                        onSort={() => onSort(metric)}
                        metricKey={metric}
                        style={metricColumnStyle(
                          d.rows.map((row) => ({
                            value: row.statistics[metric].value,
                            averageDivisor: TEAM_METRICS[metric].normalizable
                              ? row.metricCoverage[metric]
                              : undefined,
                            totalFactor:
                              d.query.mode === "per-game" &&
                              TEAM_METRICS[metric].normalizable
                                ? row.metricCoverage[metric]
                                : 1,
                          })),
                          TEAM_METRICS[metric].label.includes("%"),
                        )}
                        metricAttribute="data-team-metric"
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.registrationId}>
                      {d.scoresheet && (
                        <td className="rank bb-rank">{r.rank ?? "—"}</td>
                      )}
                      <th scope="row">
                        <a
                          href={teamDetailLink(
                            d.disputeId,
                            r.teamId,
                            r.registrationId,
                            d.query,
                          )}
                        >
                          {r.name}
                        </a>
                      </th>
                      {d.query.columns.map((metric: TeamMetric) => (
                        <td
                          key={metric}
                          className="bb-metric-value"
                          title={`${TEAM_METRICS[metric].name}. Cobertura: ${r.metricCoverage[metric]} de ${r.gamesPlayed} jogos publicados.`}
                        >
                          <MetricCell
                            value={r.statistics[metric]}
                            metric={
                              metric === "pointsAgainst" ||
                              metric === "difference"
                                ? undefined
                                : metric
                            }
                            mode={d.query.mode}
                            forceDecimal={decimalColumns.has(metric)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
          </div>
        </div>
      </TooltipProvider>
      <TeamPager {...d} kind="inscrições" onChange={onPage} />
    </>
  );
}
export function TeamParticipants({
  data: d,
  onPage,
}: {
  data: Detail;
  onPage: (p: number) => void;
}) {
  if (!d.roster.total)
    return <p>Nenhum participante em jogos publicados neste recorte.</p>;
  const metrics: [StatisticsMetric, string][] = [
    ["points", "PTS"],
    ["foulsCommitted", "FC"],
    ["rebounds", "REB"],
    ["assists", "AST"],
  ];
  return (
    <>
      <p>
        Participantes dos jogos publicados, em ordem de camisa. J conta
        atuações; esta lista não indica o elenco atual.
      </p>
      <div
        className="statistics-scroll"
        role="region"
        aria-label="Tabela de participantes históricos"
        tabIndex={0}
      >
        <table className="team-participants-table">
          <caption>Participantes em jogos publicados</caption>
          <thead>
            <tr>
              {[
                "Camisas",
                "Atleta",
                "Participação",
                "J",
                ...metrics.map(([, v]) => v),
                "Datas de jogos",
              ].map((t) => (
                <th
                  scope="col"
                  key={t}
                  className={t.length <= 4 ? "bb-metric-column" : undefined}
                >
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.roster.items.map((r) => (
              <tr key={r.personId}>
                <td>{r.jerseys.join(" / ")}</td>
                <th scope="row">
                  <a
                    title={r.names.join(" / ")}
                    aria-label={publicPlayerHistoryAccessibleName(
                      r.names,
                      r.nicknames,
                    )}
                    href={publicDetailLink(
                      `/atleta.html#${r.personId}`,
                      d.disputeId,
                    )}
                  >
                    {publicPlayerHistoryName(r.names, r.nicknames)}
                  </a>
                </th>
                <td>
                  {r.playedGames
                    ? `${r.relatedGames} relacionados`
                    : "Não participou"}
                </td>
                <td>{r.playedGames}</td>
                {metrics.map(([key]) => {
                  const c = r.statistics?.metrics[key];
                  return (
                    <td
                      key={key}
                      title={
                        r.statistics
                          ? `Cobertura: ${key === "points" ? r.statistics.coverage.scoringGames : key === "foulsCommitted" ? r.statistics.coverage.foulGames : r.statistics.coverage.advancedGames} partidas com esta métrica.`
                          : undefined
                      }
                    >
                      {c?.status === "available" ? (
                        formatStatistic(
                          c.value,
                          columnHasDecimal(
                            d.roster.items.map(
                              (row) => row.statistics?.metrics[key].value,
                            ),
                          ),
                        )
                      ) : (
                        <span title="Não informado para este cálculo">—</span>
                      )}
                    </td>
                  );
                })}
                <td>
                  {r.firstGameDate
                    ? `${date(r.firstGameDate)} a ${date(r.lastGameDate)}`
                    : "Datas não informadas"}
                  {r.firstGameDate && r.unknownDates && (
                    <small>Há jogos sem data informada.</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        As métricas mantêm a cobertura de cada fonte; valores ausentes não são
        zero. As participações por partida e suas fontes estão nos resultados
        vinculados.
      </p>
      <TeamPager {...d.roster} kind="participantes" onChange={onPage} />
    </>
  );
}
const collectiveLabels = {
  pointsFromTurnovers: "Pontos após erros",
  pointsInPaint: "Pontos no garrafão",
  pointsInPaintMade: "Cestas no garrafão",
  pointsInPaintAttempted: "Tentativas no garrafão",
  secondChancePoints: "Pontos de segunda chance",
  fastBreakPoints: "Pontos de contra-ataque",
  fastBreakPointsFromTurnovers: "Pontos de contra-ataque após erros",
  benchPoints: "Pontos do banco",
  largestLead: "Maior vantagem",
  largestScoringRun: "Maior sequência de pontos",
  pointsPerPossession: "Pontos por posse",
  timeLeadingSeconds: "Tempo à frente (segundos)",
} as const;
export function TeamGames({
  data: d,
  onPage,
}: {
  data: Detail;
  onPage: (p: number) => void;
}) {
  if (!d.games.total) return <p>Nenhum jogo publicado neste recorte.</p>;
  return (
    <>
      <p>
        Ordem da confirmação mais recente. Data, hora e local aparecem quando
        informados; o resultado vinculado abre a versão atual.
      </p>
      <div
        className="statistics-scroll"
        role="region"
        aria-label="Tabela de jogos da inscrição"
        tabIndex={0}
      >
        <table>
          <caption>Jogos da inscrição</caption>
          <thead>
            <tr>
              {[
                "Resultado",
                "Quando e onde",
                "Campeonato e categoria",
                "Coletivos informados",
              ].map((t) => (
                <th key={t} scope="col">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.games.items.map((g) => (
              <tr key={g.gameId}>
                <th scope="row">
                  <a
                    href={publicDetailLink(
                      `/resultado.html#${g.gameId}`,
                      d.disputeId,
                    )}
                  >
                    {g.game.home.name} {g.score.home} × {g.score.away}{" "}
                    {g.game.away.name}
                  </a>
                  <small>
                    <a
                      href={teamDetailLink(
                        d.disputeId,
                        g.game.home.team.id,
                        g.game.home.registrationId,
                      )}
                    >
                      {g.game.home.name}
                    </a>{" "}
                    ·{" "}
                    <a
                      href={teamDetailLink(
                        d.disputeId,
                        g.game.away.team.id,
                        g.game.away.registrationId,
                      )}
                    >
                      {g.game.away.name}
                    </a>
                  </small>
                </th>
                <td>
                  {date(g.game.date)}
                  {g.game.time ? ` · ${g.game.time}` : ""}
                  {g.game.venue ? ` · ${g.game.venue}` : ""}
                </td>
                <td>
                  {g.context.name} · {g.context.year} · {g.context.gender} ·{" "}
                  {g.context.category}
                  {g.context.division ? ` · ${g.context.division}` : ""}
                </td>
                <td>
                  {g.collective ? (
                    <details>
                      <summary>Ver dados desta partida</summary>
                      <p>{g.game[g.side].name} · Estatísticas coletivas</p>
                      <dl>
                        {Object.entries(collectiveLabels).map(([k, label]) => (
                          <div key={k}>
                            <dt>{label}</dt>
                            <dd>
                              {teamNumber.format(
                                g.collective![
                                  k as keyof typeof collectiveLabels
                                ],
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ) : (
                    "Não informados"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TeamPager {...d.games} kind="jogos" onChange={onPage} />
    </>
  );
}

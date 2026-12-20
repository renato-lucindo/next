import "../ui-system/query-controls.css";
import { QueryTableLayout } from "../ui-system/query-table-layout";
import { SearchInput } from "../ui-system/query-controls";
import { safePublicReturn } from "../public-ui/navigation";
import { usePublicPosition } from "../public-ui/position";
import { PublicHeader, PublicFooter } from "../public-ui/shell";
import { usePublicStandings } from "../regulation/public-page";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiFailure } from "../competition/api";
import {
  readTeamRoute,
  serializeTeamRoute,
  teamApiPath,
  teamRouteForResponse,
  teamPublicResponseSchema,
  teamDetailLink,
  type TeamRoute,
  type TeamPublicResponse,
} from "./navigation";
import type { TeamsQuery } from "./query-contract";
import {
  teamsQuerySchema,
  parseTeamsQuery,
  serializeTeamsQuery,
} from "./query-contract";
import {
  TEAM_METRICS,
  TEAM_METRIC_KEYS,
  TEAM_COLUMN_PRESETS,
  SHEET_TEAM_COLUMNS,
  sheetTeamMetric,
  type TeamMetric,
} from "./metrics";
import { ColumnPicker } from "../statistics/reference/column-picker";
import { referenceMetric } from "../statistics/reference/scoresheet-statistics-table";
import type { TeamDetailQuery } from "./detail-query";
import {
  TeamGames,
  TeamParticipants,
  TeamsTable,
  teamNumber,
} from "./public-tables";
const sections = [
  { id: "resumo", label: "Resumo" },
  { id: "participantes", label: "Participantes" },
  { id: "jogos", label: "Jogos" },
] as const;
function initialTeamRoute(kind: "list" | "detail") {
  const route = readTeamRoute(kind, window.location.hash);
  if (route.kind !== "list" || window.location.hash.includes("columns="))
    return route;
  try {
    const stored = sessionStorage.getItem("team-statistics-selected-columns");
    if (stored)
      route.query = teamsQuerySchema.parse({
        ...route.query,
        preset: "custom",
        columns: JSON.parse(stored),
      });
  } catch {
    /* Session preferences cannot prevent public reads. */
  }
  return route;
}
export function TeamsPublicPage({ kind }: { kind: "list" | "detail" }) {
  const [advancedOpen, setAdvancedOpen] = useState(() => {
    try {
      return sessionStorage.getItem("team-advanced-open") === "true";
    } catch {
      return false;
    }
  });
  function toggleAdvanced() {
    const value = !advancedOpen;
    setAdvancedOpen(value);
    try {
      sessionStorage.setItem("team-advanced-open", String(value));
    } catch {
      /* The panel remains usable without session storage. */
    }
  }
  const [route, setRoute] = useState(() => initialTeamRoute(kind)),
    [response, setResponse] = useState<{
      key: string;
      data: TeamPublicResponse;
      route: TeamRoute;
    } | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [sourceMissing, setSourceMissing] = useState(false),
    [retry, setRetry] = useState(0),
    [search, setSearch] = useState(
      route.kind === "list" ? route.query.search : "",
    );
  const heading = useRef<HTMLHeadingElement>(null),
    alert = useRef<HTMLDivElement>(null),
    focus = useRef(false),
    key = serializeTeamRoute(route);
  const data = response?.key === key ? response.data : null,
    current = data ? response!.route : route;
  usePublicPosition(!loading && !!data && !error);
  useEffect(() => {
    const read = () => {
      const next = initialTeamRoute(kind);
      focus.current = true;
      setLoading(true);
      setError("");
      setSearch(next.kind === "list" ? next.query.search : "");
      setRoute(next);
    };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [kind]);
  useEffect(() => {
    if (route.kind === "invalid") {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setSourceMissing(false);
    void api(
      teamApiPath(route),
      teamPublicResponseSchema,
      undefined,
      controller.signal,
    )
      .then((next) => {
        if (controller.signal.aborted) return;
        const canonical = teamRouteForResponse(route, next);
        setResponse({ key, data: next, route: canonical });
        window.history.replaceState(null, "", serializeTeamRoute(canonical));
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) {
          setResponse(null);
          setSourceMissing(e instanceof ApiFailure && e.status === 404);
          setError(
            e instanceof ApiFailure
              ? e.message
              : "Não foi possível confirmar a consulta. Tente novamente.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [route, key, retry]);
  useLayoutEffect(() => {
    const title = heading.current;
    const target = error
      ? alert.current
      : data
        ? title?.classList.contains("sr-only")
          ? title.parentElement
          : title
        : null;
    if (!loading && focus.current && target) {
      focus.current = false;
      target.focus();
    }
  }, [data, loading, error]);
  function navigate(next: TeamRoute) {
    focus.current = true;
    const hash = serializeTeamRoute(next);
    if (window.location.hash === hash) setRetry((n) => n + 1);
    else window.location.hash = hash;
  }
  function listChange(patch: Partial<TeamsQuery>, reset = true) {
    if (patch.columns) {
      try {
        sessionStorage.setItem(
          "team-statistics-selected-columns",
          JSON.stringify(patch.columns),
        );
      } catch {
        /* URL remains the source of truth. */
      }
    }
    if (current.kind === "list")
      navigate({
        ...current,
        query: {
          ...current.query,
          search,
          ...(reset ? { page: 1 } : {}),
          ...patch,
        },
      });
  }
  function detailChange(patch: Partial<TeamDetailQuery>, reset = false) {
    if (current.kind === "detail")
      navigate({
        ...current,
        query: {
          ...current.query,
          ...(reset ? { page: 1, rosterPage: 1 } : {}),
          ...patch,
        },
      });
  }
  const q = current.kind === "invalid" ? null : current.query;
  const confirmed = usePublicStandings(
    current.kind === "list" ? current.disputeId : null,
  );
  const name =
    data?.kind === "confirmed-team-detail-v1"
      ? data.identity.name
      : kind === "list"
        ? "Equipes e inscrições"
        : "Equipe e inscrições";
  const listState =
    current.kind === "detail"
      ? (current.listState ?? {
          ...parseTeamsQuery(new URLSearchParams()),
          mode: current.query.mode,
          scope: current.query.scope,
        })
      : null;
  return (
    <>
      <a
        className="access-skip"
        href="#team-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("team-content")?.focus();
        }}
      >
        Pular para o conteúdo
      </a>
      <PublicHeader
        disputeId={current.kind === "invalid" ? null : current.disputeId}
        section="equipes"
        detail={kind === "detail" ? name : undefined}
      />
      <main
        id="team-content"
        tabIndex={-1}
        className="access-main statistics-page team-public-page"
      >
        <QueryTableLayout>
          <h1 className={current.kind === "list" ? "sr-only" : undefined}>
            {name}
          </h1>
          {current.kind === "list" && confirmed.data && (
            <section aria-label="Equipes confirmadas">
              <h2>Participantes confirmados</h2>
              <ul className="public-results">
                {confirmed.data.registrations
                  .filter((r) =>
                    `${r.name} ${r.team.name}`
                      .normalize("NFD")
                      .replace(/\p{M}/gu, "")
                      .toLocaleLowerCase("pt-BR")
                      .includes(
                        search
                          .normalize("NFD")
                          .replace(/\p{M}/gu, "")
                          .toLocaleLowerCase("pt-BR"),
                      ),
                  )
                  .map((r) => (
                    <li key={r.id}>
                      <strong>{r.name}</strong>
                      <span> · {r.team.name}</span>
                    </li>
                  ))}
              </ul>
              {confirmed.data.games.every(
                (g) => g.state !== "played" && g.state !== "awarded",
              ) && (
                <p>
                  As equipes estão confirmadas. Ainda não há resultados
                  computados no regulamento publicado.
                </p>
              )}
            </section>
          )}
          {current.kind === "invalid" ? (
            <p role="alert">
              Abra a consulta a partir de uma disputa e de uma equipe
              identificadas.
            </p>
          ) : (
            <>
              {current.kind === "detail" && (
                <p>
                  <a
                    href={
                      (safePublicReturn(
                        new URLSearchParams(window.location.search).get(
                          "returnTo",
                        ),
                        current.disputeId,
                      )?.startsWith("/equipes.html#")
                        ? safePublicReturn(
                            new URLSearchParams(window.location.search).get(
                              "returnTo",
                            ),
                            current.disputeId,
                          )
                        : null) ??
                      `/equipes.html#${current.disputeId}?${serializeTeamsQuery(listState!)}`
                    }
                  >
                    Voltar às equipes
                  </a>
                </p>
              )}
              {current.kind === "detail" && current.registrationId && (
                <nav className="team-navigation" aria-label="Seções da equipe">
                  {sections.map((s) => (
                    <a
                      key={s.id}
                      href={serializeTeamRoute({
                        ...current,
                        query: { ...current.query, section: s.id },
                      })}
                      aria-current={
                        current.query.section === s.id ? "page" : undefined
                      }
                    >
                      {s.label}
                    </a>
                  ))}
                </nav>
              )}
              <form
                className="statistics-controls"
                onSubmit={(e) => {
                  e.preventDefault();
                  listChange({ search });
                }}
              >
                <div className="statistics-fields">
                  {current.kind === "list" && (
                    <label className="bb-query-field">
                      <span className="bb-query-label">
                        Buscar equipe ou inscrição
                      </span>
                      <SearchInput
                        placeholder="Buscar equipe ou inscrição…"
                        aria-label="Buscar equipe ou inscrição"
                        maxLength={80}
                        value={search}
                        disabled={loading}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="bb-query-field">
                    <span className="bb-query-label">Modo</span>
                    <select
                      value={q!.mode}
                      disabled={loading}
                      onChange={(e) => {
                        const mode = e.target.value as TeamsQuery["mode"];
                        if (current.kind === "list") listChange({ mode });
                        else detailChange({ mode }, true);
                      }}
                    >
                      <option value="per-game">Por jogo</option>
                      <option value="total">Total</option>
                    </select>
                  </label>
                  <label className="bb-query-field">
                    <span className="bb-query-label">Escopo</span>
                    <select
                      value={q!.scope}
                      disabled={loading}
                      onChange={(e) => {
                        const scope = e.target.value as TeamsQuery["scope"];
                        if (current.kind === "list") listChange({ scope });
                        else detailChange({ scope }, true);
                      }}
                    >
                      <option value="all">Todos os jogos</option>
                      <option value="regular">Fase regular</option>
                      <option value="playoffs">Eliminatórias</option>
                    </select>
                  </label>
                  {current.kind === "list" && (
                    <>
                      <label className="bb-query-field">
                        <span className="bb-query-label">Dados</span>
                        <select
                          value={current.query.dataset}
                          disabled={loading}
                          onChange={(e) =>
                            listChange({
                              dataset: e.target.value as TeamsQuery["dataset"],
                            })
                          }
                        >
                          <option value="all">Todos os resultados</option>
                          <option value="boxscore">
                            Boxscores com estatísticas
                          </option>
                        </select>
                      </label>
                      <details
                        className="team-advanced-controls"
                        open={advancedOpen}
                      >
                        <summary
                          onClick={(e) => {
                            e.preventDefault();
                            toggleAdvanced();
                          }}
                        >
                          Mais opções
                        </summary>
                        <div className="statistics-fields">
                          {" "}
                          <label className="bb-query-field">
                            <span className="bb-query-label">Colunas</span>
                            <select
                              value={current.query.preset}
                              disabled={loading}
                              onChange={(e) => {
                                const preset = e.target
                                  .value as TeamsQuery["preset"];
                                listChange({
                                  preset,
                                  columns: [
                                    ...(data?.kind ===
                                      "confirmed-teams-page-v1" &&
                                    data.scoresheet &&
                                    (preset === "essentials" ||
                                      preset === "custom")
                                      ? SHEET_TEAM_COLUMNS
                                      : TEAM_COLUMN_PRESETS[
                                          preset === "custom"
                                            ? "essentials"
                                            : preset
                                        ]),
                                  ],
                                });
                              }}
                            >
                              <option value="essentials">Essenciais</option>
                              <option value="boxscore">Boxscore</option>
                              <option value="all">Todas as colunas</option>
                              <option value="custom">Personalizadas</option>
                            </select>
                          </label>
                          <label className="bb-query-field">
                            <span className="bb-query-label">Ordenar por</span>
                            <select
                              disabled={loading}
                              value={current.query.sort}
                              onChange={(e) =>
                                listChange({
                                  sort: e.target.value as TeamsQuery["sort"],
                                })
                              }
                            >
                              <option value="name">Inscrição</option>
                              <option value="pointsFor">Pontos a favor</option>
                              {TEAM_METRIC_KEYS.map((key) => (
                                <option key={key} value={key}>
                                  {TEAM_METRICS[key].name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="bb-query-field">
                            <span className="bb-query-label">Direção</span>
                            <select
                              disabled={loading}
                              value={current.query.direction}
                              onChange={(e) =>
                                listChange({
                                  direction: e.target
                                    .value as TeamsQuery["direction"],
                                })
                              }
                            >
                              <option value="asc">Crescente</option>
                              <option value="desc">Decrescente</option>
                            </select>
                          </label>
                        </div>
                      </details>
                    </>
                  )}
                </div>
                {current.kind === "list" && (
                  <>
                    <button type="submit" disabled={loading}>
                      Buscar
                    </button>
                    <div className="public-site statistics-public team-column-control">
                      <ColumnPicker
                        options={TEAM_METRIC_KEYS.map((key) => ({
                          key,
                          ...TEAM_METRICS[key],
                          label:
                            data?.kind === "confirmed-teams-page-v1" &&
                            data.scoresheet
                              ? sheetTeamMetric(key).label
                              : key === "pointsAgainst" || key === "difference"
                                ? TEAM_METRICS[key].label
                                : referenceMetric(key).label,
                        }))}
                        value={current.query.columns}
                        identityNote={
                          data?.kind === "confirmed-teams-page-v1" &&
                          data.scoresheet
                            ? "A equipe inscrita e a posição estatística ficam sempre visíveis."
                            : "A equipe inscrita fica sempre visível."
                        }
                        onChange={(columns) =>
                          listChange(
                            {
                              preset: "custom",
                              columns: columns as TeamMetric[],
                            },
                            false,
                          )
                        }
                      />
                    </div>
                  </>
                )}
              </form>
              {loading ? (
                <p role="status">Consultando resultados confirmados…</p>
              ) : error &&
                sourceMissing &&
                confirmed.data &&
                confirmed.data.games.every(
                  (g) => g.state !== "played" && g.state !== "awarded",
                ) ? (
                <p>Nenhum resultado estatístico publicado nesta disputa.</p>
              ) : error ? (
                <div
                  ref={alert}
                  role="alert"
                  tabIndex={-1}
                  className="access-error"
                >
                  <p>{error}</p>
                  <button
                    onClick={() => {
                      focus.current = true;
                      setRetry((n) => n + 1);
                    }}
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : (
                data && (
                  <>
                    <details className="team-provenance">
                      <summary>Cobertura das fases</summary>
                      <p>
                        Fases na fonte da disputa: {data.coverage.regularGames}{" "}
                        regulares; {data.coverage.playoffGames} eliminatórias;{" "}
                        {data.coverage.unknownGames} sem fase confirmada. Jogos
                        sem fase só entram em Todos.
                      </p>
                    </details>
                    {data.kind === "confirmed-teams-page-v1" ? (
                      <section>
                        <h2 ref={heading} tabIndex={-1}>
                          Equipes com resultados confirmados
                        </h2>
                        <p>
                          Ranking estatístico por inscrição, independente da
                          classificação oficial.
                        </p>
                        <TeamsTable
                          data={data}
                          onPage={(page) => listChange({ page }, false)}
                          onSort={(sort) =>
                            listChange({
                              sort,
                              direction:
                                sort === data.query.sort
                                  ? data.query.direction === "asc"
                                    ? "desc"
                                    : "asc"
                                  : sort === "name" ||
                                      (sort !== "pointsFor" &&
                                        TEAM_METRICS[sort].lowerIsBetter)
                                    ? "asc"
                                    : "desc",
                            })
                          }
                        />
                        <details className="team-table-help">
                          <summary>Siglas, fontes e cobertura</summary>
                          {data.scoresheet && (
                            <p>
                              T inclui atletas e todas as ocorrências C/B
                              técnicas da comissão e banco, sem B2. GD e FR
                              dependem de totais coletivos conferidos na
                              publicação. Histórico sem essa cobertura permanece
                              indisponível. FC já inclui T/U dos atletas; não
                              são somadas novamente. LL% = LLC/LLT × 100; sem
                              tentativas, —.
                            </p>
                          )}
                          <p>
                            {data.scoresheet
                              ? "J conta partidas publicadas. Por jogo divide PTS, 2P, 3P, FC, FR, LLT, LLC, T, U e GD por J; J permanece a contagem de partidas."
                              : "J conta partidas publicadas. PTS é o total oficial e PPJ sua média por jogo, como em Jogadores. Total/Por jogo alterna as demais contagens."}{" "}
                            Percentuais usam a soma de convertidos e tentados,
                            sem média de percentuais.
                          </p>
                          <p>
                            —: fonte coletiva ausente, cobertura incompleta ou
                            percentual sem tentativas. REB/RO/RD, ER e EF
                            dependem de eventos coletivos não atribuídos,
                            ausentes nesta fonte; MIN, +/− e PP% não são somas
                            coletivas. Estatísticas aditivas dos atletas só
                            entram com cobertura integral. Esta consulta não é
                            uma classificação.
                          </p>
                        </details>
                      </section>
                    ) : data.kind === "confirmed-team-selection-v1" ? (
                      <section>
                        <h2 ref={heading} tabIndex={-1}>
                          Escolha a inscrição
                        </h2>
                        <p>
                          Esta equipe possui mais de uma inscrição com
                          resultados publicados. Escolha o contexto que deseja
                          consultar.
                        </p>
                        <ul className="team-selection">
                          {data.registrations.map((r) => (
                            <li key={r.registrationId}>
                              <a
                                href={teamDetailLink(
                                  data.disputeId,
                                  data.teamId,
                                  r.registrationId,
                                  listState,
                                )}
                              >
                                {r.name}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : (
                      <section tabIndex={-1}>
                        <h2 ref={heading} className="sr-only">
                          {
                            sections.find((s) => s.id === data.query.section)
                              ?.label
                          }
                        </h2>
                        {data.query.section === "resumo" && (
                          <>
                            {data.statistics ? (
                              <>
                                <p>
                                  {data.statistics.gamesPlayed} partidas
                                  publicadas
                                </p>
                                <dl className="team-summary">
                                  <div>
                                    <dt>PP · pontos a favor</dt>
                                    <dd>
                                      {teamNumber.format(
                                        data.statistics.metrics.pointsFor,
                                      )}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt>PC · pontos contra</dt>
                                    <dd>
                                      {teamNumber.format(
                                        data.statistics.metrics.pointsAgainst,
                                      )}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt>Saldo</dt>
                                    <dd>
                                      {teamNumber.format(
                                        data.statistics.metrics.difference,
                                      )}
                                    </dd>
                                  </div>
                                </dl>
                              </>
                            ) : (
                              <p>Nenhum jogo publicado neste recorte.</p>
                            )}
                            <p>
                              Os participantes preservam cada ocasião, sem
                              inferir elenco atual. Pontos e médias vêm dos
                              placares oficiais; dados coletivos do PDF estão em
                              cada jogo.
                            </p>
                          </>
                        )}
                        {data.query.section === "participantes" && (
                          <TeamParticipants
                            data={data}
                            onPage={(rosterPage) =>
                              detailChange({ rosterPage })
                            }
                          />
                        )}
                        {data.query.section === "jogos" && (
                          <TeamGames
                            data={data}
                            onPage={(page) => detailChange({ page })}
                          />
                        )}
                      </section>
                    )}
                  </>
                )
              )}
            </>
          )}
        </QueryTableLayout>
      </main>
      <PublicFooter />
    </>
  );
}

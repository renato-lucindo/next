import { useEffect, useRef, useState } from "react";
import { ActionMenu } from "../ui-system/action-menu";
import { Icon } from "../ui-system/components";
import { TeamsWorkspace } from "../teams/screen";
import { GamesWorkspace } from "../games/workspace";
import { PdfSourcesWorkspace } from "../boxscore/workspace";
import { RegulationWorkspace } from "../regulation/workspace";
import { CompetitionSetupWorkspace } from "../regulation/setup-workspace";
import { DisputeCatalog } from "./catalog";
import { flexibleCompetitionEnabled } from "./features";
import { api, ApiFailure, isSessionFailure } from "./api";
import { snapshotSchema, type CompetitionSnapshot } from "./contract";
import {
  disputeAdministrationListSchema,
  type DisputeAdministration,
} from "./administration-contract";
import type { AccessRole } from "../access/provider";
import "./screen.css";
import "./compact.css";

type WorkArea = "teams" | "games" | "pdfs" | "regulation";
const areaPaths: Record<WorkArea, string> = {
  teams: "equipes",
  games: "jogos",
  pdfs: "jogos/pdfs",
  regulation: "regulamento",
};

function setRoute(championship: string, dispute: string, area: WorkArea) {
  const next = `${location.pathname}${location.search}#campeonato/${championship}/${dispute}/${areaPaths[area]}`;
  const unchanged =
    next === location.pathname + location.search + location.hash;
  history.replaceState(unchanged ? history.state : null, "", next);
}

export function CompetitionWorkspace({
  enabled,
  role = "admin",
  guard,
  onSessionLost,
  onOpenChange,
  onLogout,
  leaving = false,
}: {
  enabled: boolean;
  role?: AccessRole;
  guard: { current: () => boolean };
  onSessionLost: () => void;
  /** Tells the shell that a championship is open and shows its own top bar. */
  onOpenChange?: (value: boolean) => void;
  onLogout?: () => void;
  leaving?: boolean;
}) {
  const isAdmin = role === "admin";
  const [competition, setCompetition] = useState<CompetitionSnapshot | null>(
    null,
  );
  const [administration, setAdministration] = useState<DisputeAdministration[]>(
    [],
  );
  const [selected, setSelected] = useState("");
  const [area, setArea] = useState<WorkArea>("games");
  const [opening, setOpening] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const teamsGuard = useRef<() => boolean>(() => true);
  const gamesGuard = useRef<() => boolean>(() => true);
  const pdfGuard = useRef<() => boolean>(() => true);
  const regulationGuard = useRef<() => boolean>(() => true);
  const catalogGuard = useRef<() => boolean>(() => true);
  const heading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const restored = useRef(false);
  const competitionId = competition?.id;
  const contexts =
    competition?.seasons.flatMap((season) =>
      season.disputes.map((dispute) => ({
        ...dispute,
        label: `${season.year} · ${dispute.gender === "feminino" ? "Feminino" : "Masculino"} · ${dispute.category}${dispute.division ? " · " + dispute.division : ""}`,
      })),
    ) ?? [];
  const context = contexts.find((dispute) => dispute.id === selected);

  const regulationLabel = flexibleCompetitionEnabled()
    ? "Formato e classificação"
    : "Regulamento";

  function mayLeave() {
    return (
      catalogGuard.current() &&
      teamsGuard.current() &&
      gamesGuard.current() &&
      pdfGuard.current() &&
      regulationGuard.current()
    );
  }
  useEffect(() => {
    guard.current = mayLeave;
    return () => {
      guard.current = () => true;
    };
  }, [guard]);
  useEffect(() => {
    if (enabled && competitionId) heading.current?.focus();
  }, [enabled, competitionId]);
  useEffect(() => {
    if (enabled && error) errorRef.current?.focus();
  }, [enabled, error]);
  useEffect(() => {
    onOpenChange?.(!!competitionId);
  }, [competitionId, onOpenChange]);

  useEffect(() => {
    if (!enabled || !competitionId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void api(
      "/api/competition-administration/" + competitionId,
      disputeAdministrationListSchema,
      undefined,
      signal,
    )
      .then((value) => {
        if (!signal.aborted) setAdministration(value);
      })
      .catch((failure) => {
        if (!signal.aborted && isSessionFailure(failure)) onSessionLost();
      });
    return () => controller.abort();
  }, [enabled, competitionId, area, onSessionLost]);

  useEffect(() => {
    if (!enabled || restored.current) return;
    restored.current = true;
    const match =
      /^#campeonato\/([0-9a-f-]{36})(?:\/([0-9a-f-]{36}))?(?:\/(equipes|regulamento|jogos(?:\/pdfs)?))?$/i.exec(
        location.hash,
      );
    if (match) {
      const savedArea = (Object.keys(areaPaths) as WorkArea[]).find(
        (key) => areaPaths[key] === match[3],
      );
      const allowedArea =
        !isAdmin && (savedArea === "regulation" || savedArea === "pdfs")
          ? "games"
          : savedArea;
      void openCompetition(match[1], match[2], allowedArea);
    }
  }, [enabled, isAdmin]);

  async function openCompetition(
    id: string,
    dispute?: string,
    targetArea: WorkArea = "games",
  ) {
    if (opening || !mayLeave()) return;
    const resolvedArea =
      !isAdmin && (targetArea === "regulation" || targetArea === "pdfs")
        ? "games"
        : targetArea;
    setOpening(true);
    setError("");
    try {
      const value = await api("/api/competitions/" + id, snapshotSchema);
      const disputes = value.seasons.flatMap((season) => season.disputes);
      const target = dispute
        ? disputes.find((item) => item.id === dispute)
        : disputes[0];
      if (!target) {
        setError(
          "O campeonato selecionado não está mais disponível. Atualize a lista.",
        );
        return;
      }
      const targetId = target.id;
      setAdministration([]);
      setCompetition(value);
      setSelected(targetId);
      setArea(resolvedArea);
      setRoute(value.id, targetId, resolvedArea);
    } catch (failure) {
      if (isSessionFailure(failure)) onSessionLost();
      else
        setError(
          failure instanceof ApiFailure
            ? failure.message
            : "Não foi possível abrir o campeonato.",
        );
    } finally {
      setOpening(false);
    }
  }

  function back() {
    if (!mayLeave()) return;
    setCompetition(null);
    setError("");
    history.replaceState(null, "", location.pathname + location.search);
    onSaved();
  }
  function onSaved() {
    setRefresh((value) => value + 1);
  }
  function changeArea(target: WorkArea) {
    if (!competition || target === area) return;
    if (!isAdmin && (target === "regulation" || target === "pdfs")) return;
    setArea(target);
    setRoute(competition.id, selected, target);
  }

  return (
    <section
      className={`competition-workspace${enabled ? " compact-pilot" : ""}`}
      aria-busy={opening}
    >
      {opening && <p role="status">Abrindo campeonato…</p>}
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="access-error">
          {error}
        </p>
      )}
      <div hidden={!!competition}>
        <DisputeCatalog
          enabled={enabled && !competition}
          role={role}
          refresh={refresh}
          opening={opening}
          open={(id, dispute) => void openCompetition(id, dispute)}
          guard={catalogGuard}
          onSessionLost={onSessionLost}
        />
      </div>
      {competition && context && (
        <>
          <div className="competition-context-header">
            <div className="competition-context-selection">
              <button
                type="button"
                className="competition-back"
                aria-label="Voltar aos campeonatos"
                onClick={back}
              >
                <Icon name="back" />
                <span>Campeonatos</span>
              </button>
              <h2 ref={heading} tabIndex={-1} title={competition.name}>
                {competition.name}
              </h2>
              <label className="competition-destination">
                <span className="bb-query-label">Campeonato atual</span>
                <select
                  aria-label="Campeonato atual"
                  value={selected}
                  onChange={(event) => {
                    if (!mayLeave()) return;
                    setSelected(event.target.value);
                    setRoute(competition.id, event.target.value, area);
                  }}
                >
                  {contexts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              {onLogout && (
                <button
                  type="button"
                  className="competition-exit"
                  disabled={leaving}
                  onClick={onLogout}
                >
                  Sair
                </button>
              )}
            </div>
            <nav className="competition-tabs" aria-label="Áreas do campeonato">
              <button
                type="button"
                className="secondary"
                aria-label="Equipes e elencos"
                aria-current={area === "teams" ? "page" : undefined}
                onClick={() => changeArea("teams")}
              >
                Equipes<span className="competition-tab-rest"> e elencos</span>
              </button>
              <button
                type="button"
                className="secondary"
                aria-current={area === "games" ? "page" : undefined}
                onClick={() => changeArea("games")}
              >
                Jogos
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="secondary"
                  aria-label={regulationLabel}
                  aria-current={area === "regulation" ? "page" : undefined}
                  onClick={() => changeArea("regulation")}
                >
                  {regulationLabel.split(" ")[0]}
                  <span className="competition-tab-rest">
                    {regulationLabel.slice(
                      regulationLabel.split(" ")[0].length,
                    )}
                  </span>
                </button>
              )}
              <ActionMenu
                label="Ver no site"
                actions={[
                  {
                    label: "Estatísticas publicadas",
                    href: `/estatisticas.html#${context.id}?scope=all`,
                  },
                  {
                    label: "Equipes publicadas",
                    href: `/equipes.html#${context.id}?scope=all`,
                  },
                ]}
              >
                <span>
                  <span className="competition-tab-rest">Ver no </span>
                  <span className="competition-site">site</span>
                </span>
              </ActionMenu>
            </nav>
          </div>
          {isAdmin && (
            <div hidden={area !== "regulation"}>
              {flexibleCompetitionEnabled() ? (
                <CompetitionSetupWorkspace
                  key={context.id}
                  disputeId={context.id}
                  enabled={enabled && area === "regulation"}
                  guard={regulationGuard}
                  onSessionLost={onSessionLost}
                  onSaved={onSaved}
                />
              ) : (
                <RegulationWorkspace
                  key={context.id}
                  disputeId={context.id}
                  enabled={enabled && area === "regulation"}
                  guard={regulationGuard}
                  onSessionLost={onSessionLost}
                  onSaved={onSaved}
                />
              )}
            </div>
          )}
          <div hidden={area !== "teams"}>
            <TeamsWorkspace
              key={context.id}
              disputeId={context.id}
              role={role}
              globalsReadOnly={
                administration.find((value) => value.disputeId === context.id)
                  ?.isTest
              }
              gender={context.gender}
              enabled={enabled && area === "teams"}
              guard={teamsGuard}
              onSessionLost={onSessionLost}
              onSaved={onSaved}
            />
          </div>
          {isAdmin && (
            <div hidden={area !== "pdfs"}>
              <PdfSourcesWorkspace
                key={context.id}
                defaultDisputeId={context.id}
                initialContexts={contexts.map((item) => ({
                  id: item.id,
                  gender: item.gender,
                  label: competition.name + " · " + item.label,
                }))}
                enabled={enabled && area === "pdfs"}
                guard={pdfGuard}
                onSessionLost={onSessionLost}
                onSaved={onSaved}
                onBack={() => changeArea("games")}
              />
            </div>
          )}
          <div hidden={area !== "games"}>
            <GamesWorkspace
              key={context.id}
              disputeId={context.id}
              role={role}
              gender={context.gender}
              enabled={enabled && area === "games"}
              guard={gamesGuard}
              onSessionLost={onSessionLost}
              onSaved={onSaved}
              onImportPdfs={() => changeArea("pdfs")}
            />
          </div>
        </>
      )}
    </section>
  );
}

import type { ReactNode } from "react";
import type { CompetitionSetup } from "./format";
import type { RegulationDefinition } from "./persistence-contract";
import { criteriaLabels } from "./definition-editor";
import { extraLabel, seriesFormatLabels } from "./setup-labels";

type Entrant = RegulationDefinition["series"][number]["home"];

/** The whole format at a glance, phase by phase, updated while editing. */
export function SetupSummary({
  document,
  definition,
  teams,
  names,
  warnings,
}: {
  document: CompetitionSetup;
  definition: RegulationDefinition;
  teams: number;
  names: Map<string, string>;
  warnings: string[];
}) {
  const custom = document.mode === "custom",
    rules = definition.groupPhases[0]?.rules ?? document.rules,
    wo = definition.occurrenceRules.wo,
    entrant = (value: Entrant) =>
      value.kind === "qualification_rank"
        ? `${value.position}º`
        : value.kind === "registration"
          ? (names.get(value.registrationId) ?? "Equipe")
          : null;
  // Only the simple format has turns and vacancies in common for every group.
  const turns = document.turns === 1 ? "Turno único" : "Ida e volta",
    vacancies = [
      document.directPerGroup > 0 ? `${document.directPerGroup} por grupo` : "",
      ...document.extras
        .filter((e) => e.count > 0)
        .map((e) =>
          e.count === 1
            ? `melhor ${extraLabel(e.position).replace(/s$/, "")}`
            : `${e.count} melhores ${extraLabel(e.position)}`,
        ),
    ]
      .filter(Boolean)
      .join(" + ");
  return (
    <aside className="setup-summary" aria-label="Resumo do formato">
      <header>
        <h4>Resumo</h4>
        <span>{teams === 1 ? "1 equipe" : `${teams} equipes`}</span>
      </header>
      <ol>
        {definition.groupPhases.map((phase) => {
          const single = phase.groups.length === 1;
          return (
            <Stage
              key={phase.phaseId}
              title={single ? phase.groups[0].name : "Fase de grupos"}
              detail={custom ? "" : turns}
            >
              {!single && (
                <ul className="setup-summary-groups">
                  {phase.groups.map((g) => (
                    <li key={g.id}>
                      {g.name} <span>({g.registrationIds.length})</span>
                    </li>
                  ))}
                </ul>
              )}
              {!custom && document.knockoutSize > 0 && (
                <strong className="setup-seeds">
                  {single
                    ? `${document.knockoutSize} classificados`
                    : `Classificados: ${vacancies || "a definir"}`}
                </strong>
              )}
            </Stage>
          );
        })}
        {definition.knockoutPhases.map((phase) => {
          const series = definition.series.filter(
              (s) => s.phaseId === phase.id,
            ),
            pairings = series.flatMap((s) => {
              const home = entrant(s.home),
                away = entrant(s.away);
              return home || away
                ? [
                    {
                      id: s.id,
                      label: `${home ?? "A definir"} × ${away ?? "A definir"}`,
                    },
                  ]
                : [];
            });
          return (
            <Stage
              key={phase.id}
              title={phase.name}
              detail={series[0] ? seriesFormatLabels[series[0].format] : ""}
            >
              {pairings.length > 0 && (
                <ul className="setup-pairings">
                  {pairings.slice(0, 8).map((p) => (
                    <li key={p.id}>{p.label}</li>
                  ))}
                </ul>
              )}
              {pairings.length > 8 && (
                <small>Mais {pairings.length - 8} confrontos</small>
              )}
            </Stage>
          );
        })}
      </ol>
      {definition.groupPhases.length > 0 && (
        <dl>
          <dt>Pontos</dt>
          <dd>
            Vitória{"\u00a0"}
            {rules.points.win} · Derrota{"\u00a0"}
            {rules.points.loss}
            {wo && ` · W.O.\u00a0${wo.loserLeaguePoints}`}
          </dd>
          {rules.tieBreakers.length > 0 && (
            <>
              <dt>Desempate</dt>
              <dd>
                {criteriaLabels[rules.tieBreakers[0]]}
                {rules.tieBreakers.length > 1 &&
                  ` e mais ${rules.tieBreakers.length - 1}`}
              </dd>
            </>
          )}
        </dl>
      )}
      {warnings.map((warning, i) => (
        <p key={i} className="setup-pending">
          {warning}
        </p>
      ))}
    </aside>
  );
}

function Stage({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <li className="setup-stage">
      <div>
        <h5>{title}</h5>
        <span>{detail}</span>
      </div>
      {children}
    </li>
  );
}

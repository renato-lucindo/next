import type { CompletionView } from "../achievements/completion";

const positionLabel = (position: number) =>
  ({ 1: "Campeão", 2: "Vice" })[position] ?? `${position}º lugar`;
const placementNotes: Record<NonNullable<CompletionView["needs"]>, string> = {
  source_required:
    "O formato do campeonato não define uma única final nem um único grupo.",
  regulation_required: "O formato do campeonato ainda não foi definido.",
  source_missing: "A final não foi encontrada no formato do campeonato.",
  context_changed: "Os resultados mudaram. Feche e abra de novo.",
  group_results: "Faltam resultados no grupo que define as colocações.",
  group_tie:
    "Há empate na classificação. Resolva em Formato e classificação para publicar as colocações.",
  series_pending:
    "Falta o resultado da final ou da disputa de 3º lugar. Confira se os jogos estão associados à fase em Formato e classificação.",
  series_conflict:
    "O confronto que define as colocações tem equipes ou resultados incompatíveis. Confira em Formato e classificação.",
  podium_conflict:
    "A mesma equipe aparece na final e na disputa de 3º lugar. Confira em Formato e classificação.",
};
function scorerNote({
  regularGames,
  uncertainGames,
}: CompletionView["topScorers"]) {
  if (uncertainGames)
    return `Cestinha não calculado: ${uncertainGames} jogo${uncertainGames === 1 ? "" : "s"} sem fase ou sem pontos confirmados.`;
  if (!regularGames)
    return "Cestinha não calculado: sem jogos da fase regular.";
  return "Cestinha não calculado: sem pontos na fase regular.";
}
export const hasAchievements = (view: CompletionView) =>
  view.placements.length > 0 || view.topScorers.athletes.length > 0;

/** The achievements that concluding the championship will publish. */
export function CompletionReview({ view }: { view: CompletionView }) {
  const { points, athletes } = view.topScorers;
  return (
    <>
      {hasAchievements(view) && (
        <dl className="dispute-completion">
          {view.placements.map((p) => (
            <div key={p.position}>
              <dt>{positionLabel(p.position)}</dt>
              <dd>{p.registrations.map((r) => r.name).join(" / ")}</dd>
            </div>
          ))}
          {athletes.length > 0 && (
            <div>
              <dt>{athletes.length > 1 ? "Cestinhas" : "Cestinha"}</dt>
              <dd>
                {athletes.map((a) => (
                  <span key={a.personId}>
                    {a.name} ({a.team})
                  </span>
                ))}
                <small>
                  {points} ponto{points === 1 ? "" : "s"} na fase regular
                </small>
              </dd>
            </div>
          )}
        </dl>
      )}
      {(view.needs || !athletes.length) && (
        <ul className="dispute-completion-notes">
          {view.needs && (
            <li>
              {view.placements.length
                ? "Colocações incompletas"
                : "Colocações não calculadas"}
              : {placementNotes[view.needs]}
            </li>
          )}
          {!athletes.length && <li>{scorerNote(view.topScorers)}</li>}
        </ul>
      )}
    </>
  );
}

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
const leaderLabels: Record<
  Leader["metric"],
  { title: string; one: string; many: string }
> = {
  points: { title: "Cestinha", one: "ponto", many: "pontos" },
  assists: { title: "Assistências", one: "assistência", many: "assistências" },
  rebounds: { title: "Rebotes", one: "rebote", many: "rebotes" },
  blocks: { title: "Tocos", one: "toco", many: "tocos" },
  steals: { title: "Roubos", one: "roubo", many: "roubos" },
};
type Leader = CompletionView["statistics"]["leaders"][number];
const games = (n: number) => `${n} jogo${n === 1 ? "" : "s"}`;
/** Why an award is missing. Championships without a box score need no notice. */
function leaderNotes({ regularGames, unphasedGames, leaders }: Statistics) {
  if (unphasedGames)
    return [
      `Líderes das estatísticas não calculados: ${games(unphasedGames)} sem fase confirmada.`,
    ];
  if (!regularGames)
    return [
      "Líderes das estatísticas não calculados: sem jogos da fase regular.",
    ];
  const boxscore = leaders.filter(
      (l) => l.metric !== "points" && l.measuredGames && l.missingGames,
    ),
    points = leaders.find((l) => l.metric === "points" && !l.athletes.length);
  return [
    ...(points
      ? [
          points.missingGames
            ? `Cestinha não calculado: ${games(points.missingGames)} sem pontos confirmados.`
            : "Cestinha não calculado: sem pontos na fase regular.",
        ]
      : []),
    ...(boxscore.length
      ? [
          `${boxscore.map((l) => leaderLabels[l.metric].title).join(", ")}: líder não calculado, ${games(Math.max(...boxscore.map((l) => l.missingGames)))} da fase regular sem boxscore completo.`,
        ]
      : []),
  ];
}
type Statistics = CompletionView["statistics"];
export const hasAchievements = (view: CompletionView) =>
  view.placements.length > 0 ||
  view.statistics.leaders.some((l) => l.athletes.length);

/** The achievements that concluding the championship will publish. */
export function CompletionReview({ view }: { view: CompletionView }) {
  const leaders = view.statistics.leaders.filter((l) => l.athletes.length),
    notes = leaderNotes(view.statistics);
  return (
    <>
      {hasAchievements(view) && (
        <dl
          className="dispute-completion"
          // Focusable so the keyboard can scroll a long list.
          tabIndex={0}
          aria-label="Conquistas calculadas"
        >
          {view.placements.map((p) => (
            <div key={p.position}>
              <dt>{positionLabel(p.position)}</dt>
              <dd>{p.registrations.map((r) => r.name).join(" / ")}</dd>
            </div>
          ))}
          {leaders.map((l) => (
            <div key={l.metric}>
              <dt>{leaderLabels[l.metric].title}</dt>
              <dd>
                {l.athletes.map((a) => (
                  <span key={a.personId}>
                    {a.name} ({a.team})
                  </span>
                ))}
                <small>
                  {l.value}{" "}
                  {leaderLabels[l.metric][l.value === 1 ? "one" : "many"]} em{" "}
                  {games(l.games ?? 0)}
                </small>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {leaders.length > 0 && (
        <p>
          Estatísticas: total da fase regular, sem as eliminatórias. No empate,
          vence quem jogou menos.
        </p>
      )}
      {(view.needs || notes.length > 0) && (
        <ul className="dispute-completion-notes">
          {view.needs && (
            <li>
              {view.placements.length
                ? "Colocações incompletas"
                : "Colocações não calculadas"}
              : {placementNotes[view.needs]}
            </li>
          )}
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </>
  );
}

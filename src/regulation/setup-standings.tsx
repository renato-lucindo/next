import type { z } from "zod";
import type { RegulationDefinition } from "./persistence-contract";
import type { regulationProjectionSchema } from "./view-contract";
import { criteriaLabels } from "./definition-editor";
import { basketAverage } from "./standings-metrics";

type Projection = z.infer<typeof regulationProjectionSchema>;

const columns = [
  ["Pos.", "Posição"],
  ["Equipe", "Equipe"],
  ["PTS", "Pontos de classificação"],
  ["J", "Jogos"],
  ["V", "Vitórias"],
  ["D", "Derrotas"],
  ["Saldo", "Saldo de pontos"],
  ["AVG", "Average"],
] as const;

/** Current standings of the saved format: one compact table per group. */
export function SetupStandings({
  value,
  definition,
  names,
}: {
  value: Projection;
  definition: RegulationDefinition;
  names: Map<string, string>;
}) {
  const team = (id: string | null) =>
    id ? (names.get(id) ?? "Inscrição selecionada") : "A definir";
  // In the order of the format, not of the calculation.
  const series = definition.series.flatMap((s) => {
    const item = value.series.find((v) => v.id === s.id);
    return item ? [{ ...item, name: s.name || "Confronto" }] : [];
  });
  const known = series.filter(
    (s) =>
      s.home.registrationId ||
      s.away.registrationId ||
      s.status === "conflict" ||
      s.result?.winnerRegistrationId,
  );
  const order = definition.groupPhases.map((p) => p.phaseId),
    phases = [...value.groupPhases].sort(
      (a, b) => order.indexOf(a.phaseId) - order.indexOf(b.phaseId),
    );
  return (
    <>
      {phases.map((phase) => {
        const config = definition.groupPhases.find(
          (p) => p.phaseId === phase.phaseId,
        );
        // Groups of a later phase appear once their teams are known.
        const groups = phase.groups.filter(
          (g) => g.standings.rows.length || value.groupPhases.length === 1,
        );
        if (!groups.length) return null;
        return (
          <div key={phase.phaseId} className="setup-standings-groups">
            {groups.map((group) => {
              const own =
                  config?.groups.find((g) => g.id === group.groupId)?.name ||
                  "Grupo",
                name =
                  value.groupPhases.length > 1 &&
                  config?.name &&
                  config.name !== own
                    ? `${config.name} · ${own}`
                    : own;
              const { rows, status, tieSteps } = group.standings;
              const awarded = rows.reduce((n, r) => n + r.awardedGames, 0);
              const notes = [
                status === "empty" ? "Sem resultados neste grupo." : null,
                group.pendingGameIds.length
                  ? `${group.pendingGameIds.length} jogo(s) aguardando resultado ou revisão.`
                  : null,
                group.excludedGameIds.length
                  ? `${group.excludedGameIds.length} jogo(s) fora da classificação.`
                  : null,
                awarded
                  ? "J inclui jogos decididos por W.O. ou decisão."
                  : null,
              ].filter(Boolean);
              return (
                <section key={group.groupId} aria-label={name}>
                  <h5>{name}</h5>
                  {rows.length > 0 && (
                    <div
                      className="setup-standings-scroll"
                      role="region"
                      aria-label={`Classificação: ${name}`}
                      tabIndex={0}
                    >
                      <table>
                        <thead>
                          <tr>
                            {columns.map(([short, long]) => (
                              <th key={short} scope="col" aria-label={long}>
                                {short}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => (
                            <tr key={r.registrationId}>
                              <td>
                                {r.position ?? "—"}
                                {r.tied && r.position !== null && (
                                  <small> empate</small>
                                )}
                              </td>
                              <th scope="row">{team(r.registrationId)}</th>
                              <td>{r.leaguePoints}</td>
                              <td>{r.games}</td>
                              <td>{r.wins}</td>
                              <td>{r.losses}</td>
                              <td>{r.difference ?? "—"}</td>
                              <td>
                                {basketAverage(r.pointsFor, r.pointsAgainst)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {notes.length > 0 && (
                    <p className="setup-hint">{notes.join(" ")}</p>
                  )}
                  {tieSteps.length > 0 && (
                    <details>
                      <summary>Critérios de desempate aplicados</summary>
                      <ol>
                        {tieSteps.map((step, i) => (
                          <li key={i}>
                            {criteriaLabels[step.criterion]}:{" "}
                            {step.values
                              .map(
                                (v) =>
                                  `${team(v.registrationId)}: ${v.value ?? "não informado"}`,
                              )
                              .join("; ")}
                            {step.blocked &&
                              ". Falta placar para resolver este empate."}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </section>
              );
            })}
          </div>
        );
      })}
      {known.length > 0 && (
        <ul className="setup-standings-series" aria-label="Eliminatórias">
          {known.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong>
              <span>
                {team(s.home.registrationId)} × {team(s.away.registrationId)}
              </span>
              <span className="setup-hint">
                {s.status === "conflict"
                  ? "Conflito: confira as equipes e os jogos associados."
                  : s.result?.winnerRegistrationId
                    ? `Vencedor: ${team(s.result.winnerRegistrationId)}`
                    : s.result?.needs === "score_or_decision"
                      ? "Falta placar ou decisão."
                      : s.status === "tied"
                        ? "Empate no agregado: decisão pendente."
                        : "Aguardando resultado"}
                {s.result?.totals &&
                  ` · Pontos somados: ${s.result.totals.homePoints} × ${s.result.totals.awayPoints}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {series.length > known.length && (
        <p className="setup-hint">
          {known.length
            ? "Os demais confrontos das eliminatórias ainda não têm equipes definidas."
            : "As equipes das eliminatórias aparecem aqui quando forem definidas."}
        </p>
      )}
      {!value.groupPhases.length && !value.series.length && (
        <p className="setup-hint">Nenhuma fase ou confronto configurado.</p>
      )}
    </>
  );
}

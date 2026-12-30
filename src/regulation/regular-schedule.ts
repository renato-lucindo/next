type Opponents = {
  homeRegistrationId: string;
  awayRegistrationId: string;
  stageKind?: "round_robin" | "knockout";
};
type ExistingGame = Opponents & { id?: string; round?: number | null };
export type ScheduleGroup = {
  /** Order of the phase: teams may meet again in a later one. */
  phase: number;
  registrationIds: string[];
  turns: 1 | 2;
  /** Games already placed in this group. */
  gameIds: string[];
};
export type RegularPairing = Opponents & { round: number; groupIndex: number };

/**
 * Preview only: existing games are never changed by schedule generation.
 * Rounds already used by a team in existing regular-season games are treated
 * as occupied, so no team gets two games in the same round. A generated game
 * whose round is taken moves to the first round of its turn that is free for
 * both teams (or a later one, if the turn has no free round left).
 */
export function generateRegularSchedule({
  groups,
  games,
}: {
  groups: ScheduleGroup[];
  games: ExistingGame[];
}): RegularPairing[] {
  if (
    groups.some(
      (g) => new Set(g.registrationIds).size !== g.registrationIds.length,
    )
  )
    throw Error("Há equipe repetida em um grupo. Confira o formato.");
  if (!groups.some((g) => g.registrationIds.length > 1))
    throw Error("Nenhum grupo tem equipes definidas ainda.");
  if (
    groups.reduce(
      (sum, { registrationIds: { length }, turns }) =>
        sum + ((length * (length - 1)) / 2) * turns,
      0,
    ) > 10000
  )
    throw Error(
      "O formato excede o limite de 10000 jogos. Reduza a quantidade ou organize mais grupos.",
    );
  const key = (a: string, b: string) => [a, b].sort().join(":"),
    occupied = new Map<string, Set<number>>();
  const busy = (team: string) => {
    let rounds = occupied.get(team);
    if (!rounds) occupied.set(team, (rounds = new Set()));
    return rounds;
  };
  const free = (a: string, b: string, round: number) =>
    !busy(a).has(round) && !busy(b).has(round);
  for (const game of games) {
    if (game.stageKind === "knockout") continue;
    if (game.round != null) {
      busy(game.homeRegistrationId).add(game.round);
      busy(game.awayRegistrationId).add(game.round);
    }
  }
  const placed = new Map(
      groups.flatMap((g, i) => g.gameIds.map((id) => [id, i] as const)),
    ),
    result: RegularPairing[] = [];
  groups.forEach((group, groupIndex) => {
    if (group.registrationIds.length < 2) return;
    // Games of other groups do not count here, even between the same teams.
    const existing = new Map<string, Opponents[]>();
    let start = 0;
    for (const game of games) {
      if (game.stageKind === "knockout") continue;
      const owner = game.id === undefined ? undefined : placed.get(game.id);
      if (owner !== undefined && owner !== groupIndex) {
        // A later phase begins after the rounds of the previous ones.
        if (groups[owner].phase < group.phase)
          start = Math.max(start, game.round ?? 0);
        continue;
      }
      const id = key(game.homeRegistrationId, game.awayRegistrationId);
      existing.set(id, [...(existing.get(id) ?? []), game]);
    }
    const wheel: (string | null)[] = [...group.registrationIds];
    if (wheel.length % 2) wheel.push(null);
    const rounds = wheel.length - 1,
      first: RegularPairing[] = [];
    for (let round = 1; round <= rounds; round++) {
      for (let i = 0; i < wheel.length / 2; i++) {
        const a = wheel[i],
          b = wheel[wheel.length - 1 - i];
        if (a && b)
          first.push({
            homeRegistrationId: round % 2 ? a : b,
            awayRegistrationId: round % 2 ? b : a,
            round,
            groupIndex,
          });
      }
      wheel.splice(1, 0, wheel.pop()!);
    }
    for (let turn = 0; turn < group.turns; turn++) {
      for (const game of first) {
        const prior =
          existing.get(key(game.homeRegistrationId, game.awayRegistrationId)) ??
          [];
        if (prior.length > turn) continue;
        const source = turn && prior[0] ? prior[0] : game,
          home = turn ? source.awayRegistrationId : source.homeRegistrationId,
          away = turn ? source.homeRegistrationId : source.awayRegistrationId;
        let round = start + game.round + turn * rounds;
        if (!free(home, away, round)) {
          round = start + turn * rounds + 1;
          while (!free(home, away, round)) round++;
        }
        busy(home).add(round);
        busy(away).add(round);
        result.push({
          ...game,
          homeRegistrationId: home,
          awayRegistrationId: away,
          round,
        });
      }
    }
  });
  return result
    .map((game, index) => ({ game, index }))
    .sort(
      (a, b) =>
        a.game.groupIndex - b.game.groupIndex ||
        a.game.round - b.game.round ||
        a.index - b.index,
    )
    .map(({ game }) => game);
}

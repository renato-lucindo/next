import { z } from "zod";
import { publishedRegistrationLabels } from "../public-ui/registration-labels";
import { publicResultSchema } from "../publication/pdf-contract";
import { normalizeParsedConfirmedGame } from "./confirmed-facts";
import { aggregationOptionsSchema } from "./aggregate";
import {
  applyCurrentPublicIdentities,
  publicPlayerIdentitiesSchema,
} from "./public-identity";
import {
  scopesForStageKind,
  type BoxscoreGameScope,
} from "../../especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/modulos/source/app/modules/statistics/boxscore-statistics-contract";
const uuid = z.uuid().transform((v) => v.toLowerCase());
export const statisticsSourceSchema = z
  .object({
    kind: z.literal("confirmed-statistics-v1"),
    disputeId: uuid,
    version: z.number().int().min(1).max(2147483647),
    confirmedAt: z.iso.datetime({ offset: true }),
    minimumSeconds: aggregationOptionsSchema.shape.minimumSeconds,
    games: z
      .array(
        z
          .object({
            snapshot: publicResultSchema,
            phase: z.enum(["round_robin", "knockout"]).nullable(),
          })
          .strict(),
      )
      .max(10000),
    identities: publicPlayerIdentitiesSchema.optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const ids = new Set<string>(),
      first = s.games[0]?.snapshot;
    for (const { snapshot: g } of s.games) {
      const id = g.id.toLowerCase();
      if (
        ids.has(id) ||
        g.disputeId.toLowerCase() !== s.disputeId ||
        (first &&
          (g.context.championshipId.toLowerCase() !==
            first.context.championshipId.toLowerCase() ||
            g.context.seasonId.toLowerCase() !==
              first.context.seasonId.toLowerCase()))
      )
        ctx.addIssue({
          code: "custom",
          message: "Fonte estatística repete jogo ou mistura contextos.",
        });
      ids.add(id);
    }
  });
export type StatisticsSource = z.infer<typeof statisticsSourceSchema>;

/** Metadata and snapshots must have been frozen together by the authoritative writer. */
export function selectStatisticsFacts(
  input: unknown,
  scope: BoxscoreGameScope,
  dataset: "all" | "boxscore" = "all",
) {
  const source = statisticsSourceSchema.parse(input);
  z.enum(["regular", "playoffs", "all"]).parse(scope);
  z.enum(["all", "boxscore"]).parse(dataset);
  // Validate/normalize every publication, including games outside the selected scope.
  const normalized = source.games.map(({ snapshot, phase }) => ({
    phase,
    boxscore: snapshot.source.kind === "pdf",
    facts: normalizeParsedConfirmedGame(snapshot).map((fact) => {
      // Public leaderboard fields are projected from the same published game.
      // Career snapshots keep their historical SQL-compatible shape.
      const player =
        "origins" in snapshot.facts
          ? null
          : snapshot.facts.players.find(
              (p) => p.person.id === fact.person.id && p.side === fact.side,
            );
      return {
        ...fact,
        phase,
        teamPoints: snapshot.facts.teams[fact.side].points,
        technicalFouls: player
          ? player.played
            ? player.technical
            : null
          : null,
        unsportsmanlikeFouls: player
          ? player.played
            ? player.unsportsmanlike
            : null
          : null,
      };
    }),
  }));
  // Corrected public names and nicknames replace earlier spellings for this identity,
  // including when the selected phase/dataset contains only older games.
  applyCurrentPublicIdentities(
    normalized.flatMap((g) => g.facts),
    source.identities,
  );
  const eligible = normalized.filter((g) => dataset === "all" || g.boxscore);
  return {
    disputeId: source.disputeId,
    version: source.version,
    confirmedAt: source.confirmedAt,
    minimumSeconds: source.minimumSeconds,
    hasBoxscore: normalized.some((g) => g.boxscore),
    registrationLabels: publishedRegistrationLabels(source.games),
    coverage: {
      regularGames: eligible.filter((g) => g.phase === "round_robin").length,
      playoffGames: eligible.filter((g) => g.phase === "knockout").length,
      unclassifiedGames: eligible.filter((g) => g.phase === null).length,
    },
    facts: eligible
      .filter((g) => scopesForStageKind(g.phase).includes(scope))
      .flatMap((g) => g.facts),
  };
}

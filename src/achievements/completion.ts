import { z } from "zod";
import type { RegulationDefinition } from "../regulation/persistence-contract";
import {
  placementGroupsSchema,
  placementSuggestionSchema,
  type PlacementSource,
} from "./contract";

const uuid = z.uuid().transform((v) => v.toLowerCase()),
  revision = z.number().int().min(0).max(2147483646),
  fingerprint = z.string().regex(/^[a-f0-9]{64}$/u);
export const leaderMetrics = [
  "points",
  "assists",
  "rebounds",
  "blocks",
  "steals",
] as const;
const metric = z.enum(leaderMetrics);
const leaderSchema = z
  .object({
    metric,
    /** Regular-season games with and without this number for who played. */
    measuredGames: revision,
    missingGames: revision,
    value: z.number().int().min(1).nullable(),
    /** Regular-season games of the winners: fewer games break a tie. */
    games: z.number().int().min(1).nullable(),
    athletes: z
      .array(
        z
          .object({
            personId: uuid,
            name: z.string().min(1),
            nickname: z.string().nullable(),
            team: z.string(),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict()
  .refine(
    (v) =>
      (v.value === null) === (v.athletes.length === 0) &&
      (v.value === null) === (v.games === null),
  );
const statisticsSchema = z
  .object({
    regularGames: revision,
    unphasedGames: revision,
    leaders: z
      .array(leaderSchema)
      .length(leaderMetrics.length)
      .refine((v) => v.every((l, i) => l.metric === leaderMetrics[i])),
  })
  .strict();
export const completionSourceSchema = z
  .object({
    disputeId: uuid,
    setupVersion: revision,
    statistics: statisticsSchema,
  })
  .strict();
/** What the administrator checks before concluding the championship. */
export const completionViewSchema = z
  .object({
    disputeId: uuid,
    contextFingerprint: fingerprint,
    setupVersion: revision,
    placements: z
      .array(
        z
          .object({
            position: z.number().int().min(1).max(1000),
            registrations: z
              .array(z.object({ id: uuid, name: z.string().min(1) }).strict())
              .min(1),
          })
          .strict(),
      )
      .max(1000),
    needs: placementSuggestionSchema.shape.needs,
    statistics: statisticsSchema,
  })
  .strict();
/** Echoes what was checked; the server recalculates and refuses any difference. */
export const completeDisputeSchema = z
  .object({
    commandId: uuid,
    disputeId: uuid,
    expectedVersion: revision.min(1),
    expectedSetupVersion: revision,
    expectedContextFingerprint: fingerprint,
    placements: placementGroupsSchema,
    leaders: z
      .array(
        z
          .object({ metric, personIds: z.array(uuid).min(1).max(1000) })
          .strict(),
      )
      .max(leaderMetrics.length),
  })
  .strict();
export type CompletionView = z.infer<typeof completionViewSchema>;
export type CompleteDispute = z.infer<typeof completeDisputeSchema>;

export const completionPlacements = (view: CompletionView) =>
  view.placements.map((p) => ({
    position: p.position,
    registrationIds: p.registrations.map((r) => r.id),
  }));
export const completionLeaders = (view: CompletionView) =>
  view.statistics.leaders
    .filter((l) => l.athletes.length)
    .map((l) => ({
      metric: l.metric,
      personIds: l.athletes.map((a) => a.personId),
    }));
/** True when the command still says exactly what the server calculates now. */
export function sameCompletion(command: CompleteDispute, view: CompletionView) {
  const placements = (groups: CompleteDispute["placements"]) =>
    JSON.stringify(
      groups
        .map((p) => [p.position, [...p.registrationIds].sort()] as const)
        .sort((a, b) => a[0] - b[0]),
    );
  const leaders = (items: CompleteDispute["leaders"]) =>
    items
      .flatMap((l) => l.personIds.map((id) => `${l.metric}:${id}`))
      .sort()
      .join();
  return (
    command.disputeId === view.disputeId &&
    command.expectedContextFingerprint === view.contextFingerprint &&
    command.expectedSetupVersion === view.setupVersion &&
    placements(command.placements) === placements(completionPlacements(view)) &&
    leaders(command.leaders) === leaders(completionLeaders(view))
  );
}

/**
 * Where the final standings come from, read from the structure and never from
 * names: the only bracket game that feeds no other is the final, and a game
 * between losers is the bronze. Without a bracket, a single group decides.
 */
export function completionPlacementSource(
  definition: RegulationDefinition | null,
): PlacementSource | null {
  if (!definition) return null;
  // Formats made of phases say which one gives the title.
  if (definition.title) return definition.title;
  const { series, groupPhases } = definition;
  if (!series.length) {
    const [phase] = groupPhases;
    return groupPhases.length === 1 && phase.groups.length === 1
      ? { kind: "group", phaseId: phase.phaseId, groupId: phase.groups[0].id }
      : null;
  }
  const entrants = series.flatMap((s) => [s.home, s.away]),
    feeding = new Set(
      entrants.flatMap((e) =>
        e.kind === "series_winner" || e.kind === "series_loser"
          ? [e.seriesId]
          : [],
      ),
    ),
    last = series.filter((s) => !feeding.has(s.id)),
    isBronze = (s: (typeof series)[number]) =>
      s.home.kind === "series_loser" && s.away.kind === "series_loser",
    finals = last.filter((s) => !isBronze(s)),
    [final] = finals;
  if (finals.length !== 1) return null;
  // Only the losers of the final's own semifinals play for third place.
  const semifinals = [final.home, final.away].flatMap((e) =>
      e.kind === "series_winner" ? [e.seriesId] : [],
    ),
    bronze = last.filter(
      (s) =>
        isBronze(s) &&
        [s.home, s.away].every(
          (e) => e.kind === "series_loser" && semifinals.includes(e.seriesId),
        ),
    );
  return {
    kind: "series",
    finalSeriesId: final.id,
    bronzeSeriesId: bronze.length === 1 ? bronze[0].id : null,
  };
}

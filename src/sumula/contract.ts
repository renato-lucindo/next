import { z } from "zod";
import { gameDetailSchema } from "../publication/game-detail-contract";
import { publicGameSchema } from "../publication/contract";

/**
 * Contract with the electronic scoresheet (repository `sml`, `src/base/contract.ts`).
 * Change both together. A different shape needs a new `contract` number.
 */
const text = (max: number) => z.string().trim().min(1).max(max);
const version = z.number().int().min(1).max(2147483647);
const teamFacts = publicGameSchema.shape.facts.shape.teams.shape.home.required({
  teamStatistics: true,
});
const staffPerson = z
  .object({ personId: z.uuid().nullable(), name: text(120) })
  .strict()
  .nullable();
const staff = z.object({ coach: staffPerson, assistant: staffPerson }).strict();
const player = publicGameSchema.shape.facts.shape.players.element
  .omit({ person: true, registrationId: true })
  .extend({ personId: z.uuid() })
  .strict();

export const sumulaGameSchema = z
  .object({
    contract: z.literal(1),
    /** Game id in the scoresheet; `version` grows with each correction. */
    id: z.uuid(),
    version,
    baseGameId: z.uuid().nullable(),
    disputeId: z.uuid(),
    homeRegistrationId: z.uuid(),
    awayRegistrationId: z.uuid(),
    date: z.iso.date().nullable(),
    time: z
      .string()
      .regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u)
      .nullable(),
    venue: text(160).nullable(),
    number: text(40).nullable(),
    stageKind: z.enum(["round_robin", "knockout"]),
    round: z.number().int().min(1).max(999).nullable(),
    knockoutStage: text(100).nullable(),
    /** Public page with the signed scoresheet. */
    url: z.url({ protocol: /^https$/u }).max(300),
    reason: z.string().trim().max(500),
    periods: z.number().int().min(4).max(12),
    teams: z.object({ home: teamFacts, away: teamFacts }).strict(),
    staff: z.object({ home: staff, away: staff }).strict(),
    players: z.array(player).min(10).max(24),
    details: gameDetailSchema.nullable(),
  })
  .strict();
export type SumulaGame = z.infer<typeof sumulaGameSchema>;

const sex = z.enum(["male", "female"]);
export const sumulaSearchSchema = z
  .object({ query: z.string().trim().min(3).max(120), sex })
  .strict();
export const sumulaAthleteSchema = z
  .object({
    /** Athlete id in the scoresheet; becomes the person id here. */
    id: z.uuid(),
    name: text(120),
    nickname: text(120).nullable(),
    sex,
    birthYear: z.number().int().min(1900).max(2100).nullable(),
    /** Someone already looked at the similar names and it is another person. */
    confirmed: z.boolean(),
  })
  .strict();
export const sumulaPersonSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    nickname: z.string().nullable(),
    sex,
    birthYear: z.number().int().nullable(),
    teams: z.array(z.string()),
  })
  .strict();
export type SumulaPerson = z.infer<typeof sumulaPersonSchema>;

export type Refusal = { ok: false; code: string; message: string };
export type Received =
  { ok: true; gameId: string; version: number; repeated: boolean } | Refusal;
export type Registered =
  { ok: true; id: string | null; similar: SumulaPerson[] } | Refusal;
export type Found = { ok: true; athletes: SumulaPerson[] } | Refusal;

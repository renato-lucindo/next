import { z } from "zod";
import { saveGameSchema } from "../games/contract";
import { savePersonSchema } from "../people/contract";
import { saveRosterSchema } from "../people/roster-contract";
import { saveRegistrationSchema, saveTeamSchema } from "../teams/contract";
import { savePdfReviewSchema } from "./source-contract";

const jersey = z.string().nullable();
/** What already exists in the destination and may correspond to the PDF. */
export const pdfSetupContextSchema = z
  .object({
    registrations: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string(),
          teamId: z.uuid(),
          teamName: z.string(),
          abbreviation: z.string().nullable(),
        })
        .strict(),
    ),
    teams: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string(),
            abbreviation: z.string().nullable(),
          })
          .strict(),
      )
      .max(1000),
    games: z
      .array(
        z
          .object({
            id: z.uuid(),
            homeRegistrationId: z.uuid(),
            awayRegistrationId: z.uuid(),
            date: z.iso.date().nullable(),
            time: z.string().nullable(),
            number: z.string().nullable(),
          })
          .strict(),
      )
      .max(1000),
    people: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string(),
            nickname: z.string().nullable().default(null),
            sex: z.enum(["female", "male"]).nullable(),
            federationRegistration: z.string().nullable(),
            entry: z
              .object({ id: z.uuid(), registrationId: z.uuid(), jersey })
              .strict()
              .nullable(),
            contexts: z.array(z.string()).max(4),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export type PdfSetupContext = z.infer<typeof pdfSetupContextSchema>;
export type PdfSetupPerson = PdfSetupContext["people"][number];

/** Only creations. The database runs the whole command in one transaction. */
export const setupPdfReviewSchema = z
  .object({
    teams: z.array(saveTeamSchema).max(2),
    registrations: z.array(saveRegistrationSchema).max(2),
    persons: z.array(savePersonSchema).max(24),
    entries: z.array(saveRosterSchema).max(24),
    game: saveGameSchema.nullable(),
    review: savePdfReviewSchema,
  })
  .strict()
  .refine(
    (c) =>
      c.review.document.gameId !== null &&
      [
        ...c.teams,
        ...c.registrations,
        ...c.persons,
        ...c.entries,
        ...(c.game ? [c.game] : []),
      ].every((r) => r.expectedVersion === 0),
  );
export type SetupPdfReview = z.infer<typeof setupPdfReviewSchema>;

import { z } from "zod";
import { sheetSnapshotSchema } from "./sheet-contract";

const text = (max: number) => z.string().max(max);
const optional = (max: number) => text(max).nullable();
const officialName = z.string().min(1).max(160);

// Read-only context returned by get_game_sheet_print. Every printable field is
// optional except identities, so a partially filled game still prints.
export const sheetPrintSchema = z
  .object({
    gameId: z.uuid(),
    organizer: z
      .object({ name: text(120), abbreviation: optional(24) })
      .strict()
      .nullable(),
    championship: text(160),
    seasonYear: z.number().int().min(1900).max(2999),
    dispute: z
      .object({
        gender: z.enum(["masculino", "feminino"]),
        category: text(80),
        division: optional(80),
      })
      .strict(),
    game: z
      .object({
        date: z.iso.date().nullable(),
        time: z
          .string()
          .regex(/^\d{2}:\d{2}$/u)
          .nullable(),
        venue: optional(160),
        number: optional(40),
        startedAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)
          .nullable(),
        endedAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)
          .nullable(),
      })
      .strict(),
    home: z.object({ name: text(160) }).strict(),
    away: z.object({ name: text(160) }).strict(),
    sheet: sheetSnapshotSchema,
    federationRegistrations: z.record(z.uuid(), text(40)),
    officials: z
      .object({
        referee: officialName,
        umpire1: officialName,
        umpire2: officialName,
        scorer: officialName,
        timer: officialName,
        shotClock: officialName,
        commissioner: officialName,
      })
      .partial()
      .strict(),
  })
  .strict()
  .refine((p) => p.sheet.gameId === p.gameId);
export type SheetPrint = z.infer<typeof sheetPrintSchema>;

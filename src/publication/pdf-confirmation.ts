import { z } from "zod";
import { setupPdfReviewSchema } from "../boxscore/setup-contract";
import { finalizePdfSchema } from "./finalization";

/** The whole import of a PDF in one command: missing records, review and result. */
export const confirmPdfSchema = z
  .object({ setup: setupPdfReviewSchema, publication: finalizePdfSchema })
  .strict()
  .refine(
    ({ setup: { review }, publication: p }) =>
      p.gameId === review.document.gameId &&
      p.source.sourceId === review.sourceId &&
      p.source.reviewVersion === review.expectedVersion + 1,
  );
export type ConfirmPdf = z.infer<typeof confirmPdfSchema>;

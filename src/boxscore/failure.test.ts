import { expect, it } from "vitest";
import { PdfFailure } from "./extract";
import { pdfRejection } from "./failure";

it("explains a scanned file and an unsupported model", () => {
  const scanned = pdfRejection(new PdfFailure("BDB_PDF_NO_TEXT")).error;
  expect(scanned.status).toBe(400);
  expect(scanned.message).toContain("imagem digitalizada");
  expect(
    pdfRejection(new PdfFailure("BDB_PDF_UNSUPPORTED_FORMAT")).error.message,
  ).toContain("Box Score FIBA");
});
it("keeps the failed check and never repeats unexpected error text", () => {
  expect(pdfRejection(new Error("BDB_PDF_SCHEDULE")).error.message).toContain(
    "(BDB_PDF_SCHEDULE)",
  );
  const unknown = pdfRejection(new Error("private detail"));
  expect(unknown.code).toBe("BDB_PDF_UNREADABLE");
  expect(unknown.error.message).not.toContain("private detail");
});

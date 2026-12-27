import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicGameView } from "./public-page";
import {
  confirmedManualFixture,
  confirmedPdfFixture,
} from "../../tests/fixtures/statistics-publications";

it("does not pair manual free-throw makes with PDF attempts", async () => {
  const pdf = await confirmedPdfFixture();
  const normal = renderToStaticMarkup(
    createElement(PublicGameView, { result: pdf }),
  );
  // Made/attempted in the athlete rows and in the totals of both teams.
  const pairs = /<\/strong>\/\d+<\/td>|>\d+\/\d+</gu;
  expect(normal.match(pairs)?.length).toBeGreaterThan(20);
  expect(normal).toContain("Assistências");
  expect(normal).toContain("Total dos atletas");

  const manualScore = structuredClone(pdf);
  manualScore.facts.origins.scorePoints = { kind: "sheet", version: 1 };
  const mixed = renderToStaticMarkup(
    createElement(PublicGameView, { result: manualScore }),
  );
  expect(mixed).toContain("Assistências");
  expect(mixed).not.toMatch(/tentad[ao]s</u);
  expect(mixed.match(pairs)).toBeNull();
  expect(mixed).not.toContain("Infinity%");
  expect(mixed).not.toContain("NaN%");

  const sheet = renderToStaticMarkup(
    createElement(PublicGameView, { result: confirmedManualFixture() }),
  );
  expect(sheet).toContain("LL da equipe:");
  expect(sheet).not.toContain("boxscore-table");
  expect(sheet).not.toContain("tentativas não informadas");
});

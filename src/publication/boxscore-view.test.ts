import { expect, it } from "vitest";
import {
  confirmedManualFixture,
  confirmedPdfFixture,
} from "../../tests/fixtures/statistics-publications";
import {
  boxscoreColumns,
  boxscoreRows,
  boxscoreText,
  boxscoreTotal,
  isBoxscoreGame,
} from "./boxscore-view";

it("mostra o box score completo só quando a fonte é o PDF", async () => {
  expect(isBoxscoreGame(confirmedManualFixture())).toBe(false);
  const r = await confirmedPdfFixture();
  expect(isBoxscoreGame(r)).toBe(true);
  const keys = boxscoreColumns(r).map((c) => c.key);
  expect(keys).toEqual(
    expect.arrayContaining(["minutes", "rebounds", "assists", "efficiency"]),
  );
  // A column nobody has data for is left out instead of showing only dashes.
  for (const p of r.facts.players) {
    p.foulsReceived = null;
    if (p.advanced) p.advanced.plusMinus = null;
  }
  const without = boxscoreColumns(r).map((c) => c.key);
  expect(without).not.toContain("foulsReceived");
  expect(without).not.toContain("plusMinus");
});
it("soma os atletas sem trocar dado ausente por zero", async () => {
  const r = await confirmedPdfFixture(),
    columns = boxscoreColumns(r),
    points = columns.find((c) => c.key === "points")!;
  expect(boxscoreTotal(boxscoreRows(r, "home"), points.value)).toBe(
    r.facts.teams.home.points,
  );
  expect(
    boxscoreTotal(boxscoreRows(r, "home"), (p) =>
      p.starter ? null : p.points,
    ),
  ).toBeNull();
  const minutes = columns.find((c) => c.key === "minutes")!;
  expect(boxscoreText(minutes, 605)).toBe("10:05");
  expect(boxscoreText(points, null)).toBe("—");
  expect(boxscoreText({ ...points, key: "plusMinus" }, 7)).toBe("+7");
});

import { expect, it } from "vitest";
import {
  confirmedManualFixture,
  confirmedPdfFixture,
} from "../../tests/fixtures/statistics-publications";
import {
  boxscoreColumns,
  boxscoreGroups,
  boxscoreRows,
  boxscoreText,
  boxscoreTotal,
  columnTotal,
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
it("calcula o aproveitamento pelas somas e não inventa 0% sem tentativa", async () => {
  const r = await confirmedPdfFixture(),
    column = boxscoreColumns(r).find((c) => c.key === "freeThrowPercentage")!,
    [a, b] = boxscoreRows(r, "home");
  a.advanced.freeThrows = { made: 1, attempted: 1 };
  b.advanced.freeThrows = { made: 0, attempted: 3 };
  expect(boxscoreText(column, columnTotal([a, b], column))).toBe("25,0");
  b.advanced.freeThrows = { made: 0, attempted: 0 };
  expect(column.value(b)).toBeNull();
  expect(columnTotal([b], column)).toBeNull();
  const paired = () =>
    boxscoreColumns(r)
      .filter((c) => c.attempted)
      .map((c) => c.key);
  expect(paired()).toEqual(["twoMade", "threeMade", "freeMade"]);
  // Makes from the sheet: the PDF attempts and ratio would contradict them.
  r.facts.origins.scorePoints = { kind: "sheet", version: 1 };
  expect(boxscoreColumns(r).some((c) => c.kind === "percentage")).toBe(false);
  expect(paired()).toEqual([]);
});
it("divide todas as colunas em três grupos, sem repetir nem perder nenhuma", async () => {
  const r = await confirmedPdfFixture(),
    groups = boxscoreGroups(r),
    keys = groups.flatMap((g) => g.columns.map((c) => c.key));
  expect(groups.map((g) => g.label)).toEqual([
    "Principais",
    "Arremessos",
    "Outros",
  ]);
  expect(new Set(keys).size).toBe(keys.length);
  expect([...keys].sort()).toEqual(
    boxscoreColumns(r)
      .map((c) => c.key)
      .sort(),
  );
});

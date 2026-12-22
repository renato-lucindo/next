import { expect, it } from "vitest";
import {
  formatGamesCell,
  referenceMetric,
} from "./scoresheet-statistics-table";

const available = (value: number) => ({ status: "available" as const, value }),
  unavailable = () => ({ status: "unavailable" as const, value: null });

it("célula J/T junta jogos e titularidades e omite T desconhecido", () => {
  expect(formatGamesCell(available(9), available(7))).toBe("9/7");
  expect(formatGamesCell(available(8), available(0))).toBe("8/0");
  expect(formatGamesCell(available(9), unavailable())).toBe("9");
  expect(formatGamesCell(unavailable(), unavailable())).toBe("—");
  // No game played (DNP): starts mean nothing, so the cell stays "0".
  expect(formatGamesCell(available(0), available(0))).toBe("0");
});

it("cabeçalho de jogos da tabela de atletas é J/T (Jogos/Titular)", () => {
  expect(referenceMetric("games")).toMatchObject({
    label: "J/T",
    name: "Jogos/Titular",
  });
});

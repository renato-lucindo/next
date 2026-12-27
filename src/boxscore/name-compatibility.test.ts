import { expect, it } from "vitest";
import { COMPATIBLE, nameCompatibility } from "./name-compatibility";

it.each([
  ["Bruno Alves de Matos", "Bruno Matos"],
  ["Marcos Vinicius Siqueira de Morais", "Marcus V. S. Morais"],
  ["Tiago dos Santos", "Tiago de A. Santos"],
  ["C. Andrade do Nascim", "Caio Andrade do Nascimento"],
  ["Rahysner Lucas Prado", "Rhaysner Prado"],
  ["Felipe Martins Rocha", "Filipe Martins Rocha"],
  ["Luiz Guilherme Santos e Souza", "Luiz Miguel Souza dos Santos"],
])("%s é compatível com %s", (a, b) => {
  expect(nameCompatibility(a, b)).toBeGreaterThanOrEqual(COMPATIBLE);
  expect(nameCompatibility(a, b)).toBeLessThan(1);
  expect(nameCompatibility(b, a)).toBe(nameCompatibility(a, b));
});

it.each([
  ["João Pedro Almeida Neves", "João Pedro da Silva Marçal"],
  ["João Vitor Martins", "João Vitor Gomes"],
  ["Lucas Prado", "Lucas"],
  ["Marco Antônio Persio", "Marco Antônio Tozetti Guarnier"],
  ["André Ferreira", "Alexandre Ferreira"],
])("%s não é sugerido como %s", (a, b) => {
  expect(nameCompatibility(a, b)).toBeLessThan(COMPATIBLE);
});

it("acentos e maiúsculas não mudam o nome", () => {
  expect(nameCompatibility("JOÃO  da Silva", "João da silva")).toBe(1);
});

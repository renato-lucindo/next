import { describe, expect, it } from "vitest";
import { parseFoul } from "../domain/scoresheet";
import { entryCodeProblem, entryTargetProblem } from "./sheet-entry-help";

describe("mensagens do lançamento", () => {
  it("ensina o código correto quando a falta está incompleta", () => {
    expect(entryCodeProblem("7", "t", 1, 2)).toBe(
      "“T” não é um código completo. Para falta técnica, use T1 (1 lance livre) ou Tc (compensada).",
    );
    expect(entryCodeProblem("C", "B", 1, 2)).toContain("B1");
    expect(entryCodeProblem("C", "B2", 1, 2)).toContain("pelo sistema");
    expect(entryCodeProblem("7", "", 1, 2)).toContain("Digite a ação");
  });
  it("indica quando o código não vale para o alvo", () => {
    expect(entryCodeProblem("AT", "P2", 1, 2)).toBe(
      "“P2” não vale para o assistente. O assistente recebe apenas D ou F.",
    );
    expect(entryCodeProblem("7", "Bc", 1, 2)).toContain("“Bc” não vale para");
    expect(entryCodeProblem("7", "F", 1)).toContain("não vale");
  });
  it("limita o minuto do tempo debitado ao período", () => {
    expect(entryCodeProblem("TO", "10", 4, 2)).toBeNull();
    expect(entryCodeProblem("TO", "6", 5, 2)).toContain("1 a 5 na prorrogação");
  });
  it("aceita todos os códigos que o motor aceita", () => {
    for (const target of ["7", "C", "AT"])
      for (const kind of "PTUDBCF")
        for (const suffix of ["", "1", "2", "3", "C"]) {
          const code = kind + suffix;
          if (target === "C" && code === "B2") continue;
          expect(
            entryCodeProblem(target, code, 1, 2) === null,
            `${target} ${code}`,
          ).toBe(parseFoul(code, target) !== null);
        }
    for (const basket of ["1", "2", "3"])
      expect(entryCodeProblem("00", basket, 1, 2)).toBeNull();
  });
  it("explica a camisa que não está relacionada", () => {
    expect(entryTargetProblem("15", "A", 2)).toContain(
      "A camisa 15 não está relacionada na equipe A.",
    );
    expect(entryTargetProblem("X", "B", 2)).toContain("AT para assistente");
  });
});

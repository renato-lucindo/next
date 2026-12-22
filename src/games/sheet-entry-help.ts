import { isFight, parseFoul } from "../domain/scoresheet";

/** Codes are shown with a lowercase c, as in the instructions (Tc, Bc). */
const shown = (code: string) =>
  code.length > 1 ? code.replace(/C$/u, "c") : code;

const kindHints: Record<string, string> = {
  P: "Para falta pessoal, use P, P1, P2, P3 ou Pc (compensada).",
  T: "Para falta técnica, use T1 (1 lance livre) ou Tc (compensada).",
  U: "Para falta antidesportiva, use U com os lances livres (U1, U2 ou U3) ou Uc (compensada).",
  D: "Para desqualificante, use D com os lances livres (D1, D2 ou D3) ou Dc (compensada).",
  C: "Para técnica do próprio técnico, use C1 (1 lance livre) ou Cc (compensada).",
  B: "Para técnica do banco, use B1 (1 lance livre) ou Bc (compensada).",
  F: "Para briga, use F (saiu do banco), F2 (participou) ou Fc (compensada).",
};

function audience(target: string, current: boolean) {
  if (target === "C")
    return {
      who: "o técnico",
      kinds: current ? "BCDF" : "CD",
      options: current
        ? "Use B1, C1, D2 ou F, ou c no lugar do número para falta compensada (Bc)."
        : "Use C1 ou D2, ou c no lugar do número para falta compensada (Cc).",
    };
  if (target === "AT")
    return {
      who: "o assistente",
      kinds: "DF",
      options: "O assistente recebe apenas D ou F.",
    };
  if (target === "B")
    return {
      who: "o banco",
      kinds: "B",
      options: "Use B1, B2 ou Bc.",
    };
  return {
    who: "um atleta",
    kinds: current ? "PTUDF" : "PTUD",
    options:
      "Cestas: 1, 2 ou 3. Faltas: P, T, U ou D com os lances livres (P2, T1, U2) ou c para compensada (Tc).",
  };
}

/**
 * Explains why a code typed in the sheet is not accepted and which codes are.
 * Returns null for accepted codes; the engine still applies every game rule.
 */
export function entryCodeProblem(
  target: string,
  code: string,
  period: number,
  formatVersion?: 2,
): string | null {
  const value = code.trim().toUpperCase();
  const current = formatVersion === 2;
  if (target === "TO") {
    const limit = period > 4 ? 5 : 10;
    return /^(?:[1-9]|10)$/u.test(value) && Number(value) <= limit
      ? null
      : `Informe o minuto do pedido de tempo, de 1 a ${limit} ${period > 4 ? "na prorrogação" : "no quarto"}.`;
  }
  const { who, kinds, options } = audience(target, current);
  if (!value) return `Digite a ação. ${options}`;
  const player = !["B", "C", "AT"].includes(target);
  if (player && /^[123]$/u.test(value)) return null;
  if (current && target === "C" && value === "B2")
    return "O B2 é lançado pelo sistema quando há desqualificação. Para técnica do banco, use B1 ou Bc.";
  if (kinds.includes(value[0])) {
    if (parseFoul(value, target) && (current || !isFight(value))) return null;
    return `“${shown(value)}” não é um código completo. ${target === "B" ? options : kindHints[value[0]]}`;
  }
  return `“${shown(value)}” não vale para ${who}. ${options}`;
}

/** Explains a shirt or target that the sheet does not recognise. */
export function entryTargetProblem(
  target: string,
  team: string,
  formatVersion?: 2,
): string {
  const value = target.trim().toUpperCase();
  const others =
    formatVersion === 2
      ? "C para técnico, AT para assistente ou TD para tempo debitado"
      : "B para banco, C para técnico ou TD para tempo debitado";
  if (/^\d{1,2}$/u.test(value))
    return `A camisa ${value} não está relacionada na equipe ${team}. Confira o número e a equipe ou inclua o atleta em Revisar preparação.`;
  return `${value ? `“${value}” não é um alvo válido. ` : ""}Digite uma camisa da equipe ${team}, ${others}.`;
}

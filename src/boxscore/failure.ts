import { ZodError } from "zod";
import { HttpError } from "../server/http";

const reasons: Record<string, string> = {
  BDB_PDF_NO_TEXT:
    "Este PDF é uma imagem digitalizada, sem texto para ler. A importação só aceita o box score gerado pelo sistema; súmula fotografada ou escaneada precisa ser lançada na súmula do jogo.",
  BDB_PDF_UNSUPPORTED_FORMAT:
    "Este PDF não é um dos dois modelos aceitos: Box Score FIBA (Genius Sports), em português ou inglês, e Ficha do Jogo do Basketball Site.",
  BDB_PDF_PAGE_COUNT:
    "O PDF tem mais páginas que o modelo aceito. Baixe só o box score: 1 página no FIBA, até 4 no Basketball Site.",
  BDB_PDF_PLAYER_TOTAL:
    "A soma dos pontos dos atletas não bate com o placar do PDF.",
  BDB_PDF_PERIOD_TOTAL: "A soma dos períodos não bate com o placar do PDF.",
  BDB_PDF_DUPLICATE_JERSEY: "Há duas pessoas com a mesma camisa no PDF.",
  BDB_PDF_TEAM_TABLE:
    "Cada equipe precisa ter de 5 a 12 atletas e a linha de totais no PDF.",
};

/** Says why a file was refused. The code identifies the exact check that failed. */
export function pdfRejection(error: unknown) {
  const code =
    error instanceof Error && /^BDB_PDF_[A-Z_]+$/u.test(error.message)
      ? error.message
      : error instanceof ZodError
        ? "BDB_PDF_CONTRACT"
        : "BDB_PDF_UNREADABLE";
  const reason = reasons[code] ?? "Não foi possível ler os dados deste PDF.";
  return {
    code,
    error: new HttpError(
      400,
      "invalid_input",
      `${reason} Nada foi importado. (${code})`,
    ),
  };
}

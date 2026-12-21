import { z } from "zod";

export const gameEditAccessSchema = z.object({
  canEdit: z.boolean(),
  canEditMatchup: z.boolean(),
  lockedReason: z
    .enum(["other_author", "window_expired", "admin_decision"])
    .nullable(),
  editableUntil: z.string().nullable(),
});

export type GameEditAccess = z.infer<typeof gameEditAccessSchema>;

const deadlineFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function gameEditAccessNotice(
  access: GameEditAccess | null | undefined,
): string {
  if (!access) return "";
  if (!access.canEdit) {
    if (access.lockedReason === "window_expired")
      return "A janela de 24 horas para editar este jogo já expirou. Ele está disponível apenas para consulta e impressão do PDF.";
    if (access.lockedReason === "admin_decision")
      return "Este jogo tem decisão administrativa e está bloqueado para edição.";
    return "Este jogo foi publicado por outro usuário e está disponível apenas para consulta e impressão do PDF.";
  }
  if (access.editableUntil) {
    const parsed = new Date(access.editableUntil);
    if (!Number.isNaN(parsed.getTime()))
      return `Você pode corrigir este jogo até ${deadlineFormat.format(parsed).replace(", ", " às ")}.`;
  }
  return "";
}

import type { z } from "zod";
import { ageWarningHeader } from "../people/age-warning";
import { previewDisputeId } from "../public-ui/preview";
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = "unknown",
  ) {
    super(message);
  }
}
export function isSessionFailure(error: unknown) {
  return (
    error instanceof ApiFailure &&
    (error.status === 401 ||
      (error.status === 403 && error.code !== "action_forbidden"))
  );
}
export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  command?: object,
  signal?: AbortSignal,
  options?: { ageWarnings?: boolean },
): Promise<T> {
  const previewId = path.startsWith("/api/public/") ? previewDisputeId() : null;
  const response = await fetch(path, {
    method: command ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
      : AbortSignal.timeout(45000),
    ...((command || options?.ageWarnings || previewId) && {
      headers: {
        ...(command && {
          "Content-Type":
            command instanceof Blob ? command.type : "application/json",
        }),
        ...(options?.ageWarnings && { [ageWarningHeader]: "1" }),
        ...(previewId && { "X-Dispute-Preview": previewId }),
      },
    }),
    ...(command && {
      body: command instanceof Blob ? command : JSON.stringify(command),
    }),
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiFailure(
      503,
      "Não foi possível confirmar a resposta. Tente novamente.",
    );
  }
  if (!response.ok) {
    const message =
      body &&
      typeof body === "object" &&
      "error" in body &&
      body.error &&
      typeof body.error === "object" &&
      "message" in body.error &&
      typeof body.error.message === "string"
        ? body.error.message.slice(0, 500)
        : "Não foi possível concluir a operação. Tente novamente.";
    const code =
      body &&
      typeof body === "object" &&
      "error" in body &&
      body.error &&
      typeof body.error === "object" &&
      "code" in body.error &&
      typeof body.error.code === "string"
        ? body.error.code.slice(0, 100)
        : "unknown";
    throw new ApiFailure(response.status, message, code);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new ApiFailure(
      503,
      "Não foi possível confirmar a resposta. Tente novamente.",
    );
  return parsed.data;
}

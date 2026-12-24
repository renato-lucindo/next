import { z } from "zod";
import { HttpError } from "../server/http";
import type { Tables } from "../server/database.types";
import { invalidSession } from "./vault";

export type Credentials = { email: string; password: string };
export type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
export type AccessRole = "admin" | "game_operator";
export type Actor = { id: string; role: AccessRole };
export type AuthProvider = Pick<
  SupabaseAccess,
  "signIn" | "refresh" | "authorize" | "signOut"
>;
type ProviderFetch = (url: string, init?: RequestInit) => Promise<Response>;

const tokenSchema = z.object({
  access_token: z.string().min(1).max(16384),
  refresh_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive().max(86400),
});
const userSchema = z.object({
  id: z.uuid(),
  is_anonymous: z.boolean().optional(),
});
const adminSchema = z
  .array(z.object({ user_id: z.uuid(), enabled: z.boolean() }))
  .max(1) satisfies z.ZodType<
  Pick<Tables<"admin_access">, "user_id" | "enabled">[]
>;
const operatorSchema = z
  .array(
    z.object({
      user_id: z.uuid(),
      role: z.literal("game_operator"),
      enabled: z.boolean(),
    }),
  )
  .max(1);

/** No browser SDK or privileged database key: all Data API calls use user JWTs. */
export class SupabaseAccess {
  constructor(
    private readonly config: { url: string; key: string },
    private readonly send: ProviderFetch = (url, init) => fetch(url, init),
    private readonly now = Date.now,
  ) {}

  async signIn(credentials: Credentials): Promise<Tokens> {
    return this.token("password", credentials);
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    return this.token("refresh_token", { refresh_token: refreshToken });
  }

  private async token(grant: string, body: object): Promise<Tokens> {
    const response = await this.request(
      `/auth/v1/token?grant_type=${grant}`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
      401,
    );
    const parsed = tokenSchema.safeParse(await providerJson(response));
    if (!parsed.success) throw unavailable();
    return {
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token,
      expiresAt: this.now() + parsed.data.expires_in * 1000,
    };
  }

  async authorize(accessToken: string, sealedActorId?: string): Promise<Actor> {
    const headers = { Authorization: `Bearer ${accessToken}` };
    const identity = async () => {
      const user = userSchema.safeParse(
        await providerJson(
          await this.request("/auth/v1/user", { headers }, 401),
        ),
      );
      if (!user.success) throw unavailable();
      if (user.data.is_anonymous) throw forbidden();
      return user.data;
    };
    const permission = (actorId: string) =>
      this.request(
        `/rest/v1/admin_access?select=user_id,enabled&user_id=eq.${actorId}`,
        { headers },
        503,
      ).then((response) => providerJson(response));
    const operatorPermission = (actorId: string) =>
      this.request(
        `/rest/v1/operator_access?select=user_id,role,enabled&user_id=eq.${actorId}`,
        { headers },
        503,
      ).then((response) => providerJson(response));
    let user: z.infer<typeof userSchema>;
    let permissionBody: unknown;
    if (sealedActorId !== undefined) {
      if (!z.uuid().safeParse(sealedActorId).success) throw invalidSession();
      // The hint is only from the encrypted session; both upstream checks are
      // still fresh, use the same JWT and must succeed. No permission cache.
      const [auth, admin] = await Promise.allSettled([
        identity(),
        permission(sealedActorId),
      ]);
      if (auth.status === "rejected") throw auth.reason;
      user = auth.value;
      if (user.id !== sealedActorId) throw invalidSession();
      if (admin.status === "rejected") throw admin.reason;
      permissionBody = admin.value;
    } else {
      // During login there is no trusted identity yet.
      user = await identity();
      permissionBody = await permission(user.id);
    }
    const rows = adminSchema.safeParse(permissionBody);
    if (!rows.success) throw unavailable();
    if (rows.data.length === 1) {
      if (rows.data[0].user_id !== user.id || !rows.data[0].enabled)
        throw forbidden();
      return { id: user.id, role: "admin" };
    }
    const operatorRows = operatorSchema.safeParse(
      await operatorPermission(user.id),
    );
    if (!operatorRows.success) throw unavailable();
    if (
      operatorRows.data.length !== 1 ||
      operatorRows.data[0].user_id !== user.id ||
      !operatorRows.data[0].enabled
    )
      throw forbidden();
    return { id: user.id, role: operatorRows.data[0].role };
  }

  async signOut(accessToken: string): Promise<void> {
    await this.request(
      "/auth/v1/logout?scope=local",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      401,
    );
  }

  async requestPasswordRecovery(
    email: string,
    redirectTo: string,
  ): Promise<void> {
    const response = await this.request(
      `/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: "POST",
        body: JSON.stringify({ email }),
      },
      503,
    );
    await response.body?.cancel().catch(() => undefined);
  }

  async updatePassword(accessToken: string, password: string): Promise<void> {
    let response: Response;
    try {
      response = await this.send(`${this.config.url}/auth/v1/user`, {
        method: "PUT",
        signal: AbortSignal.timeout(8000),
        headers: {
          apikey: this.config.key,
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ password }),
      });
    } catch {
      throw unavailable();
    }
    if (response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return;
    }
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 429)
      throw new HttpError(
        429,
        "too_many_attempts",
        "Muitas tentativas. Aguarde um pouco e tente novamente.",
      );
    if (response.status === 422)
      throw new HttpError(
        400,
        "invalid_password",
        "Escolha uma nova senha diferente da anterior, com pelo menos 8 caracteres.",
      );
    if ([400, 401, 403].includes(response.status))
      throw new HttpError(
        401,
        "invalid_recovery_link",
        "Este link expirou ou já foi usado. Solicite um novo link para definir sua senha.",
      );
    throw unavailable();
  }

  private async request(
    path: string,
    init: RequestInit,
    authFailure: number,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.send(`${this.config.url}${path}`, {
        ...init,
        signal: AbortSignal.timeout(8000),
        headers: {
          apikey: this.config.key,
          "Content-Type": "application/json",
          ...init.headers,
        },
      });
    } catch {
      throw unavailable();
    }
    if (response.ok) return response;
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 429)
      throw new HttpError(
        429,
        "too_many_attempts",
        "Muitas tentativas. Aguarde um pouco e tente novamente.",
      );
    if ([400, 401, 403].includes(response.status) && authFailure === 401)
      throw new HttpError(
        401,
        "invalid_session",
        "Não foi possível validar o acesso. Confira e-mail e senha ou entre novamente.",
      );
    throw unavailable();
  }
}

export function forbidden() {
  return new HttpError(
    403,
    "not_authorized",
    "Esta conta não tem acesso administrativo.",
  );
}

export function actionForbidden(
  message = "Seu perfil não tem permissão para esta ação.",
) {
  return new HttpError(403, "action_forbidden", message);
}

const operatorForbiddenMessages: Record<string, string> = {
  operator_forbidden: "Seu perfil não tem permissão para esta ação.",
  operator_window_expired:
    "A janela de 24 horas para editar este jogo já expirou.",
  operator_other_author:
    "Este jogo foi publicado por outro usuário e está bloqueado para edição.",
  operator_admin_decision:
    "Este jogo tem decisão administrativa e está bloqueado para edição.",
  operator_matchup_locked:
    "As equipes e a fase de um confronto já criado não podem ser alteradas. Use Trocar mando se necessário.",
};

export async function forbiddenFromResponse(
  response: Response,
): Promise<HttpError> {
  try {
    const body = await providerJson(response, 4096);
    const msg =
      body &&
      typeof body === "object" &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : "";
    if (msg in operatorForbiddenMessages)
      return actionForbidden(operatorForbiddenMessages[msg]);
  } catch {
    // Fall back to standard session-level forbidden when body cannot be parsed.
  }
  return forbidden();
}

export function unavailable() {
  return new HttpError(
    503,
    "access_unavailable",
    "O acesso está indisponível no momento. Tente novamente.",
  );
}

export async function providerJson(
  response: Response,
  maxBytes = 65536,
  observedBytes?: (size: number) => void,
): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw unavailable();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      observedBytes?.(size);
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw unavailable();
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes),
    );
  } catch {
    throw unavailable();
  } finally {
    reader.releaseLock();
  }
}

/**
 * The database refuses every sporting change in a completed or cancelled
 * championship. Nothing changed elsewhere, so this is not a version conflict:
 * status 400 keeps the edit on screen instead of asking for a reload.
 */
export async function rejectClosedDispute(response: Response) {
  if (response.status !== 409) return;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  const code =
    typeof body === "object" && body !== null && "message" in body
      ? body.message
      : null;
  const message =
    code === "dispute_closed"
      ? "Este campeonato está concluído ou cancelado. Reabra o campeonato para alterar os dados."
      : code === "sumula_game_locked"
        ? "Este jogo veio da súmula eletrônica. A correção é feita lá e chega aqui sozinha."
        : null;
  if (message) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpError(400, String(code), message);
  }
}

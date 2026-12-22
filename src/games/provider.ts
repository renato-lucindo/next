import { z } from "zod";
import { preparationContextSchema } from "./preparation-contract";
import {
  forbiddenFromResponse,
  providerJson,
  unavailable,
  rejectClosedDispute,
} from "../access/provider";
import { invalidSession } from "../access/vault";
import { HttpError } from "../server/http";
import type { Database } from "../server/database.types";
import { saveResultSchema } from "../competition/contract";
import {
  gameListingSchema,
  gameOrderSchema,
  type GameOrder,
  type GameListFilters,
  venueListingSchema,
  roundListingSchema,
  gameSnapshotSchema,
  type SaveGame,
} from "./contract";
import {
  saveSheetSchema,
  sheetSaveResultSchema,
  sheetSnapshotSchema,
  validatePersistedSheet,
  type SaveSheet,
} from "./sheet-contract";
import {
  gameVisibilityStateSchema,
  gameVisibilityResultSchema,
  type SaveGameVisibility,
} from "./visibility-contract";
import { gameEditAccessSchema } from "./edit-access-contract";
import { sheetPrintSchema } from "./sheet-print-contract";
type Functions = Database["public"]["Functions"];
export class SupabaseGames {
  constructor(
    private readonly config: { url: string; key: string },
    private readonly send: (
      url: string,
      init: RequestInit,
    ) => Promise<Response> = (url, init) => fetch(url, init),
  ) {}
  listVenues(token: string, query: string, offset: number) {
    return this.checked(
      venueListingSchema,
      "list_game_venues",
      {
        p_query: query,
        p_offset: offset,
      },
      token,
    );
  }
  listRounds(token: string, disputeId: string, query: string, offset: number) {
    return this.checked(
      roundListingSchema,
      "list_game_rounds",
      {
        p_dispute_id: disputeId,
        p_query: query,
        p_offset: offset,
      },
      token,
    );
  }
  async list(
    token: string,
    disputeId: string,
    query: string,
    offset: number,
    order?: GameOrder,
    filters?: GameListFilters,
  ) {
    const parsed = order
      ? gameOrderSchema.parse(order)
      : filters
        ? { column: "date", direction: "asc" }
        : undefined;
    const fn = filters
      ? "list_admin_games_filtered"
      : parsed
        ? "list_admin_games_with_scores"
        : "list_games";
    const r = await this.checked(
      gameListingSchema,
      fn,
      {
        p_dispute_id: disputeId,
        p_query: query,
        p_offset: offset,
        ...(parsed
          ? { p_sort: parsed.column, p_direction: parsed.direction }
          : {}),
        ...(filters
          ? {
              p_team_id: filters.teamId,
              p_state: filters.state,
              p_date: filters.date,
            }
          : {}),
      },
      token,
    );
    if (r.items.some((g) => g.disputeId !== disputeId)) throw unavailable();
    return r;
  }
  async get(token: string, id: string) {
    const r = await this.checked(
      gameSnapshotSchema,
      "get_game",
      { p_id: id },
      token,
    );
    if (r.id !== id) throw unavailable();
    return r;
  }
  async save(token: string, command: SaveGame) {
    const r = await this.checked(
      saveResultSchema,
      "save_game",
      { p_command: command },
      token,
    );
    if (r.id !== command.game.id || r.version !== command.expectedVersion + 1)
      throw unavailable();
    return r;
  }
  async getPreparation(token: string, gameId: string) {
    const result = await this.checked(
      preparationContextSchema,
      "get_game_sheet_preparation",
      { p_game_id: gameId },
      token,
    );
    if (result.gameId !== gameId) throw unavailable();
    return result;
  }
  async getSheet(token: string, gameId: string) {
    const r = await this.checked(
      sheetSnapshotSchema.nullable(),
      "get_game_sheet",
      { p_game_id: gameId },
      token,
    );
    if (r && r.gameId !== gameId) throw unavailable();
    if (r) {
      try {
        validatePersistedSheet(r.document);
      } catch {
        throw unavailable();
      }
    }
    return r;
  }
  async getSheetPrint(token: string, gameId: string) {
    const r = await this.checked(
      sheetPrintSchema.nullable(),
      "get_game_sheet_print",
      { p_game_id: gameId },
      token,
    );
    if (!r)
      throw new HttpError(
        404,
        "sheet_not_found",
        "Este jogo ainda não tem súmula lançada.",
      );
    if (r.gameId !== gameId) throw unavailable();
    try {
      validatePersistedSheet(r.sheet.document);
    } catch {
      throw unavailable();
    }
    return r;
  }
  /** Published games only, read with the publishable key (no session). */
  async getPublicSheetPrint(gameId: string) {
    const r = await this.checked(
      sheetPrintSchema.nullable(),
      "get_public_game_sheet_print",
      { p_game_id: gameId },
      null,
    );
    if (!r)
      throw new HttpError(
        404,
        "public_not_found",
        "Súmula não publicada ou não encontrada.",
      );
    if (r.gameId !== gameId) throw unavailable();
    try {
      validatePersistedSheet(r.sheet.document);
    } catch {
      throw unavailable();
    }
    return r;
  }
  async saveSheet(token: string, input: SaveSheet, automatic = false) {
    const parsed = saveSheetSchema.safeParse(input);
    if (!parsed.success)
      throw new HttpError(400, "invalid_input", "Dados inválidos da súmula.");
    const command = parsed.data;
    try {
      validatePersistedSheet(command.document);
    } catch {
      throw new HttpError(
        400,
        "invalid_input",
        "Revise as camisas, a participação, a comissão e a sequência de ações.",
      );
    }
    const r = await this.checked(
      sheetSaveResultSchema,
      automatic ? "save_flexible_game_sheet" : "save_game_sheet",
      { p_command: command },
      token,
    );
    if (
      r.requestId !== command.requestId ||
      r.version !== command.baseVersion + 1
    )
      throw unavailable();
    return r;
  }
  getVisibility(token: string, gameId: string) {
    return this.visibilityRpc(
      "get_game_visibility",
      { p_game_id: gameId },
      gameVisibilityStateSchema,
      token,
    );
  }
  saveVisibility(token: string, command: SaveGameVisibility) {
    return this.visibilityRpc(
      "save_game_visibility",
      { p_command: command },
      gameVisibilityResultSchema,
      token,
    );
  }
  getEditAccess(token: string, gameId: string) {
    return this.visibilityRpc(
      "get_game_edit_access",
      { p_game_id: gameId },
      gameEditAccessSchema,
      token,
    );
  }
  private async visibilityRpc<T>(
    name:
      "get_game_visibility" | "save_game_visibility" | "get_game_edit_access",
    args: object,
    schema: z.ZodType<T>,
    token: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.send(`${this.config.url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          apikey: this.config.key,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw unavailable();
    }
    await rejectClosedDispute(response);
    if (!response.ok) {
      if (response.status === 403) throw await forbiddenFromResponse(response);
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 401) throw invalidSession();
      if (response.status === 404)
        throw new HttpError(404, "game_not_found", "Jogo não encontrado.");
      if (response.status === 409)
        throw new HttpError(
          409,
          "visibility_conflict",
          "O jogo ou o resultado mudou. Recarregue antes de continuar.",
        );
      if (response.status === 400)
        throw new HttpError(
          400,
          "invalid_visibility",
          "Confira o estado de publicação e o motivo da alteração.",
        );
      throw unavailable();
    }
    const parsed = schema.safeParse(await providerJson(response, 1048576));
    if (!parsed.success) throw unavailable();
    return parsed.data;
  }

  private async checked<T, N extends keyof Functions>(
    schema: z.ZodType<T>,
    name: N,
    args: Functions[N]["Args"],
    token: string | null,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.send(`${this.config.url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          apikey: this.config.key,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw unavailable();
    }
    await rejectClosedDispute(response);
    if (response.ok) {
      const body = await providerJson(
        response,
        name === "get_game_sheet_preparation" ? 4194304 : 1048576,
      );
      if (body === null && name === "get_game_sheet_preparation")
        throw unavailable();
      if (
        body === null &&
        name !== "get_game_sheet" &&
        name !== "get_game_sheet_print" &&
        name !== "get_public_game_sheet_print"
      )
        throw new HttpError(404, "context_not_found", "Jogo não encontrado.");
      const r = schema.safeParse(body);
      if (!r.success) throw unavailable();
      return r.data;
    }
    if (response.status === 409) {
      const body = await providerJson(response);
      if (
        z
          .object({ message: z.literal("regulation_group_opponents_locked") })
          .safeParse(body).success
      )
        throw new HttpError(
          409,
          "regulation_assignment_conflict",
          "O jogo pertence a um grupo. Revise a atribuição no regulamento antes de trocar os adversários.",
        );
      const replay = z
        .object({ message: z.literal("idempotency_conflict") })
        .safeParse(body).success;
      throw new HttpError(
        409,
        replay ? "idempotency_conflict" : "version_conflict",
        replay
          ? "Este envio já foi usado com outros dados. Recarregue para continuar."
          : "O jogo foi alterado. Recarregue antes de salvar.",
      );
    }
    if (response.status === 403) throw await forbiddenFromResponse(response);
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401) throw invalidSession();
    if (response.status === 400)
      throw new HttpError(
        400,
        "invalid_input",
        "Revise as duas inscrições do campeonato, a data e o horário. Um jogo salvo não pode mudar de campeonato.",
      );
    throw unavailable();
  }
}

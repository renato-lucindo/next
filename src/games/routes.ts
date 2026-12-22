import { z } from "zod";
import { sessionName } from "../access/cookie";
import { HttpError, jsonResponse, readMutationJson } from "../server/http";
import {
  saveGameSchema,
  gameOrderSchema,
  gameListFiltersSchema,
} from "./contract";
import { saveSheetSchema } from "./sheet-contract";
import { saveGameEditorSchema } from "./officiating-contract";
import { saveGameVisibilitySchema } from "./visibility-contract";
import type { SheetPrint } from "./sheet-print-contract";
import { buildPrintModel } from "../scoresheet/print-model";
import { renderScoresheetPdf } from "../scoresheet/print-pdf";
export async function gamesRoute(request: Request, env: Env, url: URL) {
  const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
  if (!name)
    throw new HttpError(
      401,
      "invalid_session",
      "Entre para acessar a área administrativa.",
    );
  const session = env.SESSIONS.getByName(name),
    root = url.pathname === "/api/games";
  if (url.pathname === "/api/games/rounds") {
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const dispute = z.uuid().safeParse(url.searchParams.get("disputeId")),
      query = url.searchParams.get("q") ?? "",
      rawOffset = url.searchParams.get("offset") ?? "0",
      offset = Number(rawOffset);
    if (
      !dispute.success ||
      !/^\d{0,10}$/u.test(query) ||
      !/^\d+$/u.test(rawOffset) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000 ||
      [...url.searchParams.keys()].some(
        (k) =>
          !["disputeId", "q", "offset"].includes(k) ||
          url.searchParams.getAll(k).length !== 1,
      )
    )
      throw badInput();
    const result = await session.listGameRounds(dispute.data, query, offset);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  if (url.pathname === "/api/games/officials") {
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const text = url.searchParams.get("offset") ?? "0",
      offset = Number(text),
      query = url.searchParams.get("q") ?? "";
    if (
      [...url.searchParams.keys()].some(
        (k) =>
          !["q", "offset"].includes(k) ||
          url.searchParams.getAll(k).length !== 1,
      ) ||
      [...query].length > 160 ||
      /[\u0000-\u001f\u007f]/u.test(query) ||
      !/^\d+$/u.test(text) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000
    )
      throw badInput();
    const result = await session.listGameOfficials(query, offset);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  const visibility = /^\/api\/games\/([^/]+)\/visibility$/u.exec(url.pathname);
  if (visibility) {
    if (env.FLEXIBLE_COMPETITION !== "true")
      throw new HttpError(404, "not_found", "Página não encontrada.");
    const id = z.uuid().safeParse(visibility[1]);
    if (!id.success || url.search) throw badInput();
    if (request.method === "GET") {
      const result = await session.getGameVisibility(id.data);
      if (!result.ok)
        throw new HttpError(result.status, result.code, result.message);
      return jsonResponse(result.value);
    }
    if (request.method === "POST") {
      const command = await readMutationJson(
        request,
        saveGameVisibilitySchema,
        {
          origin: env.APP_ORIGIN,
          maxBytes: 8192,
        },
      );
      if (command.gameId.toLowerCase() !== id.data.toLowerCase())
        throw badInput();
      const result = await session.saveGameVisibility(command);
      if (!result.ok)
        throw new HttpError(result.status, result.code, result.message);
      return jsonResponse(result.value);
    }
    throw new HttpError(405, "invalid_method", "Método não permitido.");
  }
  const editAccess = /^\/api\/games\/([^/]+)\/edit-access$/u.exec(url.pathname);
  if (editAccess) {
    const id = z.uuid().safeParse(editAccess[1]);
    if (!id.success || url.search) throw badInput();
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const result = await session.getGameEditAccess(id.data);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  const editor = /^\/api\/games\/([^/]+)\/editor$/u.exec(url.pathname);
  if (editor) {
    const id = z.uuid().safeParse(editor[1]);
    if (!id.success || url.search) throw badInput();
    if (request.method === "GET") {
      const result = await session.getGameEditor(id.data);
      if (!result.ok)
        throw new HttpError(result.status, result.code, result.message);
      return jsonResponse(result.value);
    }
    if (request.method === "POST") {
      if (
        url.origin !== env.APP_ORIGIN ||
        request.headers.get("origin") !== env.APP_ORIGIN ||
        request.headers.get("sec-fetch-site") === "cross-site"
      )
        throw new HttpError(403, "invalid_origin", "Origem não permitida.");
      const actor = await session.actor();
      if (!actor.ok)
        throw new HttpError(actor.status, actor.code, actor.message);
      const command = await readMutationJson(request, saveGameEditorSchema, {
        origin: env.APP_ORIGIN,
        maxBytes: 8192,
      });
      if (command.game.id.toLowerCase() !== id.data.toLowerCase())
        throw badInput();
      const result = await session.saveGameEditor(command);
      if (!result.ok)
        throw new HttpError(result.status, result.code, result.message);
      return jsonResponse(result.value);
    }
    throw new HttpError(405, "invalid_method", "Método não permitido.");
  }
  if (url.pathname === "/api/games/venues") {
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const text = url.searchParams.get("offset") ?? "0",
      offset = Number(text),
      query = url.searchParams.get("q") ?? "";
    if (
      [...url.searchParams.keys()].some(
        (key) =>
          !["q", "offset"].includes(key) ||
          url.searchParams.getAll(key).length !== 1,
      ) ||
      query.length > 160 ||
      /[\u0000-\u001f\u007f]/u.test(query) ||
      !/^\d+$/u.test(text) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000
    )
      throw badInput();
    const result = await session.listGameVenues(query, offset);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  const sheet = /^\/api\/games\/([^/]+)\/sheet$/u.exec(url.pathname);
  const preparation = /^\/api\/games\/([^/]+)\/sheet\/preparation$/u.exec(
    url.pathname,
  );
  if (preparation) {
    const id = z.uuid().safeParse(preparation[1]);
    if (!id.success || url.search) throw badInput();
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const r = await session.getGameSheetPreparation(id.data);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  const sheetPdf = /^\/api\/games\/([^/]+)\/sheet\.pdf$/u.exec(url.pathname);
  if (sheetPdf) {
    const id = z.uuid().safeParse(sheetPdf[1]);
    if (!id.success || url.search) throw badInput();
    if (request.method !== "GET")
      throw new HttpError(405, "invalid_method", "Método não permitido.");
    const r = await session.getGameSheetPrint(id.data);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    // Until this very sheet version is the published result, the sheet is
    // partial: only finished periods are closed; final score, winner and end
    // time stay blank. A result published from a PDF, or from an older
    // version of the sheet, does not make the current sheet final.
    // Read as the panel: private championships and draft games count too.
    const publication = await session.getPublicationState(id.data, 0);
    if (!publication.ok)
      throw new HttpError(
        publication.status,
        publication.code,
        publication.message,
      );
    const published = publication.value.published;
    const final =
      published?.source.kind === "sheet" &&
      published.source.version === r.value.sheet.version;
    // A game decided by W.O. prints the absent team (FIBA 4.4.4, 20-0).
    const occurrence = await session.getGameOccurrence(id.data, 0);
    const effect = occurrence.ok ? occurrence.value.head?.effect : null;
    let forfeit: "home" | "away" | undefined;
    if (effect?.kind === "wo") {
      const game = await session.getGame(id.data);
      if (game.ok)
        forfeit =
          effect.winnerRegistrationId === game.value.home.id ? "away" : "home";
    }
    const model = buildPrintModel(r.value, { partial: !final, forfeit });
    const bytes = await renderScoresheetPdf(model, {
      logo: await organizerLogo(env, url, r.value),
    });
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${sheetFileName(r.value)}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (sheet && !url.search) {
    const id = z.uuid().safeParse(sheet[1]);
    if (!id.success) throw badInput();
    if (request.method === "GET") {
      const r = await session.getGameSheet(id.data);
      if (!r.ok) throw new HttpError(r.status, r.code, r.message);
      return jsonResponse(r.value);
    }
    if (request.method === "POST") {
      const command = await readMutationJson(request, saveSheetSchema, {
        origin: env.APP_ORIGIN,
        maxBytes: 524288,
      });
      if (command.gameId !== id.data) throw badInput();
      const r = await session.saveGameSheet(command);
      if (!r.ok) throw new HttpError(r.status, r.code, r.message);
      return jsonResponse(r.value);
    }
  }
  if (root && request.method === "GET") {
    if (
      [...url.searchParams.keys()].some(
        (k) =>
          ![
            "q",
            "offset",
            "disputeId",
            "sort",
            "direction",
            "teamId",
            "state",
            "date",
          ].includes(k) || url.searchParams.getAll(k).length !== 1,
      )
    )
      throw badInput();
    const dispute = z.uuid().safeParse(url.searchParams.get("disputeId")),
      query = url.searchParams.get("q") ?? "",
      text = url.searchParams.get("offset") ?? "0",
      offset = Number(text);
    if (
      !dispute.success ||
      query.length > 120 ||
      !/^\d+$/u.test(text) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000
    )
      throw badInput();
    const order = gameOrderSchema.safeParse({
      column: url.searchParams.get("sort") ?? "date",
      direction: url.searchParams.get("direction") ?? "asc",
    });
    const filters = gameListFiltersSchema.safeParse({
      teamId: url.searchParams.get("teamId"),
      state: url.searchParams.get("state"),
      date: url.searchParams.get("date"),
    });
    if (!order.success || !filters.success) throw badInput();
    const activeFilters =
      filters.data.teamId || filters.data.state || filters.data.date
        ? filters.data
        : undefined;
    const r = await session.listGames(
      dispute.data,
      query,
      offset,
      activeFilters ||
        url.searchParams.has("sort") ||
        url.searchParams.has("direction")
        ? order.data
        : undefined,
      activeFilters,
    );
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (root && request.method === "POST" && !url.search) {
    const r = await session.saveGame(
      await readMutationJson(request, saveGameSchema, {
        origin: env.APP_ORIGIN,
        maxBytes: 8192,
      }),
    );
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (!root && !sheet && request.method === "GET" && !url.search) {
    const id = z.uuid().safeParse(url.pathname.slice("/api/games/".length));
    if (!id.success) throw badInput();
    const r = await session.getGame(id.data);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  throw new HttpError(405, "invalid_method", "Método não permitido.");
}
/**
 * Organizer logos are static assets named after the organizer abbreviation
 * (`/organizers/<abbreviation>.png`); an organizer without one prints none.
 */
export async function organizerLogo(
  env: Env,
  url: URL,
  p: SheetPrint,
): Promise<Uint8Array | null> {
  const key = (p.organizer?.abbreviation ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  if (!key) return null;
  try {
    const res = await env.ASSETS.fetch(
      new Request(new URL(`/organizers/${key}.png`, url.origin)),
    );
    const type = res.headers.get("Content-Type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}
/** ASCII-only download name: "sumula-<date>-<home>-x-<away>.pdf". */
export function sheetFileName(p: SheetPrint): string {
  const slug = (v: string) =>
    v
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-|-$/gu, "")
      .slice(0, 40);
  return (
    ["sumula", p.game.date ?? "", slug(p.home.name), "x", slug(p.away.name)]
      .filter(Boolean)
      .join("-") + ".pdf"
  );
}
function badInput() {
  return new HttpError(
    400,
    "invalid_input",
    "Contexto inválido. Revise os dados do jogo.",
  );
}

import { z } from "zod";
import { publicReadTransport } from "../server/public-read";
import { sessionName } from "../access/cookie";
import { HttpError, jsonResponse, readMutationJson } from "../server/http";
import { finalizeSheetSchema, finalizePdfSchema } from "./finalization";
import { publishSheetSchema } from "./contract";
import { reviseTeamStatisticsSchema } from "./team-statistics-contract";
import { confirmGameStagesSchema } from "./stages-contract";
import { publishPdfSchema } from "./pdf-contract";
import { SupabasePublications } from "./provider";
import { SupabaseGames } from "../games/provider";
import { organizerLogo, sheetFileName } from "../games/routes";
import { buildPrintModel } from "../scoresheet/print-model";
import { renderScoresheetPdf } from "../scoresheet/print-pdf";
import { savePreparationSchema } from "./preparation-contract";
function badInput() {
  return new HttpError(
    400,
    "invalid_input",
    "Contexto de publicação inválido.",
  );
}
export async function publicationRoute(request: Request, env: Env, url: URL) {
  const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
  if (!name)
    throw new HttpError(
      401,
      "invalid_session",
      "Entre para acessar a área administrativa.",
    );
  const match = /^\/api\/games\/([^/]+)\/publication(\/.*)?$/u.exec(
    url.pathname,
  );
  const id = z.uuid().safeParse(match?.[1]);
  if (!match || !id.success) throw badInput();
  const tail = match[2] ?? "",
    session = env.SESSIONS.getByName(name);
  if (tail === "" && request.method === "GET") {
    if (
      [...url.searchParams.keys()].some(
        (k) => k !== "offset" || url.searchParams.getAll(k).length !== 1,
      )
    )
      throw badInput();
    const text = url.searchParams.get("offset") ?? "0",
      offset = Number(text);
    if (
      !/^\d+$/u.test(text) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000
    )
      throw badInput();
    const r = await session.getPublicationState(id.data, offset);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (url.search) throw badInput();
  const preparation = /^\/preparation\/([^/]+)$/u.exec(tail);
  if (preparation) {
    const sourceId = z.uuid().safeParse(preparation[1]);
    if (!sourceId.success) throw badInput();
    if (request.method === "GET") {
      const r = await session.getPdfPreparation(sourceId.data);
      if (!r.ok) throw new HttpError(r.status, r.code, r.message);
      if (r.value && r.value.publication.gameId !== id.data) throw badInput();
      return jsonResponse(r.value);
    }
    if (request.method === "POST") {
      const command = await readMutationJson(request, savePreparationSchema, {
        origin: env.APP_ORIGIN,
        maxBytes: 65536,
      });
      if (
        command.publication.gameId !== id.data ||
        command.publication.source.sourceId !== sourceId.data
      )
        throw badInput();
      const r = await session.savePdfPreparation(command);
      if (!r.ok) throw new HttpError(r.status, r.code, r.message);
      return jsonResponse(r.value);
    }
  }
  const version = /^\/versions\/([0-9]+)$/u.exec(tail);
  if (version && request.method === "GET") {
    const n = Number(version[1]);
    if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) throw badInput();
    const r = await session.getPublicationVersion(id.data, n);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (tail === "/team-statistics" && request.method === "POST") {
    const command = await readMutationJson(
      request,
      reviseTeamStatisticsSchema,
      { origin: env.APP_ORIGIN, maxBytes: 8192 },
    );
    if (command.gameId !== id.data) throw badInput();
    const r = await session.reviseTeamStatistics(command);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (
    (tail === "/finalize-sheet" || tail === "/finalize-pdf") &&
    request.method === "POST"
  ) {
    if (env.FLEXIBLE_COMPETITION !== "true")
      throw new HttpError(404, "not_found", "Página não encontrada.");
    if (tail === "/finalize-sheet") {
      const command = await readMutationJson(request, finalizeSheetSchema, {
        origin: env.APP_ORIGIN,
        maxBytes: 524288,
      });
      if (command.gameId !== id.data) throw badInput();
      const r = await session.finalizeSheet(command);
      if (!r.ok) throw new HttpError(r.status, r.code, r.message);
      return jsonResponse(r.value);
    }
    const command = await readMutationJson(request, finalizePdfSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 65536,
    });
    if (command.gameId !== id.data) throw badInput();
    const r = await session.finalizePdf(command);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (tail === "/sheet" && request.method === "POST") {
    const command = await readMutationJson(request, publishSheetSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 524288,
    });
    if (command.gameId !== id.data) throw badInput();
    const r = await session.publishSheet(command);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  if (tail === "/pdf" && request.method === "POST") {
    const command = await readMutationJson(request, publishPdfSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 65536,
    });
    if (command.gameId !== id.data) throw badInput();
    const r = await session.publishPdf(command);
    if (!r.ok) throw new HttpError(r.status, r.code, r.message);
    return jsonResponse(r.value);
  }
  throw new HttpError(405, "invalid_method", "Método não permitido.");
}
export async function publicGameRoute(request: Request, env: Env, url: URL) {
  if (request.method !== "GET")
    throw new HttpError(405, "invalid_method", "Método não permitido.");
  // Printable scoresheet of a published game (same PDF as the admin's).
  const pdf = /^\/api\/public\/games\/([^/]+)\/sheet\.pdf$/u.exec(url.pathname);
  if (pdf) {
    const gameId = z.uuid().safeParse(pdf[1]);
    if (!gameId.success || url.search) throw badInput();
    const print = await new SupabaseGames({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    }).getPublicSheetPrint(gameId.data);
    const bytes = await renderScoresheetPdf(buildPrintModel(print), {
      logo: await organizerLogo(env, url, print),
    });
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${sheetFileName(print)}"`,
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const match = /^\/api\/public\/games\/([^/]+)$/u.exec(url.pathname),
    id = z.uuid().safeParse(match?.[1]);
  if (!id.success || url.search) throw badInput();
  const provider = new SupabasePublications(
      {
        url: env.SUPABASE_URL,
        key: env.SUPABASE_PUBLISHABLE_KEY,
      },
      await publicReadTransport(request, env),
    ),
    r = await provider.getPublic(id.data);
  if (r === null)
    throw new HttpError(
      404,
      "public_not_found",
      "Resultado não publicado ou não encontrado.",
    );
  return jsonResponse(r);
}

/** Explicit administrative publication, never called when a game form is saved. */
export async function statisticsStageRoute(
  request: Request,
  env: Env,
  url: URL,
) {
  if (url.pathname !== "/api/statistics/stages" || url.search) throw badInput();
  if (request.method !== "POST")
    throw new HttpError(405, "invalid_method", "Método não permitido.");
  const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
  if (!name)
    throw new HttpError(
      401,
      "invalid_session",
      "Entre para acessar a área administrativa.",
    );
  const session = env.SESSIONS.getByName(name);
  const command = await readMutationJson(request, confirmGameStagesSchema, {
    origin: env.APP_ORIGIN,
    maxBytes: 32768,
  });
  const result = await session.confirmGameStages(command);
  if (!result.ok)
    throw new HttpError(result.status, result.code, result.message);
  return jsonResponse(result.value);
}

import {
  publicationRoute,
  publicGameRoute,
  statisticsStageRoute,
} from "../publication/routes";
import { publicStatisticsRoute } from "../statistics/routes";
import { publicCatalogRoute, publicSearchRoute } from "../public-ui/routes";
import { publicTeamsRoute } from "../team-statistics/routes";
import {
  publicPlayerProfileRoute,
  privatePlayerProfileRoute,
} from "../player-profile/routes";
import {
  achievementRoute,
  publicAchievementRoute,
} from "../achievements/routes";
import { regulationRoute, publicStandingsRoute } from "../regulation/routes";
import { decisionRoute } from "../regulation/decision-routes";
import { competitionSetupRoute } from "../regulation/setup-routes";
import { z } from "zod";
import {
  HttpError,
  jsonResponse,
  logUnexpectedError,
  readMutationJson,
} from "./http";
import { saveCompetitionSchema } from "../competition/contract";
import { competitionAdministrationRoute } from "../competition/administration-route";
import { publicDisputeStatusRoute } from "./public-read";
import { teamsRoute } from "../teams/routes";
import { gamesRoute } from "../games/routes";
import { pdfSourcesRoute } from "../boxscore/routes";
import { peopleRoute } from "../people/routes";
import { transferRoute } from "../people/transfer-routes";
import { rosterReuseRoute } from "../people/roster-reuse-routes";
import { textImportRoute } from "../text-import/routes";
import {
  cookieHeader,
  clearCookieHeader,
  hashName,
  newSessionCookie,
  sessionName,
} from "../access/cookie";
import { SupabaseAccess } from "../access/provider";
export { SessionStore } from "../access/durable";

const credentialsSchema = z
  .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
  .strict();
const passwordRequestSchema = z.object({ email: z.email().max(254) }).strict();
const passwordUpdateSchema = z
  .object({
    fragment: z.string().min(1).max(20480),
    password: z.string().min(8).max(256),
  })
  .strict();
const emptySchema = z.object({}).strict();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      const url = new URL(request.url);
      if (url.origin !== env.APP_ORIGIN)
        throw new HttpError(421, "invalid_host", "Endereço inválido.");
      if (url.pathname === "/api/health" && request.method === "GET")
        response = jsonResponse({ ok: true });
      else if (url.pathname.startsWith("/api/competition-administration/"))
        response = await competitionAdministrationRoute(request, env, url);
      else if (url.pathname.startsWith("/api/public/dispute-status/"))
        response = await publicDisputeStatusRoute(request, env, url);
      else if (url.pathname === "/api/public/discovery")
        response = await publicSearchRoute(request, env, url);
      else if (
        ["/api/public/catalog", "/api/public/search"].includes(url.pathname)
      )
        response = await publicCatalogRoute(request, env, url);
      else if (url.pathname.startsWith("/api/public/standings/"))
        response = await publicStandingsRoute(request, env, url);
      else if (url.pathname === "/api/session" && !url.search)
        response = await sessionRoute(request, env);
      else if (
        (url.pathname === "/api/password" ||
          url.pathname === "/api/password/request") &&
        !url.search
      )
        response = await passwordRoute(request, env, url.pathname);
      else if (
        url.pathname === "/api/public/teams" ||
        url.pathname.startsWith("/api/public/teams/")
      )
        response = await publicTeamsRoute(request, env, url);
      else if (
        url.pathname === "/api/public/players" ||
        url.pathname.startsWith("/api/public/players/")
      )
        response = await publicPlayerProfileRoute(request, env, url);
      else if (
        url.pathname === "/api/public/statistics" ||
        url.pathname.startsWith("/api/public/statistics/")
      )
        response = await publicStatisticsRoute(request, env, url);
      else if (
        url.pathname === "/api/public/achievements" ||
        url.pathname.startsWith("/api/public/achievements/")
      )
        response = await publicAchievementRoute(request, env, url);
      else if (
        url.pathname === "/api/achievements" ||
        url.pathname.startsWith("/api/achievements/")
      )
        response = await achievementRoute(request, env, url);
      else if (
        url.pathname === "/api/public/games" ||
        url.pathname.startsWith("/api/public/games/")
      )
        response = await publicGameRoute(request, env, url);
      else if (url.pathname === "/api/statistics/stages")
        response = await statisticsStageRoute(request, env, url);
      else if (/^\/api\/games\/[^/]+\/publication(?:\/|$)/u.test(url.pathname))
        response = await publicationRoute(request, env, url);
      else if (
        /^\/api\/(?:games\/[^/]+\/occurrence|registrations\/[^/]+\/withdrawal)(?:\/|$)/u.test(
          url.pathname,
        )
      )
        response = await decisionRoute(request, env, url);
      else if (
        url.pathname === "/api/regulations" ||
        url.pathname.startsWith("/api/regulations/")
      )
        response = await regulationRoute(request, env, url);
      else if (url.pathname.startsWith("/api/competition-setups/"))
        response = await competitionSetupRoute(request, env, url);
      else if (
        url.pathname === "/api/pdf-sources" ||
        url.pathname.startsWith("/api/pdf-sources/")
      )
        response = await pdfSourcesRoute(request, env, url);
      else if (
        url.pathname === "/api/games" ||
        url.pathname.startsWith("/api/games/")
      )
        response = await gamesRoute(request, env, url);
      else if (
        url.pathname === "/api/text-import" ||
        url.pathname.startsWith("/api/text-import/")
      )
        response = await textImportRoute(request, env, url);
      else if (/^\/api\/roster\/[^/]+\/transfer(?:\/|$)/u.test(url.pathname))
        response = await transferRoute(request, env, url);
      else if (
        url.pathname === "/api/roster/reuse" ||
        url.pathname.startsWith("/api/roster/reuse/")
      )
        response = await rosterReuseRoute(request, env, url);
      else if (
        url.pathname === "/api/people/profile-batch" ||
        /^\/api\/people\/[^/]+\/profile(?:\/|$)/u.test(url.pathname)
      )
        response = await privatePlayerProfileRoute(request, env, url);
      else if (
        ["/api/people", "/api/roster", "/api/staff"].some(
          (p) => url.pathname === p || url.pathname.startsWith(`${p}/`),
        )
      )
        response = await peopleRoute(request, env, url);
      else if (
        ["/api/teams", "/api/registrations"].some(
          (p) => url.pathname === p || url.pathname.startsWith(`${p}/`),
        )
      )
        response = await teamsRoute(request, env, url);
      else if (
        url.pathname === "/api/competitions" ||
        url.pathname.startsWith("/api/competitions/")
      )
        response = await competitionRoute(request, env, url);
      else if (!["GET", "HEAD"].includes(request.method))
        throw new HttpError(405, "invalid_method", "Método não permitido.");
      else if (!url.pathname.startsWith("/api/")) {
        if (url.pathname === "/") url.pathname = "/publico.html";
        else if (["/admin", "/admin/"].includes(url.pathname))
          url.pathname = "/foundation.html";
        response = await env.ASSETS.fetch(new Request(url, request));
        if (
          env.FLEXIBLE_COMPETITION === "true" &&
          url.pathname === "/foundation.html" &&
          response.ok &&
          response.headers.get("Content-Type")?.includes("text/html")
        )
          response = new HTMLRewriter()
            .on("head", {
              element(element) {
                element.append(
                  '<meta name="bb-flexible-competition" content="true">',
                  { html: true },
                );
              },
            })
            .transform(response);
      } else
        response = jsonResponse(
          { error: { code: "not_found", message: "Página não encontrada." } },
          404,
        );
    } catch (error) {
      if (!(error instanceof HttpError))
        logUnexpectedError("worker", error, {
          method: request.method,
          path: new URL(request.url).pathname,
        });
      const known =
        error instanceof HttpError
          ? error
          : new HttpError(
              503,
              "access_unavailable",
              "O acesso está indisponível no momento. Tente novamente.",
            );
      response = jsonResponse(
        { error: { code: known.code, message: known.message } },
        known.status,
      );
      // The scoresheet PDF opens in its own tab, where a failure is read by a
      // person and not by the app.
      if (
        request.headers.get("Sec-Fetch-Dest") === "document" &&
        new URL(request.url).pathname.endsWith("/sheet.pdf")
      )
        response = new Response(known.message, {
          status: known.status,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      if (
        (known.status === 401 ||
          (known.status === 403 && known.code !== "action_forbidden")) &&
        request.method !== "POST"
      )
        response.headers.set("Set-Cookie", clearCookieHeader());
    }
    response = new Response(response.body, response);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    return response;
  },
} satisfies ExportedHandler<Env>;

async function competitionRoute(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response> {
  const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
  if (!name)
    throw new HttpError(
      401,
      "invalid_session",
      "Entre para acessar a área administrativa.",
    );
  const session = env.SESSIONS.getByName(name);
  const root = url.pathname === "/api/competitions";
  if (root && request.method === "GET") {
    const allowed = ["q", "offset"];
    if (
      [...url.searchParams.keys()].some(
        (k) => !allowed.includes(k) || url.searchParams.getAll(k).length !== 1,
      )
    )
      throw badContext();
    const query = url.searchParams.get("q") ?? "";
    const offsetText = url.searchParams.get("offset") ?? "0";
    const offset = Number(offsetText);
    if (
      query.length > 120 ||
      !/^\d+$/.test(offsetText) ||
      !Number.isSafeInteger(offset) ||
      offset > 100000
    )
      throw badContext();
    const result = await session.listCompetitions(query, offset);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  if (root && request.method === "POST" && !url.search) {
    const command = await readMutationJson(request, saveCompetitionSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 262144,
    });
    const result = await session.saveCompetition(command);
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  if (
    !root &&
    request.method === "GET" &&
    (!url.search || url.search === "?organizer=1")
  ) {
    const id = z
      .uuid()
      .safeParse(url.pathname.slice("/api/competitions/".length));
    if (!id.success) throw badContext();
    const result = await session.getCompetition(
      id.data,
      url.search === "?organizer=1",
    );
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse(result.value);
  }
  throw new HttpError(405, "invalid_method", "Método não permitido.");
}
function badContext() {
  return new HttpError(
    400,
    "invalid_input",
    "Contexto inválido. Revise os dados.",
  );
}

async function sessionRoute(request: Request, env: Env): Promise<Response> {
  if (request.method === "POST") {
    const credentials = await readMutationJson(request, credentialsSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 4096,
    });
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    for (const value of [
      `ip:${ip}`,
      `account:${credentials.email.toLowerCase()}`,
    ]) {
      const result = await env.LOGIN_LIMITER.limit({
        key: await hashName(value),
      });
      if (!result.success)
        throw new HttpError(
          429,
          "too_many_attempts",
          "Muitas tentativas. Aguarde um minuto e tente novamente.",
        );
    }
    const cookie = await newSessionCookie(env.SESSION_ENCRYPTION_KEY);
    const result = await env.SESSIONS.getByName(await hashName(cookie)).create(
      credentials,
    );
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    const previous = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
    if (previous) {
      const closed = await env.SESSIONS.getByName(previous).close();
      if (!closed.ok) {
        await env.SESSIONS.getByName(await hashName(cookie)).close();
        throw new HttpError(closed.status, closed.code, closed.message);
      }
    }
    const response = jsonResponse({
      authenticated: true,
      role: result.value.role,
    });
    response.headers.set("Set-Cookie", cookieHeader(cookie));
    return response;
  }
  if (request.method === "DELETE") {
    await readMutationJson(request, emptySchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 64,
    });
    const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
    if (name) {
      const closed = await env.SESSIONS.getByName(name).close();
      if (!closed.ok)
        throw new HttpError(closed.status, closed.code, closed.message);
      if (!closed.value)
        console.warn(
          JSON.stringify({ event: "upstream_logout_not_confirmed" }),
        );
    }
    return new Response(null, {
      status: 204,
      headers: {
        "Set-Cookie": clearCookieHeader(),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (request.method === "GET") {
    const name = await sessionName(request, env.SESSION_ENCRYPTION_KEY);
    if (!name)
      throw new HttpError(
        401,
        "invalid_session",
        "Entre para acessar a área administrativa.",
      );
    const result = await env.SESSIONS.getByName(name).actor();
    if (!result.ok)
      throw new HttpError(result.status, result.code, result.message);
    return jsonResponse({ authenticated: true, role: result.value.role });
  }
  throw new HttpError(405, "invalid_method", "Método não permitido.");
}

async function passwordRoute(
  request: Request,
  env: Env,
  pathname: "/api/password" | "/api/password/request",
): Promise<Response> {
  if (request.method !== "POST")
    throw new HttpError(405, "invalid_method", "Método não permitido.");
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const auth = new SupabaseAccess({
    url: env.SUPABASE_URL,
    key: env.SUPABASE_PUBLISHABLE_KEY,
  });
  if (pathname === "/api/password/request") {
    const body = await readMutationJson(request, passwordRequestSchema, {
      origin: env.APP_ORIGIN,
      maxBytes: 1024,
    });
    for (const value of [
      `pw-req:ip:${ip}`,
      `pw-req:account:${body.email.toLowerCase()}`,
    ]) {
      const result = await env.LOGIN_LIMITER.limit({
        key: await hashName(value),
      });
      if (!result.success)
        throw new HttpError(
          429,
          "too_many_attempts",
          "Muitas tentativas. Aguarde um minuto e tente novamente.",
        );
    }
    await auth.requestPasswordRecovery(body.email, env.APP_ORIGIN);
    return jsonResponse({ ok: true });
  }
  const body = await readMutationJson(request, passwordUpdateSchema, {
    origin: env.APP_ORIGIN,
    maxBytes: 24576,
  });
  const limited = await env.LOGIN_LIMITER.limit({
    key: await hashName(`pw-set:ip:${ip}`),
  });
  if (!limited.success)
    throw new HttpError(
      429,
      "too_many_attempts",
      "Muitas tentativas. Aguarde um minuto e tente novamente.",
    );
  const params = new URLSearchParams(
    body.fragment.startsWith("#") ? body.fragment.slice(1) : body.fragment,
  );
  const type = params.get("type");
  const tokenType = params.get("token_type")?.toLowerCase();
  const token = params.get("access_token");
  if (
    (type !== "recovery" && type !== "invite") ||
    (tokenType && tokenType !== "bearer") ||
    !token ||
    token.length > 16384
  )
    throw new HttpError(
      401,
      "invalid_recovery_link",
      "Este link é inválido ou expirou. Solicite um novo link para definir sua senha.",
    );
  await auth.authorize(token);
  await auth.updatePassword(token, body.password);
  await auth.signOut(token).catch(() => undefined);
  return jsonResponse({ ok: true });
}

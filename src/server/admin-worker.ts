import { WorkerEntrypoint } from "cloudflare:workers";
import { SumulaIntake } from "../sumula/integration";
import worker from "./worker";
import { originAliasRedirect } from "./origin-alias";
export { SessionStore } from "../access/durable";

/**
 * Entry for the electronic scoresheet, reachable only through a service binding.
 * Without the secret the integration stays off.
 */
export class Sumula extends WorkerEntrypoint<Env & { SUMULA_KEY?: string }> {
  private get intake() {
    if (!this.env.SUMULA_KEY) throw new Error("Integração desligada na Base.");
    return new SumulaIntake({
      url: this.env.SUPABASE_URL,
      key: this.env.SUPABASE_PUBLISHABLE_KEY,
      secret: this.env.SUMULA_KEY,
    });
  }
  receiveGame(input: unknown) {
    return this.intake.receiveGame(input);
  }
  searchAthletes(input: unknown) {
    return this.intake.searchAthletes(input);
  }
  registerAthlete(input: unknown) {
    return this.intake.registerAthlete(input);
  }
}

export default {
  async fetch(
    request: Request,
    env: Env & { BDB_SOURCE?: string; APP_ALIAS?: string },
  ) {
    const alias = originAliasRedirect(request, env);
    if (alias) return alias;
    const url = new URL(request.url);
    if (
      url.origin === env.APP_ORIGIN &&
      url.pathname === "/" &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      url.pathname = "/admin";
      request = new Request(url, request);
    }
    const upstream = await worker.fetch(request, env);
    const response = new Response(upstream.body, upstream);
    if (env.BDB_SOURCE) response.headers.set("X-Bdb-Source", env.BDB_SOURCE);
    return response;
  },
};

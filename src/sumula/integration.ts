import { z } from "zod";
import { providerJson, unavailable } from "../access/provider";
import { publicGameSchema } from "../publication/contract";
import {
  sumulaAthleteSchema,
  sumulaGameSchema,
  sumulaPersonSchema,
  sumulaSearchSchema,
  type Found,
  type Received,
  type Refusal,
  type Registered,
  type SumulaGame,
} from "./contract";

const refusals: Record<string, (who: string) => string> = {
  sumula_context: () =>
    "A categoria, as equipes ou o jogo não foram encontrados na Base.",
  sumula_already_published: () =>
    "A Base já tem um resultado lançado para este jogo.",
  sumula_decided: () =>
    "A Base já tem uma decisão administrativa para este jogo.",
  sumula_athlete_unknown: (who) =>
    `O atleta de número ${who} não foi encontrado na Base.`,
  sumula_athlete_other_team: (who) =>
    `${who} está em outra equipe deste campeonato na Base.`,
  sumula_jersey_taken: (who) =>
    `O número de ${who} já é de outro atleta no elenco da Base.`,
  dispute_closed: () => "O campeonato está concluído ou cancelado na Base.",
  sumula_invalid: () => "A Base não aceitou os dados enviados.",
};
const refuse = (code: string, who = ""): Refusal => ({
  ok: false,
  code,
  message: refusals[code](who),
});
const failure = z.object({
  message: z.string(),
  details: z.string().nullish(),
});

/** Same invariants the public pages demand, before anything is written. */
export function acceptSumulaGame(input: unknown): SumulaGame | null {
  const parsed = sumulaGameSchema.safeParse(input);
  if (!parsed.success) return null;
  const game = parsed.data;
  const blank = "00000000-0000-4000-8000-000000000000";
  const person = (id: string) => ({ id, name: "-", nickname: null });
  const team = (registrationId: string) => ({
    registrationId,
    name: "-",
    team: { id: blank, name: "-", abbreviation: null },
  });
  const staff = (side: "home" | "away") => {
    const id = game.players.find((p) => p.side === side && p.captain)?.personId;
    const captain = id ? person(id) : null;
    const { coach, assistant } = game.staff[side];
    return {
      captain,
      coach: coach ? person(blank) : captain,
      assistant: assistant ? person(blank) : null,
      captainIsCoach: coach === null,
    };
  };
  const project = (details: SumulaGame["details"]) =>
    publicGameSchema.safeParse({
      id: game.id,
      disputeId: game.disputeId,
      version: 1,
      publishedAt: "2026-01-01T00:00:00Z",
      gameVersion: 1,
      sheetUrl: game.url,
      context: {
        championshipId: blank,
        name: "-",
        seasonId: blank,
        year: 2026,
        gender: "feminino",
        category: "-",
        division: null,
      },
      game: {
        date: game.date,
        time: game.time,
        timeZone: "America/Sao_Paulo",
        venue: game.venue,
        number: game.number,
        home: team(game.homeRegistrationId),
        away: team(game.awayRegistrationId),
      },
      source: {
        kind: "sheet",
        version: game.version,
        rulesVersion: "FIBA_2026",
      },
      staff: { home: staff("home"), away: staff("away") },
      facts: {
        rulesVersion: "FIBA_2026",
        periods: game.periods,
        teams: game.teams,
        players: game.players.map(({ personId, ...facts }) => ({
          ...facts,
          person: person(personId),
          registrationId:
            facts.side === "home"
              ? game.homeRegistrationId
              : game.awayRegistrationId,
        })),
      },
      details,
    }).success;
  if (project(game.details)) return game;
  // The result stands on its own; only the split by period is left out.
  return project(null) ? { ...game, details: null } : null;
}

export class SumulaIntake {
  constructor(
    private readonly config: { url: string; key: string; secret: string },
    private readonly send: typeof fetch = (url, init) => fetch(url, init),
  ) {}

  async receiveGame(input: unknown): Promise<Received> {
    const game = acceptSumulaGame(input);
    if (!game) return refuse("sumula_invalid");
    return this.call(
      "sumula_receive_game",
      { p_game: game },
      z
        .object({
          gameId: z.uuid(),
          version: z.number(),
          repeated: z.boolean(),
        })
        .strict(),
      (value) => ({ ok: true, ...value }),
    );
  }
  async searchAthletes(input: unknown): Promise<Found> {
    const query = sumulaSearchSchema.safeParse(input);
    if (!query.success) return refuse("sumula_invalid");
    return this.call(
      "sumula_search_athletes",
      { p_query: query.data.query, p_sex: query.data.sex },
      z.array(sumulaPersonSchema),
      (athletes) => ({ ok: true, athletes }),
    );
  }
  async registerAthlete(input: unknown): Promise<Registered> {
    const athlete = sumulaAthleteSchema.safeParse(input);
    if (!athlete.success) return refuse("sumula_invalid");
    return this.call(
      "sumula_register_athlete",
      { p_athlete: athlete.data },
      z
        .object({
          id: z.uuid().nullable(),
          similar: z.array(sumulaPersonSchema),
        })
        .strict(),
      (value) => ({ ok: true, ...value }),
    );
  }

  /** Refusals come back as data; anything else throws, so the sender tries again. */
  private async call<T, R>(
    name: string,
    body: object,
    schema: z.ZodType<T>,
    accept: (value: T) => R,
  ): Promise<R | Refusal> {
    const response = await this.send(`${this.config.url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: this.config.key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_key: this.config.secret, ...body }),
      signal: AbortSignal.timeout(20_000),
    });
    const value: unknown = await providerJson(response);
    if (response.ok) {
      const parsed = schema.safeParse(value);
      if (!parsed.success) throw unavailable();
      return accept(parsed.data);
    }
    const error = failure.safeParse(value);
    if (error.success && Object.hasOwn(refusals, error.data.message))
      return refuse(error.data.message, error.data.details ?? "");
    throw unavailable();
  }
}

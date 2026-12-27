import type { GameListFilters, GameOrder } from "../games/contract";
import { SupabasePublications } from "../publication/provider";
import type { ReviseTeamStatistics } from "../publication/team-statistics-contract";
import { SupabaseAchievements } from "../achievements/provider";
import {
  completeDisputeSchema,
  sameCompletion,
  type CompleteDispute,
} from "../achievements/completion";
import {
  saveAchievementDraftSchema,
  type SaveAchievementDraft,
} from "../achievements/draft-contract";
import {
  confirmAchievementsSchema,
  type ConfirmAchievements,
} from "../achievements/publication-contract";
import { previewAchievementsSchema } from "../achievements/view-contract";
import { SupabaseRegulations } from "../regulation/provider";
import { SupabaseCompetitionSetups } from "../regulation/setup-provider";
import {
  saveCompetitionSetupSchema,
  type SaveCompetitionSetup,
} from "../regulation/setup-contract";
import {
  saveRegulationDraftSchema,
  type SaveRegulationDraft,
} from "../regulation/draft-contract";
import { SupabasePublicStandings } from "../regulation/public-provider";
import {
  confirmStandingsSchema,
  type ConfirmStandings,
} from "../regulation/publication-contract";
import { SupabaseDecisions } from "../regulation/decision-provider";
import {
  saveGameOccurrenceSchema,
  type SaveGameOccurrence,
} from "../regulation/occurrence-contract";
import {
  saveRegistrationWithdrawalSchema,
  type SaveRegistrationWithdrawal,
} from "../regulation/withdrawal-contract";
import {
  saveRegulationSchema,
  type SaveRegulation,
} from "../regulation/persistence-contract";
import {
  previewRegulationSchema,
  type PreviewRegulation,
} from "../regulation/view-contract";
import type { PublishSheet } from "../publication/contract";
import type { PublishPdf } from "../publication/pdf-contract";
import type { ConfirmGameStages } from "../publication/stages-contract";
import { SupabasePeople } from "../people/provider";
import { SupabasePlayerProfiles } from "../player-profile/provider";
import {
  confirmPlayerProfileSchema,
  type ConfirmPlayerProfile,
} from "../player-profile/contract";
import { SupabaseTransfers } from "../people/transfer-provider";
import { SupabaseRosterReuse } from "../people/roster-reuse-provider";
import {
  applyRosterReuseSchema,
  type ApplyRosterReuse,
} from "../people/roster-reuse-contract";
import {
  saveTransferSchema,
  type SaveTransfer,
} from "../people/transfer-contract";
import { SupabaseTextImport } from "../text-import/provider";
import {
  saveTextReviewSchema,
  confirmTextRowSchema,
  prepareTextTargetSchema,
  type SaveTextReview,
  type ConfirmTextRow,
  type PrepareTextTarget,
} from "../text-import/contract";
import {
  matchingRequestSchema,
  type MatchingRequest,
} from "../text-import/matching-contract";
import { savePersonSchema, type SavePerson } from "../people/contract";
import { saveRosterSchema, type SaveRoster } from "../people/roster-contract";
import { saveStaffSchema, type SaveStaff } from "../people/staff-contract";
import { DurableObject } from "cloudflare:workers";
import { HttpError, logUnexpectedError } from "../server/http";
import {
  actionForbidden,
  SupabaseAccess,
  type Actor,
  type Credentials,
} from "./provider";
import { PersistentSession, type SessionRecord } from "./session";
import { SupabaseCompetitions } from "../competition/provider";
import { SupabaseTeams } from "../teams/provider";
import {
  registrationRemovalSchema,
  type RegistrationRemoval,
} from "../teams/removal-contract";
import { SupabaseGames } from "../games/provider";
import {
  saveGameVisibilitySchema,
  type SaveGameVisibility,
} from "../games/visibility-contract";
import { SupabaseOfficiating } from "../games/officiating-provider";
import {
  saveGameEditorSchema,
  type SaveGameEditor,
} from "../games/officiating-contract";
import { SupabasePdfSources } from "../boxscore/provider";
import {
  setupPdfReviewSchema,
  type SetupPdfReview,
} from "../boxscore/setup-contract";
import { SupabasePdfOriginals } from "../boxscore/storage";
import { extractSupportedPdf } from "../boxscore/extract";
import { pdfRejection } from "../boxscore/failure";
import { pdfUploadMetadata, readPdfBody } from "../boxscore/upload";
import {
  preparePdfSourceSchema,
  savePdfReviewSchema,
  type SavePdfReview,
} from "../boxscore/source-contract";
import { saveGameSchema, type SaveGame } from "../games/contract";
import { saveSheetSchema, type SaveSheet } from "../games/sheet-contract";
import {
  saveTeamSchema,
  saveRegistrationSchema,
  type SaveTeam,
  type SaveRegistration,
} from "../teams/contract";
import {
  saveCompetitionSchema,
  type SaveCompetition,
} from "../competition/contract";

import {
  disputeAdministrationCommandSchema,
  saveCompetitionAdministrationSchema,
  type DisputeAdministrationCommand,
  type SaveCompetitionAdministration,
} from "../competition/administration-contract";
import type { Json } from "../server/database.types";

import {
  disputeListQuerySchema,
  type DisputeListQuery,
} from "../competition/catalog-contract";

type RpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; code: string; message: string };

export class SessionStore extends DurableObject<Env> {
  private readonly session: PersistentSession;
  private readonly competitions: SupabaseCompetitions;
  private readonly teams: SupabaseTeams;
  private readonly games: SupabaseGames;
  private readonly officiating: SupabaseOfficiating;
  private readonly publications: SupabasePublications;
  private readonly regulations: SupabaseRegulations;
  private readonly competitionSetups: SupabaseCompetitionSetups;
  private readonly publicStandings: SupabasePublicStandings;
  private readonly decisions: SupabaseDecisions;
  private readonly pdfSources: SupabasePdfSources;
  private readonly pdfOriginals: SupabasePdfOriginals;
  private readonly people: SupabasePeople;
  private readonly playerProfiles: SupabasePlayerProfiles;
  private readonly transfers: SupabaseTransfers;
  private readonly rosterReuse: SupabaseRosterReuse;
  private readonly achievements: SupabaseAchievements;
  private readonly textImport: SupabaseTextImport;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.competitionSetups = new SupabaseCompetitionSetups({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.playerProfiles = new SupabasePlayerProfiles({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.achievements = new SupabaseAchievements(
      {
        url: env.SUPABASE_URL,
        key: env.SUPABASE_PUBLISHABLE_KEY,
      },
      undefined,
      env.FLEXIBLE_COMPETITION === "true" ? this.competitionSetups : undefined,
    );
    this.transfers = new SupabaseTransfers({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.rosterReuse = new SupabaseRosterReuse({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.decisions = new SupabaseDecisions({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.regulations = new SupabaseRegulations({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.publicStandings = new SupabasePublicStandings({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
      flexible: env.FLEXIBLE_COMPETITION === "true",
    });
    this.pdfSources = new SupabasePdfSources({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.pdfOriginals = new SupabasePdfOriginals({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.publications = new SupabasePublications({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.games = new SupabaseGames({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.officiating = new SupabaseOfficiating({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.textImport = new SupabaseTextImport({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.people = new SupabasePeople({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.teams = new SupabaseTeams({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.competitions = new SupabaseCompetitions({
      url: env.SUPABASE_URL,
      key: env.SUPABASE_PUBLISHABLE_KEY,
    });
    this.session = new PersistentSession(
      {
        read: () => ctx.storage.get<SessionRecord>("session"),
        save: async (record) => {
          await ctx.storage.put("session", record);
          await ctx.storage.setAlarm(record.expiresAt);
        },
        clear: async () => {
          await ctx.storage.deleteAlarm();
          await ctx.storage.deleteAll();
        },
      },
      new SupabaseAccess({
        url: env.SUPABASE_URL,
        key: env.SUPABASE_PUBLISHABLE_KEY,
      }),
      env.SESSION_ENCRYPTION_KEY,
      Date.now,
      (timing) =>
        console.info(
          JSON.stringify({ kind: "private_operation_timing", ...timing }),
        ),
    );
  }

  private requireAdmin(actor: Actor) {
    if (actor.role !== "admin") throw actionForbidden();
  }

  create(credentials: Credentials) {
    return safely(() => this.session.create(credentials));
  }
  actor() {
    return safely(() => this.session.actor());
  }
  close() {
    return safely(() => this.session.close());
  }
  listAdminDisputes(query: DisputeListQuery) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.competitions.listDisputes(
          accessToken,
          disputeListQuerySchema.parse(query),
        ),
      ),
    );
  }
  getDisputeAdministration(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.competitions.getAdministration(accessToken, id),
      ),
    );
  }
  saveDisputeAdministration(command: DisputeAdministrationCommand) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.competitions.saveAdministration(
          accessToken,
          disputeAdministrationCommandSchema.parse(command),
        );
      }),
    );
  }
  saveCompetitionAdministration(command: SaveCompetitionAdministration) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.competitions.saveWithAdministration(
          accessToken,
          saveCompetitionAdministrationSchema.parse(command),
        );
      }),
    );
  }
  readTestDispute(id: string, operation: string, args: string) {
    return safely(() =>
      this.session.runAuthorized(async ({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return JSON.stringify(
          await this.competitions.readTestDispute(
            accessToken,
            id,
            operation,
            JSON.parse(args) as Json,
          ),
        );
      }),
    );
  }
  listCompetitions(query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.competitions.list(accessToken, query, offset),
      ),
    );
  }
  listCompetitionOrganizers(query: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.competitions.listOrganizers(accessToken, query),
      ),
    );
  }
  getCompetition(id: string, includeOrganizer = false) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        includeOrganizer
          ? this.competitions.getWithOrganizer(accessToken, id)
          : this.competitions.get(accessToken, id),
      ),
    );
  }
  saveCompetition(command: SaveCompetition) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.competitions.save(
          accessToken,
          saveCompetitionSchema.parse(command),
        );
      }),
    );
  }

  listPersons(
    query: string,
    kind: "all" | "athlete" | "coach",
    offset: number,
  ) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.listPersons(accessToken, query, kind, offset),
      ),
    );
  }
  getPerson(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.getPerson(accessToken, id),
      ),
    );
  }
  listInitialPlayerCards(after: string | null) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.playerProfiles.listInitialCards(accessToken, after);
      }),
    );
  }
  getPlayerProfileWorkspace(id: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.playerProfiles.getWorkspace(accessToken, id, offset),
      ),
    );
  }
  getPlayerProfileVersion(id: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.playerProfiles.getVersion(accessToken, id, version),
      ),
    );
  }
  confirmPlayerProfile(command: ConfirmPlayerProfile) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.playerProfiles.confirm(
          accessToken,
          confirmPlayerProfileSchema.parse(command),
        ),
      ),
    );
  }
  savePerson(command: SavePerson) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.savePerson(accessToken, savePersonSchema.parse(command)),
      ),
    );
  }
  listRoster(registrationId: string, activeOnly: boolean, offset: number) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) =>
          this.people.listRoster(
            accessToken,
            registrationId,
            activeOnly,
            offset,
          ),
        "roster.list",
      ),
    );
  }
  getRoster(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.getRoster(accessToken, id),
      ),
    );
  }
  saveRoster(command: SaveRoster, ageWarnings = false) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.saveRoster(
          accessToken,
          saveRosterSchema.parse(command),
          ageWarnings,
        ),
      ),
    );
  }
  listStaff(registrationId: string, activeOnly: boolean, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.listStaff(accessToken, registrationId, activeOnly, offset),
      ),
    );
  }
  getStaff(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.people.getStaff(accessToken, id),
      ),
    );
  }
  saveStaff(command: SaveStaff) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.people.saveStaff(
          accessToken,
          saveStaffSchema.parse(command),
        );
      }),
    );
  }

  listTextReviews(disputeId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.list(accessToken, disputeId, offset);
      }),
    );
  }
  getTextReview(id: string, ageWarnings = false) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.get(accessToken, id, ageWarnings);
      }, "import.review"),
    );
  }
  saveTextReview(command: SaveTextReview) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.save(
          accessToken,
          saveTextReviewSchema.parse(command),
        );
      }),
    );
  }
  prepareTextTarget(command: PrepareTextTarget) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.prepare(
          accessToken,
          prepareTextTargetSchema.parse(command),
        );
      }),
    );
  }
  confirmTextRow(command: ConfirmTextRow, ageWarnings = false) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.confirm(
          accessToken,
          confirmTextRowSchema.parse(command),
          ageWarnings,
        );
      }, "import.confirm"),
    );
  }
  matchImportPlayers(query: MatchingRequest) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.match(
          accessToken,
          matchingRequestSchema.parse(query),
        );
      }),
    );
  }
  getImportPerson(
    id: string,
    disputeId: string,
    registrationId: string | null,
  ) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.textImport.person(
          accessToken,
          id,
          disputeId,
          registrationId,
        );
      }),
    );
  }

  async alarm() {
    const record = await this.ctx.storage.get<SessionRecord>("session");
    if (record && record.expiresAt > Date.now())
      await this.ctx.storage.setAlarm(record.expiresAt);
    else await this.session.close();
  }

  listTeams(query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.teams.teams(accessToken, query, offset),
      ),
    );
  }
  listGames(
    disputeId: string,
    query: string,
    offset: number,
    order?: GameOrder,
    filters?: GameListFilters,
  ) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.list(accessToken, disputeId, query, offset, order, filters),
      ),
    );
  }
  listGameVenues(query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.listVenues(accessToken, query, offset),
      ),
    );
  }
  listGameRounds(disputeId: string, query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.listRounds(accessToken, disputeId, query, offset),
      ),
    );
  }
  listGameOfficials(query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.officiating.list(accessToken, query, offset),
      ),
    );
  }
  getGameEditor(id: string) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) => this.officiating.get(accessToken, id),
        "game.read",
      ),
    );
  }
  saveGameEditor(command: SaveGameEditor) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) =>
          this.officiating.save(
            accessToken,
            saveGameEditorSchema.parse(command),
            this.env.FLEXIBLE_COMPETITION === "true",
          ),
        "game.save",
      ),
    );
  }
  getGame(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.get(accessToken, id),
      ),
    );
  }
  saveGame(command: SaveGame) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.save(accessToken, saveGameSchema.parse(command)),
      ),
    );
  }
  getGameEditAccess(gameId: string) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) => this.games.getEditAccess(accessToken, gameId),
        "game.read",
      ),
    );
  }
  getGameVisibility(gameId: string) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) => this.games.getVisibility(accessToken, gameId),
        "game.read",
      ),
    );
  }
  saveGameVisibility(command: SaveGameVisibility) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) =>
          this.games.saveVisibility(
            accessToken,
            saveGameVisibilitySchema.parse(command),
          ),
        "game.save",
      ),
    );
  }
  confirmGameStages(command: ConfirmGameStages) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.confirmStages(accessToken, command);
      }),
    );
  }
  getPublicationState(gameId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.publications.getState(accessToken, gameId, offset),
      ),
    );
  }
  getAchievementWorkspace(
    disputeId: string,
    draftOffset: number,
    publicationOffset: number,
  ) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.getWorkspace(
          accessToken,
          disputeId,
          draftOffset,
          publicationOffset,
        );
      }),
    );
  }
  getAchievementCandidates(disputeId: string, q: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.getCandidates(
          accessToken,
          disputeId,
          q,
          offset,
        );
      }),
    );
  }
  getAchievementDraftVersion(disputeId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.getDraftVersion(
          accessToken,
          disputeId,
          version,
        );
      }),
    );
  }
  getAchievementPublicationVersion(disputeId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.getPublicationVersion(
          accessToken,
          disputeId,
          version,
        );
      }),
    );
  }
  previewAchievements(command: unknown) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.preview(
          accessToken,
          previewAchievementsSchema.parse(command),
        );
      }),
    );
  }
  getDisputeCompletion(disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.completion(accessToken, disputeId);
      }),
    );
  }
  completeDispute(command: CompleteDispute) {
    return safely(() =>
      this.session.runAuthorized(async ({ actor, accessToken }) => {
        this.requireAdmin(actor);
        const c = completeDisputeSchema.parse(command),
          current = await this.achievements.completion(
            accessToken,
            c.disputeId,
          );
        if (!sameCompletion(c, current))
          throw new HttpError(
            409,
            "completion_changed",
            "Os resultados mudaram durante a conferência. Confira de novo antes de concluir.",
          );
        return this.competitions.complete(accessToken, c);
      }),
    );
  }
  saveAchievementDraft(command: SaveAchievementDraft) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.save(
          accessToken,
          saveAchievementDraftSchema.parse(command),
        );
      }),
    );
  }
  confirmAchievements(command: ConfirmAchievements) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.achievements.confirm(
          accessToken,
          confirmAchievementsSchema.parse(command),
        );
      }),
    );
  }
  getRegulationState(disputeId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.regulations.getView(accessToken, disputeId, offset),
      ),
    );
  }
  previewStandingsPublication(disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.publicStandings.preview(accessToken, disputeId),
      ),
    );
  }
  confirmStandingsPublication(command: ConfirmStandings) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publicStandings.confirm(
          accessToken,
          confirmStandingsSchema.parse(command),
        );
      }),
    );
  }
  getTransferContext(sourceEntryId: string, destinationRegistrationId: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.transfers.getContext(
          accessToken,
          sourceEntryId,
          destinationRegistrationId,
        );
      }),
    );
  }
  listRosterReuseSources(targetRegistrationId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.rosterReuse.sources(
          accessToken,
          targetRegistrationId,
          offset,
        );
      }),
    );
  }
  getRosterReuseContext(
    sourceRegistrationId: string,
    targetRegistrationId: string,
  ) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.rosterReuse.context(
          accessToken,
          sourceRegistrationId,
          targetRegistrationId,
        );
      }),
    );
  }
  applyRosterReuse(command: ApplyRosterReuse, ageWarnings = false) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.rosterReuse.apply(
          accessToken,
          applyRosterReuseSchema.parse(command),
          ageWarnings,
        );
      }),
    );
  }
  previewTransfer(command: SaveTransfer) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.transfers.preview(
          accessToken,
          saveTransferSchema.parse(command),
        );
      }),
    );
  }
  saveTransfer(command: SaveTransfer, ageWarnings = false) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.transfers.save(
          accessToken,
          saveTransferSchema.parse(command),
          ageWarnings,
        );
      }),
    );
  }
  getGameOccurrence(gameId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.decisions.getOccurrence(accessToken, gameId, offset),
      ),
    );
  }
  getGameOccurrenceVersion(gameId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.decisions.getOccurrenceVersion(accessToken, gameId, version),
      ),
    );
  }
  previewGameOccurrence(command: SaveGameOccurrence) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        const parsed = saveGameOccurrenceSchema.parse(command);
        if (
          actor.role !== "admin" &&
          parsed.effect?.kind !== "wo" &&
          parsed.effect !== null
        )
          throw actionForbidden();
        return this.decisions.previewOccurrence(accessToken, parsed);
      }),
    );
  }
  saveGameOccurrence(command: SaveGameOccurrence) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.decisions.saveOccurrence(
          accessToken,
          saveGameOccurrenceSchema.parse(command),
        ),
      ),
    );
  }
  getRegistrationWithdrawal(registrationId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.decisions.getWithdrawal(
          accessToken,
          registrationId,
          offset,
        );
      }),
    );
  }
  getRegistrationWithdrawalVersion(registrationId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.decisions.getWithdrawalVersion(
          accessToken,
          registrationId,
          version,
        );
      }),
    );
  }
  previewRegistrationWithdrawal(command: SaveRegistrationWithdrawal) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.decisions.previewWithdrawal(
          accessToken,
          saveRegistrationWithdrawalSchema.parse(command),
        );
      }),
    );
  }
  saveRegistrationWithdrawal(command: SaveRegistrationWithdrawal) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.decisions.saveWithdrawal(
          accessToken,
          saveRegistrationWithdrawalSchema.parse(command),
        );
      }),
    );
  }
  getRegulationVersion(disputeId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.regulations.getVersionView(accessToken, disputeId, version),
      ),
    );
  }
  previewRegulation(disputeId: string, command: PreviewRegulation) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.regulations.preview(
          accessToken,
          disputeId,
          previewRegulationSchema.parse(command),
        );
      }),
    );
  }
  saveRegulation(command: SaveRegulation) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.regulations.save(
          accessToken,
          saveRegulationSchema.parse(command),
        );
      }),
    );
  }
  getCompetitionSetup(disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.competitionSetups.get(accessToken, disputeId),
      ),
    );
  }
  saveCompetitionSetup(command: SaveCompetitionSetup) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.competitionSetups.save(
          accessToken,
          saveCompetitionSetupSchema.parse(command),
        );
      }),
    );
  }
  getRegulationDraft(disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.regulations.getDraft(accessToken, disputeId),
      ),
    );
  }
  saveRegulationDraft(command: SaveRegulationDraft) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.regulations.saveDraft(
          accessToken,
          saveRegulationDraftSchema.parse(command),
        );
      }),
    );
  }
  getPublicationVersion(gameId: string, version: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.publications.getVersion(accessToken, gameId, version),
      ),
    );
  }
  reviseTeamStatistics(command: ReviseTeamStatistics) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.reviseTeamStatistics(accessToken, command);
      }),
    );
  }
  finalizeSheet(command: PublishSheet) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.publications.publishSheet(accessToken, command, true),
      ),
    );
  }
  finalizePdf(command: PublishPdf) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.publishPdf(accessToken, command, true);
      }),
    );
  }
  publishSheet(command: PublishSheet) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.publications.publishSheet(accessToken, command),
      ),
    );
  }
  publishPdf(command: PublishPdf) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.publishPdf(accessToken, command);
      }),
    );
  }
  getPdfPreparation(sourceId: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.getPreparation(accessToken, sourceId);
      }),
    );
  }
  savePdfPreparation(command: SavePreparation) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.publications.savePreparation(accessToken, command);
      }),
    );
  }
  getGameSheetPreparation(gameId: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.games.getPreparation(accessToken, gameId),
      ),
    );
  }
  getGameSheet(gameId: string) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) => this.games.getSheet(accessToken, gameId),
        "sheet.read",
      ),
    );
  }
  getGameSheetPrint(gameId: string) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) => this.games.getSheetPrint(accessToken, gameId),
        "sheet.read",
      ),
    );
  }
  uploadPdf(request: Request) {
    return safely(() =>
      this.session.runAuthorized(async ({ actor, accessToken }) => {
        this.requireAdmin(actor);
        const meta = pdfUploadMetadata(request, this.env.APP_ORIGIN);
        const bytes = await readPdfBody(request);
        let command;
        try {
          const p = await extractSupportedPdf(
            bytes,
            meta.filename,
            "application/pdf",
          );
          command = preparePdfSourceSchema.parse({
            commandId: meta.commandId,
            source: {
              id: meta.sourceId,
              disputeId: meta.disputeId,
              filename: p.filename,
              sha256: p.sha256,
              byteSize: bytes.length,
              pageCount: p.pageCount,
              parsed: p.parsed,
            },
          });
        } catch (error) {
          const rejection = pdfRejection(error);
          console.log(
            JSON.stringify({ kind: "pdf_rejected", code: rejection.code }),
          );
          throw rejection.error;
        }
        const intent = await this.pdfSources.prepare(accessToken, command);
        if (!intent.ready)
          await this.pdfOriginals.put(accessToken, intent, bytes);
        const finished = await this.pdfSources.finish(accessToken, {
          commandId: meta.commandId,
          sourceId: intent.id,
        });
        return { ...finished, duplicate: intent.duplicate };
      }),
    );
  }
  listPdfSources(disputeId: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.list(accessToken, disputeId, offset);
      }),
    );
  }
  getPdfSource(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.source(accessToken, id);
      }),
    );
  }
  getPdfReview(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.review(accessToken, id);
      }),
    );
  }
  savePdfReview(command: SavePdfReview) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.saveReview(
          accessToken,
          savePdfReviewSchema.parse(command),
        );
      }),
    );
  }
  getPdfSetup(id: string, disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.setup(accessToken, id, disputeId);
      }),
    );
  }
  setupPdfReview(command: SetupPdfReview) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.pdfSources.applySetup(
          accessToken,
          setupPdfReviewSchema.parse(command),
        );
      }),
    );
  }
  saveGameSheet(command: SaveSheet) {
    return safely(() =>
      this.session.runAuthorized(
        ({ accessToken }) =>
          this.games.saveSheet(
            accessToken,
            saveSheetSchema.parse(command),
            this.env.FLEXIBLE_COMPETITION === "true",
          ),
        "sheet.save",
      ),
    );
  }
  listRegistrations(disputeId: string, query: string, offset: number) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.teams.registrations(accessToken, disputeId, query, offset),
      ),
    );
  }
  getTeam(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.teams.getTeam(accessToken, id),
      ),
    );
  }
  getRegistration(id: string) {
    return safely(() =>
      this.session.runAuthorized(({ accessToken }) =>
        this.teams.getRegistration(accessToken, id),
      ),
    );
  }
  getRegistrationRemovalContext(id: string, disputeId: string) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.teams.removalContext(accessToken, id, disputeId);
      }),
    );
  }
  removeRegistration(command: RegistrationRemoval) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.teams.removeRegistration(
          accessToken,
          registrationRemovalSchema.parse(command),
        );
      }),
    );
  }
  saveTeam(command: SaveTeam) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.teams.saveTeam(accessToken, saveTeamSchema.parse(command));
      }),
    );
  }
  saveRegistration(command: SaveRegistration) {
    return safely(() =>
      this.session.runAuthorized(({ actor, accessToken }) => {
        this.requireAdmin(actor);
        return this.teams.saveRegistration(
          accessToken,
          saveRegistrationSchema.parse(command),
        );
      }),
    );
  }
}

async function safely<T>(operation: () => Promise<T>): Promise<RpcResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    if (error instanceof HttpError)
      return {
        ok: false,
        status: error.status,
        code: error.code,
        message: error.message,
      };
    logUnexpectedError("session_store", error);
    return {
      ok: false,
      status: 503,
      code: "access_unavailable",
      message: "O acesso está indisponível no momento. Tente novamente.",
    };
  }
}
import { type SavePreparation } from "../publication/preparation-contract";

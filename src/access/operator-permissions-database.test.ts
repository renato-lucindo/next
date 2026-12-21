import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";
import { defaultCompetitionSetup } from "../regulation/format";

const uid = (n: number) =>
  `fd900000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function setupDb() {
  const db = await PGlite.create();
  await db.exec(platform);
  const files = (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const f of files)
    await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
  return db;
}

async function asRole(
  db: PGlite,
  role: "postgres" | "anon" | "authenticated",
  sub?: string,
) {
  await db.exec("reset role;");
  if (sub) {
    await db.exec(
      `select set_config('request.jwt.claim.sub', '${sub}', false);`,
    );
  } else {
    await db.exec(`select set_config('request.jwt.claim.sub', '', false);`);
  }
  if (role !== "postgres") await db.exec(`set role ${role};`);
}

function sheetDocument(
  homeRosters: string[],
  awayRosters: string[],
  code: "2" | "3" = "2",
) {
  return {
    rulesVersion: "FIBA_2024",
    periods: 4,
    participants: [
      ...homeRosters.map((rosterEntryId, i) => ({
        rosterEntryId,
        side: "home",
        jersey: String(4 + i),
        starter: true,
        played: true,
      })),
      ...awayRosters.map((rosterEntryId, i) => ({
        rosterEntryId,
        side: "away",
        jersey: String(4 + i),
        starter: true,
        played: true,
      })),
    ],
    staff: {
      home: {
        captainRosterEntryId: homeRosters[0],
        coachStaffEntryId: null,
        assistantStaffEntryId: null,
      },
      away: {
        captainRosterEntryId: awayRosters[0],
        coachStaffEntryId: null,
        assistantStaffEntryId: null,
      },
    },
    events: [
      {
        id: uid(9001),
        side: "home",
        period: 4,
        target: "4",
        code,
      },
    ],
  };
}

describe("operator_access and game_operator permissions", () => {
  it("enforces RLS, scoped writes, matchup locks, and 24h own-game edit window", async () => {
    const db = await setupDb();
    try {
      const admin = uid(1);
      const operator = uid(2);
      const outsider = uid(3);

      await db.exec(`
        insert into auth.users(id) values ('${admin}'), ('${operator}'), ('${outsider}');
        insert into public.admin_access(user_id) values ('${admin}');
        insert into public.operator_access(user_id, role, enabled) values ('${operator}', 'game_operator', true);
      `);

      // 1. operator_access RLS & column grants
      await asRole(db, "anon");
      await expect(
        db.query("select user_id from public.operator_access"),
      ).rejects.toThrow();

      await asRole(db, "authenticated", outsider);
      expect(
        (
          await db.query(
            "select user_id, role, enabled from public.operator_access",
          )
        ).rows,
      ).toHaveLength(0);

      await asRole(db, "authenticated", operator);
      expect(
        (
          await db.query(
            "select user_id, role, enabled from public.operator_access",
          )
        ).rows,
      ).toEqual([{ user_id: operator, role: "game_operator", enabled: true }]);
      await expect(
        db.query("select created_at from public.operator_access"),
      ).rejects.toThrow();
      await expect(
        db.query("update public.operator_access set enabled = false"),
      ).rejects.toThrow();

      // 2. Admin seeds competition, flexible setup (with W.O. rule), teams, registrations, athletes, and two games
      await asRole(db, "authenticated", admin);

      const compId = uid(10);
      const seasonId = uid(11);
      const disputeId = uid(12);
      await db.query(
        "select public.save_competition_administration($1::jsonb)",
        [
          JSON.stringify({
            commandId: uid(100),
            expectedVersion: 0,
            testDisputeIds: [],
            renameReason: null,
            organizer: {
              mode: "create",
              name: "Federação Teste",
              abbreviation: "FT",
              kind: "independent",
            },
            competition: {
              id: compId,
              name: "Estadual 2026",
              seasons: [
                {
                  id: seasonId,
                  year: 2026,
                  disputes: [
                    {
                      id: disputeId,
                      gender: "masculino",
                      category: "Adulto",
                      division: null,
                    },
                  ],
                },
              ],
            },
          }),
        ],
      );

      const teamA = uid(20);
      const teamB = uid(21);
      const teamC = uid(22);
      const regA = uid(23);
      const regB = uid(24);
      const regC = uid(25);
      for (const [idx, tid, rid, name] of [
        [101, teamA, regA, "Equipe Alfa"],
        [102, teamB, regB, "Equipe Beta"],
        [103, teamC, regC, "Equipe Gama"],
      ] as const) {
        await db.query("select public.save_team($1::jsonb)", [
          JSON.stringify({
            commandId: uid(idx),
            expectedVersion: 0,
            team: { id: tid, name, abbreviation: name.slice(-4).toUpperCase() },
          }),
        ]);
        await db.query("select public.save_registration($1::jsonb)", [
          JSON.stringify({
            commandId: uid(idx + 10),
            expectedVersion: 0,
            registration: {
              id: rid,
              disputeId,
              teamId: tid,
              name,
            },
          }),
        ]);
      }

      // Configure flexible competition setup with W.O. rule
      const setupView = (
        await db.query<{ r: { contextFingerprint: string } }>(
          "select public.get_competition_setup($1) r",
          [disputeId],
        )
      ).rows[0].r;
      const setupDoc = defaultCompetitionSetup();
      setupDoc.groupCount = 1;
      setupDoc.knockoutSize = 0;
      setupDoc.directPerGroup = 2;
      setupDoc.memberships = { [regA]: 0, [regB]: 0, [regC]: 0 };
      await db.query("select public.save_competition_setup($1::jsonb)", [
        JSON.stringify({
          commandId: uid(120),
          disputeId,
          expectedVersion: 0,
          expectedContextFingerprint: setupView.contextFingerprint,
          document: setupDoc,
        }),
      ]);

      // Existing athletes & roster entries created by admin (5 starters per team + 1 unlinked)
      const athUnlinked = uid(32);
      const teamAAthletes = [0, 1, 2, 3, 4].map((i) => uid(500 + i));
      const teamBAthletes = [0, 1, 2, 3, 4].map((i) => uid(510 + i));
      const teamARosters = [0, 1, 2, 3, 4].map((i) => uid(520 + i));
      const teamBRosters = [0, 1, 2, 3, 4].map((i) => uid(530 + i));
      const athA = teamAAthletes[0];
      const rosterA = teamARosters[0];
      const seedPersons: [number, string, string][] = [
        ...teamAAthletes.map((pid, i): [number, string, string] => [
          600 + i,
          pid,
          `Atleta Existente A${i + 1}`,
        ]),
        ...teamBAthletes.map((pid, i): [number, string, string] => [
          610 + i,
          pid,
          `Atleta Existente B${i + 1}`,
        ]),
        [620, athUnlinked, "Atleta Base Livre"],
      ];
      for (const [idx, pid, name] of seedPersons) {
        await db.query("select public.save_person($1::jsonb)", [
          JSON.stringify({
            commandId: uid(idx),
            expectedVersion: 0,
            disputeId,
            confirmHomonym: false,
            person: {
              id: pid,
              name,
              nickname: null,
              publicBirthYear: 1998,
              heightCm: 190,
              weightKg: 85,
              position: "Ala",
              dominantHand: null,
              originCity: "Vitória",
              originState: "ES",
              biography: null,
              athlete: {
                sex: "male",
                birthDate: null,
                federationRegistration: null,
              },
              coach: false,
            },
          }),
        ]);
      }
      for (let i = 0; i < 5; i++) {
        await db.query("select public.save_roster_entry($1::jsonb)", [
          JSON.stringify({
            commandId: uid(630 + i),
            expectedVersion: 0,
            entry: {
              id: teamARosters[i],
              registrationId: regA,
              personId: teamAAthletes[i],
              jersey: String(4 + i),
              active: true,
            },
          }),
        ]);
        await db.query("select public.save_roster_entry($1::jsonb)", [
          JSON.stringify({
            commandId: uid(640 + i),
            expectedVersion: 0,
            entry: {
              id: teamBRosters[i],
              registrationId: regB,
              personId: teamBAthletes[i],
              jersey: String(4 + i),
              active: true,
            },
          }),
        ]);
      }

      // Admin creates two games: one open (auto-generated style), one finished/published
      const adminOpenGame = uid(40);
      const adminFinishedGame = uid(41);
      await db.query("select public.save_game($1::jsonb)", [
        JSON.stringify({
          commandId: uid(140),
          expectedVersion: 0,
          game: {
            id: adminOpenGame,
            disputeId,
            homeRegistrationId: regA,
            awayRegistrationId: regB,
            date: null,
            time: null,
            venue: null,
            number: null,
            stageKind: "round_robin",
            round: 1,
            knockoutStage: null,
          },
        }),
      ]);
      await db.query("select public.save_game($1::jsonb)", [
        JSON.stringify({
          commandId: uid(141),
          expectedVersion: 0,
          game: {
            id: adminFinishedGame,
            disputeId,
            homeRegistrationId: regA,
            awayRegistrationId: regB,
            date: "2026-12-20",
            time: "19:00",
            venue: "Ginásio Central",
            number: "1",
            stageKind: "round_robin",
            round: 1,
            knockoutStage: null,
          },
        }),
      ]);
      await db.query("select public.finalize_sheet_game($1::jsonb)", [
        JSON.stringify({
          requestId: uid(142),
          gameId: adminFinishedGame,
          gameVersion: 1,
          basePublicationVersion: 0,
          source: {
            kind: "sheet",
            baseSheetVersion: 0,
            document: sheetDocument(teamARosters, teamBRosters, "2"),
            teamReview: {
              home: { disqualifications: 0, foulsReceived: null },
              away: { disqualifications: 0, foulsReceived: null },
            },
          },
          reason: "",
          fallback: false,
        }),
      ]);

      // 3. Switch to game_operator and test EVERY permission boundary!
      await asRole(db, "authenticated", operator);

      // 3a. Reads work for operational data
      const catalog = (
        await db.query<{ r: { total: number } }>(
          "select public.list_admin_disputes_with_organizers($1::jsonb) r",
          [
            JSON.stringify({
              q: "",
              year: null,
              championshipIds: [],
              gender: null,
              status: null,
              visibility: null,
              sort: "activity",
              direction: "desc",
              offset: 0,
            }),
          ],
        )
      ).rows[0].r;
      expect(catalog.total).toBe(1);

      const gamesList = (
        await db.query<{ r: { items: unknown[] } }>(
          "select public.list_admin_games_filtered($1, '', 0, 'date', 'asc', null, null, null) r",
          [disputeId],
        )
      ).rows[0].r;
      expect(gamesList.items).toHaveLength(2);

      const sheetPrint = (
        await db.query<{ r: unknown }>(
          "select public.get_game_sheet_print($1) r",
          [adminFinishedGame],
        )
      ).rows[0].r;
      expect(sheetPrint).not.toBeNull();

      // 3b. Blocked admin-only mutations
      await expect(
        db.query("select public.save_team($1::jsonb)", [
          JSON.stringify({
            commandId: uid(200),
            expectedVersion: 0,
            team: {
              id: uid(201),
              name: "Equipe Bloqueada",
              abbreviation: "BLK",
            },
          }),
        ]),
      ).rejects.toThrow(/forbidden/);

      await expect(
        db.query("select public.save_registration($1::jsonb)", [
          JSON.stringify({
            commandId: uid(202),
            expectedVersion: 0,
            registration: {
              id: uid(203),
              disputeId,
              teamId: teamA,
              name: "Outro",
            },
          }),
        ]),
      ).rejects.toThrow(/forbidden/);

      await expect(
        db.query("select public.save_staff_entry($1::jsonb)", [
          JSON.stringify({
            commandId: uid(204),
            expectedVersion: 0,
            entry: {
              id: uid(205),
              registrationId: regA,
              personId: athA,
              role: "head",
              active: true,
            },
          }),
        ]),
      ).rejects.toThrow(/forbidden/);

      await expect(
        db.query("select public.prepare_pdf_source($1::jsonb)", [
          JSON.stringify({ commandId: uid(206) }),
        ]),
      ).rejects.toThrow(/forbidden/);

      await expect(
        db.query("select public.save_competition_setup($1::jsonb)", [
          JSON.stringify({ commandId: uid(207) }),
        ]),
      ).rejects.toThrow(/forbidden/);

      // 3c. Athletes & rosters: create new athlete + link + publish profile allowed; edit existing or create coach blocked
      await expect(
        db.query("select public.save_person($1::jsonb)", [
          JSON.stringify({
            commandId: uid(210),
            expectedVersion: 0,
            disputeId,
            confirmHomonym: false,
            person: {
              id: uid(211),
              name: "Técnico Bloqueado",
              nickname: null,
              publicBirthYear: null,
              heightCm: null,
              weightKg: null,
              position: null,
              dominantHand: null,
              originCity: null,
              originState: null,
              biography: null,
              athlete: null,
              coach: true,
            },
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      await expect(
        db.query("select public.save_person($1::jsonb)", [
          JSON.stringify({
            commandId: uid(212),
            expectedVersion: 1,
            disputeId,
            confirmHomonym: false,
            person: {
              id: athA,
              name: "Tentativa Editar Existente",
              nickname: null,
              publicBirthYear: 1998,
              heightCm: 190,
              weightKg: 85,
              position: "Ala",
              dominantHand: null,
              originCity: "Vitória",
              originState: "ES",
              biography: null,
              athlete: {
                sex: "male",
                birthDate: null,
                federationRegistration: null,
              },
              coach: false,
            },
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      // Create brand-new athlete
      const opAthlete = uid(220);
      await db.query("select public.save_person($1::jsonb)", [
        JSON.stringify({
          commandId: uid(221),
          expectedVersion: 0,
          disputeId,
          confirmHomonym: false,
          person: {
            id: opAthlete,
            name: "Atleta Novo Operador",
            nickname: "Novo",
            publicBirthYear: 2002,
            heightCm: 188,
            weightKg: 80,
            position: "Armador",
            dominantHand: null,
            originCity: "Vila Velha",
            originState: "ES",
            biography: null,
            athlete: {
              sex: "male",
              birthDate: null,
              federationRegistration: null,
            },
            coach: false,
          },
        }),
      ]);

      // Link brand-new athlete and already-existing unlinked athlete to regA
      const opRosterNew = uid(222);
      const opRosterExisting = uid(223);
      await db.query("select public.save_roster_entry($1::jsonb)", [
        JSON.stringify({
          commandId: uid(224),
          expectedVersion: 0,
          entry: {
            id: opRosterNew,
            registrationId: regA,
            personId: opAthlete,
            jersey: "10",
            active: true,
          },
        }),
      ]);
      await db.query("select public.save_roster_entry($1::jsonb)", [
        JSON.stringify({
          commandId: uid(225),
          expectedVersion: 0,
          entry: {
            id: opRosterExisting,
            registrationId: regA,
            personId: athUnlinked,
            jersey: "11",
            active: true,
          },
        }),
      ]);

      // Cannot edit existing roster entry (even one just added)
      await expect(
        db.query("select public.save_roster_entry($1::jsonb)", [
          JSON.stringify({
            commandId: uid(226),
            expectedVersion: 1,
            entry: {
              id: rosterA,
              registrationId: regA,
              personId: athA,
              jersey: "99",
              active: true,
            },
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      // Can publish profile of the brand-new athlete once (requires dispute to be public or eligible)
      await db.query("select public.confirm_player_profile($1::jsonb)", [
        JSON.stringify({
          commandId: uid(227),
          personId: opAthlete,
          expectedPersonVersion: 1,
          expectedPublicationVersion: 0,
          reason: "",
          acknowledgeImpact: true,
        }),
      ]);

      // Cannot publish profile of pre-existing athlete created by admin
      await expect(
        db.query("select public.confirm_player_profile($1::jsonb)", [
          JSON.stringify({
            commandId: uid(228),
            personId: athA,
            expectedPersonVersion: 1,
            expectedPublicationVersion: 0,
            reason: "",
            acknowledgeImpact: true,
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      // 3d. Pre-existing open game (adminOpenGame): matchup/stage locked, Trocar mando + agenda + new official + sheet + publish allowed
      const openAccess = (
        await db.query<{
          r: {
            canEdit: boolean;
            canEditMatchup: boolean;
            lockedReason: string | null;
          };
        }>("select public.get_game_edit_access($1) r", [adminOpenGame])
      ).rows[0].r;
      expect(openAccess).toMatchObject({
        canEdit: true,
        canEditMatchup: false,
        lockedReason: null,
      });

      // Replacing a team is blocked
      await expect(
        db.query("select public.save_flexible_game_editor($1::jsonb)", [
          JSON.stringify({
            commandId: uid(230),
            expectedVersion: 1,
            game: {
              id: adminOpenGame,
              disputeId,
              homeRegistrationId: regA,
              awayRegistrationId: regC,
              date: "2026-12-21",
              time: "20:00",
              venue: "Ginásio A",
              number: "2",
              stageKind: "round_robin",
              round: 1,
              knockoutStage: null,
            },
            officiating: {
              referee: null,
              umpire1: null,
              umpire2: null,
              scorer: null,
              timer: null,
              shotClock: null,
            },
          }),
        ]),
      ).rejects.toThrow(/operator_matchup_locked/);

      // Swapping home/away ("Trocar mando") + filling agenda + adding new official succeeds
      await db.query("select public.save_flexible_game_editor($1::jsonb)", [
        JSON.stringify({
          commandId: uid(231),
          expectedVersion: 1,
          game: {
            id: adminOpenGame,
            disputeId,
            homeRegistrationId: regB,
            awayRegistrationId: regA,
            date: "2026-12-21",
            time: "20:00",
            venue: "Ginásio Novo",
            number: "2",
            stageKind: "round_robin",
            round: 1,
            knockoutStage: null,
          },
          officiating: {
            referee: {
              kind: "new",
              id: uid(232),
              name: "Árbitro Novo Operador",
              confirmHomonym: false,
            },
            umpire1: null,
            umpire2: null,
            scorer: null,
            timer: null,
            shotClock: null,
          },
        }),
      ]);

      // Operator publishes scoresheet on adminOpenGame (now regB home, regA away)
      await db.query("select public.finalize_sheet_game($1::jsonb)", [
        JSON.stringify({
          requestId: uid(233),
          gameId: adminOpenGame,
          gameVersion: 2,
          basePublicationVersion: 0,
          source: {
            kind: "sheet",
            baseSheetVersion: 0,
            document: sheetDocument(teamBRosters, teamARosters, "3"),
            teamReview: {
              home: { disqualifications: 0, foulsReceived: null },
              away: { disqualifications: 0, foulsReceived: null },
            },
          },
          reason: "",
          fallback: false,
        }),
      ]);

      // Within 24h, operator CAN republish their own published game
      const ownPubAccess = (
        await db.query<{
          r: {
            canEdit: boolean;
            lockedReason: string | null;
            editableUntil: string | null;
          };
        }>("select public.get_game_edit_access($1) r", [adminOpenGame])
      ).rows[0].r;
      expect(ownPubAccess.canEdit).toBe(true);
      expect(ownPubAccess.lockedReason).toBeNull();
      expect(ownPubAccess.editableUntil).not.toBeNull();

      await db.query("select public.finalize_sheet_game($1::jsonb)", [
        JSON.stringify({
          requestId: uid(234),
          gameId: adminOpenGame,
          gameVersion: 3,
          basePublicationVersion: 1,
          source: {
            kind: "sheet",
            baseSheetVersion: 1,
            document: sheetDocument(teamBRosters, teamARosters, "2"),
            teamReview: {
              home: { disqualifications: 0, foulsReceived: null },
              away: { disqualifications: 0, foulsReceived: null },
            },
          },
          reason: "Correção imediata de pontuação",
          fallback: false,
        }),
      ]);

      // 3e. Backdate first publication by 25 hours -> 24h window expires!
      await asRole(db, "postgres");
      await db.exec(`
        alter table private.game_publication_versions disable trigger user;
        update private.game_publication_versions set published_at = now() - interval '25 hours' where game_id = '${adminOpenGame}' and version = 1;
        alter table private.game_publication_versions enable trigger user;
      `);
      await asRole(db, "authenticated", operator);

      const expiredAccess = (
        await db.query<{
          r: { canEdit: boolean; lockedReason: string | null };
        }>("select public.get_game_edit_access($1) r", [adminOpenGame])
      ).rows[0].r;
      expect(expiredAccess).toMatchObject({
        canEdit: false,
        lockedReason: "window_expired",
      });

      await expect(
        db.query("select public.finalize_sheet_game($1::jsonb)", [
          JSON.stringify({
            requestId: uid(235),
            gameId: adminOpenGame,
            gameVersion: 4,
            basePublicationVersion: 2,
            source: {
              kind: "sheet",
              baseSheetVersion: 2,
              document: sheetDocument(teamBRosters, teamARosters, "3"),
              teamReview: {
                home: { disqualifications: 0, foulsReceived: null },
                away: { disqualifications: 0, foulsReceived: null },
              },
            },
            reason: "Tentativa após 24 horas",
            fallback: false,
          }),
        ]),
      ).rejects.toThrow(/operator_window_expired/);

      // 3f. Admin-published game is locked (other_author)
      const adminPubAccess = (
        await db.query<{
          r: { canEdit: boolean; lockedReason: string | null };
        }>("select public.get_game_edit_access($1) r", [adminFinishedGame])
      ).rows[0].r;
      expect(adminPubAccess).toMatchObject({
        canEdit: false,
        lockedReason: "other_author",
      });

      await expect(
        db.query("select public.save_flexible_game_sheet($1::jsonb)", [
          JSON.stringify({
            requestId: uid(236),
            gameId: adminFinishedGame,
            gameVersion: 2,
            baseVersion: 1,
            document: sheetDocument(teamARosters, teamBRosters, "3"),
            confirm: false,
            reason: "Tentativa em jogo do admin",
          }),
        ]),
      ).rejects.toThrow(/operator_other_author/);

      // 3g. Operator creates a new game + records W.O. (administrative award blocked, draft visibility blocked)
      const opGame = uid(240);
      await db.query("select public.save_flexible_game_editor($1::jsonb)", [
        JSON.stringify({
          commandId: uid(241),
          expectedVersion: 0,
          game: {
            id: opGame,
            disputeId,
            homeRegistrationId: regA,
            awayRegistrationId: regC,
            date: "2026-12-22",
            time: "18:00",
            venue: "Ginásio B",
            number: "3",
            stageKind: "round_robin",
            round: 2,
            knockoutStage: null,
          },
          officiating: {
            referee: null,
            umpire1: null,
            umpire2: null,
            scorer: null,
            timer: null,
            shotClock: null,
          },
        }),
      ]);

      const opGameAccess = (
        await db.query<{ r: { canEdit: boolean; canEditMatchup: boolean } }>(
          "select public.get_game_edit_access($1) r",
          [opGame],
        )
      ).rows[0].r;
      expect(opGameAccess).toMatchObject({
        canEdit: true,
        canEditMatchup: true,
      });

      // Operator cannot hide visibility to draft
      await expect(
        db.query("select public.save_game_visibility($1::jsonb)", [
          JSON.stringify({
            commandId: uid(242),
            gameId: opGame,
            expectedVersion: 0,
            expectedGameVersion: 1,
            expectedPublicationVersion: 0,
            visibility: "draft",
            reason: "Tentativa esconder jogo",
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      const occState = (
        await db.query<{
          r: { contextFingerprint: string; regulationVersion: number };
        }>("select public.get_game_occurrence_state($1, 0) r", [opGame])
      ).rows[0].r;

      // Administrative award is blocked for operator
      await expect(
        db.query("select public.save_game_occurrence($1::jsonb)", [
          JSON.stringify({
            commandId: uid(243),
            disputeId,
            gameId: opGame,
            occurrenceId: uid(244),
            expectedVersion: 0,
            expectedGameVersion: 1,
            expectedPublicationVersion: 0,
            expectedRegulationVersion: occState.regulationVersion,
            expectedContextFingerprint: occState.contextFingerprint,
            effect: {
              kind: "administrative",
              decision: {
                kind: "award",
                winnerRegistrationId: regA,
                homeLeaguePoints: 2,
                awayLeaguePoints: 0,
                score: { homePoints: 20, awayPoints: 0 },
              },
            },
            reason: "Decisão administrativa bloqueada",
            acknowledgeImpact: true,
          }),
        ]),
      ).rejects.toThrow(/operator_forbidden/);

      // W.O. is allowed for operator
      const woId = uid(245);
      await db.query("select public.save_game_occurrence($1::jsonb)", [
        JSON.stringify({
          commandId: uid(246),
          disputeId,
          gameId: opGame,
          occurrenceId: woId,
          expectedVersion: 0,
          expectedGameVersion: 1,
          expectedPublicationVersion: 0,
          expectedRegulationVersion: occState.regulationVersion,
          expectedContextFingerprint: occState.contextFingerprint,
          effect: { kind: "wo", winnerRegistrationId: regA },
          reason: "W.O.: a equipe B não se apresentou.",
          acknowledgeImpact: true,
        }),
      ]);

      // 3h. Disabling operator_access revokes access immediately
      await asRole(db, "postgres");
      await db.exec(
        `update public.operator_access set enabled = false where user_id = '${operator}';`,
      );
      await asRole(db, "authenticated", operator);
      await expect(
        db.query("select public.get_game_edit_access($1)", [opGame]),
      ).rejects.toThrow(/forbidden/);
    } finally {
      await db.close();
    }
  }, 60000);
});

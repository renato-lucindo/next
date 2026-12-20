import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

const uid = (n: number) =>
  `fd800000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it("busca sem acento funciona nas RPCs de equipes, inscrições, jogos, organizadores, disputas e pessoas", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    const files = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const f of files)
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));

    const admin = uid(1);
    await db.exec(
      `insert into auth.users(id) values('${admin}');
       insert into public.admin_access(user_id) values('${admin}');`,
    );
    await db.exec(
      `select set_config('request.jwt.claim.sub', '${admin}', false);
       set role authenticated;`,
    );

    // Campeonato + disputa com acento + organizador com acento
    const compId = uid(10);
    const seasonId = uid(11);
    const disputeId = uid(12);
    await db.query("select public.save_competition_administration($1::jsonb)", [
      JSON.stringify({
        commandId: uid(100),
        expectedVersion: 0,
        testDisputeIds: [],
        renameReason: null,
        organizer: {
          mode: "create",
          name: "Liga Atlética Capixaba",
          abbreviation: "LAC",
          kind: "independent",
        },
        competition: {
          id: compId,
          name: "Copa Espírito Santo",
          seasons: [
            {
              id: seasonId,
              year: 2026,
              disputes: [
                {
                  id: disputeId,
                  gender: "masculino",
                  category: "Adulto",
                  division: "Série Única",
                },
              ],
            },
          ],
        },
      }),
    ]);

    // 0. list_competition_organizers: "atletica" e "federacao" encontram sem acento
    for (const [q, expected] of [
      ["atletica", "Liga Atlética Capixaba"],
      ["federacao", "Federação Capixaba de Basquetebol"],
    ]) {
      const orgs = (
        await db.query<{ r: { name: string }[] }>(
          "select public.list_competition_organizers($1) r",
          [q],
        )
      ).rows[0].r;
      expect(
        orgs.some((o) => o.name === expected),
        q,
      ).toBe(true);
    }

    // Equipes e inscrições com acento ("Álvares Cabral" e "São José")
    const teamA = uid(20);
    const teamB = uid(21);
    const regA = uid(30);
    const regB = uid(31);
    for (const [cmdId, id, name, abbr] of [
      [uid(101), teamA, "Álvares Cabral", "ALV"],
      [uid(102), teamB, "São José", "SJC"],
    ]) {
      await db.query("select public.save_team($1::jsonb)", [
        JSON.stringify({
          commandId: cmdId,
          expectedVersion: 0,
          team: { id, name, abbreviation: abbr },
        }),
      ]);
    }
    for (const [cmdId, id, teamId, name] of [
      [uid(103), regA, teamA, "Álvares Cabral"],
      [uid(104), regB, teamB, "São José"],
    ]) {
      await db.query("select public.save_registration($1::jsonb)", [
        JSON.stringify({
          commandId: cmdId,
          expectedVersion: 0,
          registration: { id, disputeId, teamId, name },
        }),
      ]);
    }

    // Jogo com local acentuado
    const gameId = uid(40);
    await db.query("select public.save_game($1::jsonb)", [
      JSON.stringify({
        commandId: uid(105),
        expectedVersion: 0,
        game: {
          id: gameId,
          disputeId,
          homeRegistrationId: regA,
          awayRegistrationId: regB,
          date: "2026-11-10",
          time: "19:30",
          venue: "Ginásio Municipal",
          number: "01",
        },
      }),
    ]);

    // Pessoa com acento no nome e no apelido
    await db.query("select public.save_person($1::jsonb)", [
      JSON.stringify({
        commandId: uid(106),
        expectedVersion: 0,
        disputeId,
        confirmHomonym: false,
        person: {
          id: uid(50),
          name: "João André",
          nickname: "Ceará",
          publicBirthYear: 2000,
          heightCm: null,
          weightKg: null,
          position: null,
          dominantHand: null,
          originCity: null,
          originState: null,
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

    // 1. list_registrations: "alv" encontra "Álvares Cabral" e "sao" encontra "São José"
    const regsAlv = (
      await db.query<{ r: { items: { name: string }[] } }>(
        "select public.list_registrations($1::uuid, $2, 0) r",
        [disputeId, "alv"],
      )
    ).rows[0].r;
    expect(regsAlv.items.map((x) => x.name)).toEqual(["Álvares Cabral"]);

    const regsSao = (
      await db.query<{ r: { items: { name: string }[] } }>(
        "select public.list_registrations($1::uuid, $2, 0) r",
        [disputeId, "sao"],
      )
    ).rows[0].r;
    expect(regsSao.items.map((x) => x.name)).toEqual(["São José"]);

    // 2. list_teams: "alv" encontra "Álvares Cabral"
    const teamsAlv = (
      await db.query<{ r: { items: { name: string }[] } }>(
        "select public.list_teams($1, 0) r",
        ["alv"],
      )
    ).rows[0].r;
    expect(teamsAlv.items.map((x) => x.name)).toEqual(["Álvares Cabral"]);

    // 3. list_admin_games_filtered: "alv" e "ginasio" encontram o jogo
    for (const q of ["alv", "sao", "ginasio"]) {
      const games = (
        await db.query<{ r: { items: { id: string }[] } }>(
          "select public.list_admin_games_filtered($1::uuid, $2, 0, 'date', 'asc', null, null, null) r",
          [disputeId, q],
        )
      ).rows[0].r;
      expect(
        games.items.map((x) => x.id),
        q,
      ).toEqual([gameId]);
    }

    // 4. list_competitions e catálogo de disputas: "espirito" e "unica" encontram "Copa Espírito Santo"
    const comps = (
      await db.query<{ r: { items: { name: string }[] } }>(
        "select public.list_competitions($1, 0) r",
        ["espirito"],
      )
    ).rows[0].r;
    expect(comps.items.map((x) => x.name)).toEqual(["Copa Espírito Santo"]);

    const disputes = (
      await db.query<{ r: { items: { name: string }[] } }>(
        "select public.list_admin_dispute_activity_catalog($1::jsonb) r",
        [
          JSON.stringify({
            q: "espirito",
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
    expect(disputes.items.map((x) => x.name)).toEqual(["Copa Espírito Santo"]);

    // 5. list_persons: busca por nome ("joao") e apelido ("ceara") sem acento
    for (const q of ["joao", "andre", "ceara"]) {
      const people = (
        await db.query<{ r: { items: { name: string }[] } }>(
          "select public.list_persons($1, 'all', 0) r",
          [q],
        )
      ).rows[0].r;
      expect(
        people.items.map((x) => x.name),
        q,
      ).toEqual(["João André"]);
    }
  } finally {
    await db.close();
  }
}, 30000);

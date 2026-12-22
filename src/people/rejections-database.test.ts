import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

const uid = (n: number) =>
  `fda00000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it("o banco informa por que recusou o cadastro ou a inscrição", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    const files = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const f of files)
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
    await db.exec(`
      insert into auth.users(id) values('${uid(1)}');
      insert into public.admin_access(user_id) values('${uid(1)}');
      insert into public.championships(id,name) values('${uid(10)}','Copa');
      insert into public.seasons(id,championship_id,year) values('${uid(11)}','${uid(10)}',2026);
      insert into public.disputes(id,season_id,gender,category) values('${uid(12)}','${uid(11)}','feminino','Adulto');
      insert into public.teams(id,name) values('${uid(13)}','Lobos');
      insert into public.registrations(id,dispute_id,team_id,name) values
        ('${uid(14)}','${uid(12)}','${uid(13)}','Lobos'),
        ('${uid(15)}','${uid(12)}','${uid(13)}','Lobos B');
      select set_config('request.jwt.claim.sub','${uid(1)}',false);
      set role authenticated;`);
    let command = 100;
    const person = (
      n: number,
      name: string,
      federationRegistration: string | null,
    ) =>
      db.query("select public.save_person($1::jsonb)", [
        JSON.stringify({
          commandId: uid(command++),
          expectedVersion: 0,
          disputeId: uid(12),
          confirmHomonym: false,
          person: {
            id: uid(n),
            name,
            nickname: null,
            publicBirthYear: null,
            heightCm: null,
            weightKg: null,
            position: null,
            dominantHand: null,
            originCity: null,
            originState: null,
            biography: null,
            athlete: { sex: "female", birthDate: null, federationRegistration },
            coach: false,
          },
        }),
      ]);
    const enroll = (entry: number, n: number, jersey: string, team = 14) =>
      db.query("select public.save_roster_entry($1::jsonb)", [
        JSON.stringify({
          commandId: uid(command++),
          expectedVersion: 0,
          entry: {
            id: uid(entry),
            registrationId: uid(team),
            personId: uid(n),
            jersey,
            active: true,
          },
        }),
      ]);
    await person(20, "Ana Silva", "123456");
    await expect(person(21, "Bia Souza", "123456")).rejects.toMatchObject({
      code: "PT400",
      message: "federation_registration_taken",
    });
    await person(21, "Bia Souza", null);
    await enroll(30, 20, "7");
    await expect(enroll(31, 21, "7")).rejects.toMatchObject({
      code: "PT400",
      message: "jersey_taken",
    });
    await expect(enroll(31, 20, "8")).rejects.toMatchObject({
      code: "PT400",
      message: "already_in_roster",
    });
    await expect(enroll(31, 20, "8", 15)).rejects.toMatchObject({
      code: "PT400",
      message: "transfer_required",
    });
    await enroll(31, 21, "8");
  } finally {
    await db.close();
  }
}, 60000);

import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

const uid = (n: number) =>
  `fdb00000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it("o perfil aceita decimais e respeita o ano de nascimento apagado", async () => {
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
      select set_config('request.jwt.claim.sub','${uid(1)}',false);`);
    let command = 100;
    const save = async (
      expectedVersion: number,
      publicBirthYear: number | null,
      weightKg: number | null = null,
    ) => {
      await db.query("select public.save_person($1::jsonb)", [
        JSON.stringify({
          commandId: uid(command++),
          expectedVersion,
          disputeId: null,
          confirmHomonym: false,
          person: {
            id: uid(20),
            name: "Ana Silva",
            nickname: null,
            publicBirthYear,
            heightCm: weightKg === null ? null : 180.5,
            weightKg,
            position: null,
            dominantHand: null,
            originCity: null,
            originState: null,
            biography: null,
            athlete: {
              sex: "female",
              birthDate: null,
              federationRegistration: null,
            },
            coach: false,
          },
        }),
      ]);
    };
    const profile = async () =>
      (
        await db.query<{
          year: number | null;
          stored: number | null;
          valid: boolean;
        }>(`select (p->>'publicBirthYear')::integer as year,
          (select birth_year from private.athletes where person_id='${uid(20)}') as stored,
          private.valid_profile_metadata(p) as valid
          from private.profile_person('${uid(20)}') p`)
      ).rows[0];

    await save(0, null, 82.5);
    expect(await profile()).toEqual({ year: null, stored: null, valid: true });

    // Ano parcial vindo da importação: editar outro campo não o apaga.
    await db.exec(
      `update private.athletes set birth_year=2008 where person_id='${uid(20)}'`,
    );
    await save(1, null);
    expect(await profile()).toMatchObject({ year: 2008, stored: 2008 });

    // Ano público preenchido e mantido, depois apagado no cadastro.
    await save(2, 2008);
    await save(3, 2008);
    expect(await profile()).toMatchObject({ year: 2008, stored: 2008 });
    await save(4, null);
    expect(await profile()).toMatchObject({ year: null, stored: null });

    for (const weightKg of [0, 1000.5, -1])
      expect(
        (
          await db.query<{ valid: boolean }>(
            "select private.valid_profile_metadata(private.profile_person($1)||jsonb_build_object('weightKg',$2::numeric)) valid",
            [uid(20), weightKg],
          )
        ).rows[0].valid,
      ).toBe(false);
  } finally {
    await db.close();
  }
}, 60000);

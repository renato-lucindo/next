import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

// Reproduz o desvio encontrado no banco em 16/12/2026: CHECK trocado para
// 'crewchief' fora das migrations e árbitro gravado com esse papel.
it("normaliza crewchief para referee e o editor volta a mostrar o árbitro", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    const files = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const fix = files.find((f) => f.endsWith("_official_role_referee.sql"));
    expect(fix).toBeDefined();
    for (const f of files.slice(0, files.indexOf(fix!)))
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
    await db.exec(
      "insert into auth.users(id) values('fd600000-0000-4000-8000-000000000098');insert into public.admin_access(user_id) values('fd600000-0000-4000-8000-000000000098')",
    );
    const [setup] = (
      await readFile("supabase/tests/game_officiating.sql", "utf8")
    ).split("-- OFFICIATING_ASSERTIONS");
    await db.exec(setup);
    await db.exec(`
      alter table private.game_official_assignments drop constraint game_official_assignments_role_check;
      alter table private.game_official_assignments add constraint game_official_assignments_role_check
        check(role in('crewchief','umpire1','umpire2','scorer','timer','shotClock'));
      insert into private.game_officials(id,name,name_key)
        values(pg_temp.o_id(70),'Árbitro Principal',private.official_name_key('Árbitro Principal'));
      insert into private.game_official_assignments(game_id,role,official_id,name_snapshot)
        values(pg_temp.o_id(1),'crewchief',pg_temp.o_id(70),'Árbitro Principal');
    `);
    for (const f of files.slice(files.indexOf(fix!)))
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));

    expect(
      (
        await db.query<{ role: string }>(
          "select role from private.game_official_assignments",
        )
      ).rows,
    ).toEqual([{ role: "referee" }]);
    await db.exec("savepoint invalid_role");
    await expect(
      db.exec(
        "insert into private.game_official_assignments(game_id,role,official_id,name_snapshot) values(pg_temp.o_id(1),'crewchief',pg_temp.o_id(70),'x')",
      ),
    ).rejects.toThrow(/game_official_assignments_role_check/);
    await db.exec("rollback to savepoint invalid_role");

    await db.exec(
      "select set_config('request.jwt.claim.sub','fd600000-0000-4000-8000-000000000098',true);set local role authenticated;",
    );
    const editor = await db.query<{ referee: { id: string } | null }>(
      "select public.get_game_editor(pg_temp.o_id(1))->'officiating'->'referee' referee",
    );
    expect(editor.rows[0].referee?.id).toBe(
      "fd600000-0000-4000-8000-000000000070",
    );
    await db.exec("reset role; rollback;");
  } finally {
    await db.close();
  }
}, 30000);

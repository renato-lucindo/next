import { it, expect } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";

const id = (n: number) =>
  `f9300000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it("lists only championships of the organizer with a visible dispute", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    for (const name of (await readdir("supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${name}`, "utf8"));
    await db.exec(`
      insert into private.competition_organizers(id,name,abbreviation,kind) values
        ('${id(1)}','Federação Exemplo','FEX','federation'),
        ('${id(2)}','Outra Federação','OUT','federation');
      insert into public.championships(id,name,organizer_id) values
        ('${id(11)}','Pública','${id(1)}'),
        ('${id(12)}','Privada','${id(1)}'),
        ('${id(13)}','Teste','${id(1)}'),
        ('${id(14)}','De outra','${id(2)}');
      insert into public.seasons(id,championship_id,year) values
        ('${id(21)}','${id(11)}',2026),('${id(22)}','${id(12)}',2026),
        ('${id(23)}','${id(13)}',2026),('${id(24)}','${id(14)}',2026);
      insert into public.disputes(id,season_id,gender,category) values
        ('${id(31)}','${id(21)}','masculino','Adulto'),('${id(32)}','${id(22)}','masculino','Adulto'),
        ('${id(33)}','${id(23)}','masculino','Adulto'),('${id(34)}','${id(24)}','masculino','Adulto');
      update private.dispute_administration set visibility='public' where dispute_id in ('${id(31)}','${id(34)}');
      update private.dispute_administration set is_test=true where dispute_id='${id(33)}';
    `);
    await db.exec("begin; set local role anon");
    const list = async (organizer: string) =>
      (
        await db.query<{ value: unknown }>(
          "select public.list_public_organizer_championships($1) as value",
          [organizer],
        )
      ).rows[0].value;
    expect(await list(id(1))).toEqual([{ championshipId: id(11) }]);
    expect(await list(id(2))).toEqual([{ championshipId: id(14) }]);
    expect(await list(id(9))).toEqual([]);
    await expect(
      db.query("select private.list_public_organizer_championships($1)", [
        id(1),
      ]),
    ).rejects.toThrow();
    await db.exec("rollback");
  } finally {
    await db.close();
  }
}, 30000);

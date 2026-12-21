import { it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
it("identidade pública vem do perfil confirmado sem reescrever snapshots", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    for (const file of (await readdir("supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.exec(
      (await readFile("supabase/tests/publication.sql", "utf8")).replace(
        /\nrollback;\s*$/u,
        "\n",
      ),
    );
    await db.exec(
      await readFile("supabase/tests/player_identities.sql", "utf8"),
    );
  } finally {
    await db.close();
  }
}, 30000);

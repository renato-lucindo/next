import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

const admin = "fd600000-0000-4000-8000-000000000098";

it("grava o representante (commissioner) sem quebrar clientes de seis funções", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    for (const f of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
    await db.exec(
      `insert into auth.users(id) values('${admin}');insert into public.admin_access(user_id) values('${admin}')`,
    );
    const [setup] = (
      await readFile("supabase/tests/game_officiating.sql", "utf8")
    ).split("-- OFFICIATING_ASSERTIONS");
    await db.exec(setup);
    await db.exec(
      `select set_config('request.jwt.claim.sub','${admin}',true);set local role authenticated;`,
    );
    const officiating = async (n: number) =>
      (
        await db.query<{ o: Record<string, unknown> }>(
          `select public.get_game_editor(pg_temp.o_id(${n}))->'officiating' o`,
        )
      ).rows[0].o;

    const printDefinition = (
      await db.query<{ d: string }>(
        "select pg_get_functiondef('private.game_sheet_print_payload(uuid)'::regprocedure) d",
      )
    ).rows[0].d;
    expect(printDefinition).toContain("'commissioner'");

    // Cliente novo: sete funções, com representante.
    await db.exec(
      "select public.save_game_editor(pg_temp.o_command(100,pg_temp.o_empty()||jsonb_build_object('referee',pg_temp.o_new(500,'Árbitro'),'commissioner',pg_temp.o_new(501,'Representante Silva'))))",
    );
    expect(await officiating(101)).toMatchObject({
      referee: { name: "Árbitro" },
      commissioner: {
        id: "fd600000-0000-4000-8000-000000000501",
        name: "Representante Silva",
      },
    });

    // Cliente antigo: omite "commissioner" e mantém o representante gravado.
    await db.exec(
      "select public.save_game_editor(jsonb_set(jsonb_set(pg_temp.o_command(102,jsonb_set(pg_temp.o_empty(),'{scorer}',pg_temp.o_new(502,'Apontador'))),'{game,id}',to_jsonb(pg_temp.o_id(101))),'{expectedVersion}','1'))",
    );
    const kept = await officiating(101);
    expect(kept).toMatchObject({
      referee: null,
      scorer: { name: "Apontador" },
      commissioner: { name: "Representante Silva" },
    });

    // Limpeza explícita pelo cliente novo.
    await db.exec(
      "select public.save_game_editor(jsonb_set(jsonb_set(pg_temp.o_command(104,pg_temp.o_empty()||'{\"commissioner\":null}'::jsonb),'{game,id}',to_jsonb(pg_temp.o_id(101))),'{expectedVersion}','2'))",
    );
    const cleared = await officiating(101);
    expect(cleared).not.toHaveProperty("commissioner");
    expect(Object.keys(cleared).sort()).toEqual(
      ["referee", "scorer", "shotClock", "timer", "umpire1", "umpire2"].sort(),
    );

    await db.exec("savepoint same_person");
    // A mesma pessoa não pode ser árbitro e representante no mesmo jogo.
    await expect(
      db.exec(
        "select public.save_game_editor(pg_temp.o_command(106,pg_temp.o_empty()||jsonb_build_object('referee',pg_temp.o_existing(500),'commissioner',pg_temp.o_existing(500))))",
      ),
    ).rejects.toThrow(/invalid_officiating/);
    await db.exec("rollback to savepoint same_person");
    // Chave desconhecida continua recusada.
    await expect(
      db.exec(
        "select public.save_game_editor(pg_temp.o_command(108,pg_temp.o_empty()||'{\"fiscal\":null}'::jsonb))",
      ),
    ).rejects.toThrow(/invalid_officiating/);
    await db.exec("rollback");
  } finally {
    await db.close();
  }
}, 60000);

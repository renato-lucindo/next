import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";
import { positions } from "../text-import/contract";
import { createFibaRules } from "./defaults";
import { draftDocumentSchema } from "./draft-contract";
import { competitionSetupSchema, defaultCompetitionSetup } from "./format";
import { regulationDefinitionSchema } from "./persistence-contract";

const id = (n: number) =>
  `fdc00000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const group = (n: number) => ({
  id: id(20 + n),
  name: `Grupo ${n}`,
  registrationIds: [id(n * 2 + 1), id(n * 2 + 2)],
  gameIds: [],
});
const pool = {
  id: id(30),
  phaseId: id(10),
  size: 2,
  directPerGroup: 1,
  extras: [{ position: 2, count: 1 }],
  comparison: ["league_points_per_game", "wins"],
  manualOrder: [id(1), null],
};
const series = (home: unknown, away: unknown) => ({
  id: id(40),
  phaseId: id(11),
  name: "Final",
  format: "single",
  home,
  away,
  games: [{ slot: 1, gameId: id(50) }],
});
const definition = (over: Record<string, unknown> = {}) => ({
  registrationIds: [id(1), id(2), id(3), id(4)],
  occurrenceRules: { wo: null },
  groupPhases: [
    {
      phaseId: id(10),
      name: "Fase",
      rules: createFibaRules(),
      groups: [group(0), group(1)],
    },
  ],
  knockoutPhases: [{ id: id(11), name: "Mata-mata" }],
  qualificationPools: [pool],
  series: [
    series(
      { kind: "qualification_rank", poolId: id(30), position: 1 },
      { kind: "qualification_rank", poolId: id(30), position: 2 },
    ),
  ],
  ...over,
});
const registration = (registrationId: string) => ({
  kind: "registration",
  registrationId,
});

it("banco e site concordam sobre classificação geral, rascunho com confrontos e posições", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(platform);
    for (const f of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
    const sql = async (fn: string, value: unknown) =>
      (
        await db.query<{ ok: boolean }>(`select ${fn} as ok`, [
          JSON.stringify(value),
        ])
      ).rows[0].ok;

    const definitions: [string, boolean, unknown][] = [
      ["com classificação geral", true, definition()],
      [
        "sem classificação geral",
        true,
        definition({
          qualificationPools: undefined,
          series: [series(registration(id(1)), registration(id(2)))],
        }),
      ],
      [
        "classificação inexistente",
        false,
        definition({ qualificationPools: [] }),
      ],
      [
        "critério repetido",
        false,
        definition({
          qualificationPools: [{ ...pool, comparison: ["wins", "wins"] }],
        }),
      ],
      [
        "campo desconhecido",
        false,
        definition({ qualificationPools: [{ ...pool, extra: 1 }] }),
      ],
      [
        "tamanho zero",
        false,
        definition({ qualificationPools: [{ ...pool, size: 0 }] }),
      ],
    ];
    for (const [label, valid, value] of definitions) {
      expect(regulationDefinitionSchema.safeParse(value).success, label).toBe(
        valid,
      );
      expect(
        await sql("private.valid_regulation_definition($1::jsonb)", value),
        label,
      ).toBe(valid);
      const setup = {
        ...defaultCompetitionSetup(),
        mode: "custom",
        customDefinition: value,
      };
      expect(competitionSetupSchema.safeParse(setup).success, label).toBe(
        valid,
      );
      expect(
        await sql("private.valid_competition_setup($1::jsonb)", setup),
        label,
      ).toBe(valid);
    }

    const drafts: [string, boolean, unknown][] = [
      ["classificação geral", true, definition()],
      [
        "confronto preenchido",
        true,
        definition({
          series: [series(registration(id(1)), registration(id(2)))],
        }),
      ],
      [
        "confronto em branco",
        true,
        definition({
          series: [
            series(registration(""), {
              kind: "qualification_rank",
              poolId: "",
              position: 1,
            }),
          ],
        }),
      ],
      [
        "referência inválida",
        false,
        definition({ series: [series(registration("x"), registration(""))] }),
      ],
      [
        "classificação malformada",
        false,
        definition({ qualificationPools: [{ ...pool, comparison: [] }] }),
      ],
    ];
    for (const [label, valid, value] of drafts) {
      expect(
        draftDocumentSchema.safeParse({ definition: value }).success,
        label,
      ).toBe(valid);
      expect(
        await sql("private.valid_regulation_draft($1::jsonb)", {
          definition: value,
        }),
        label,
      ).toBe(valid);
    }

    const player = (position: string) => ({
      name: "Ana",
      jersey: null,
      nickname: null,
      birthDate: null,
      birthYear: null,
      positions: [position],
      heightCm: null,
      weightKg: null,
      dominantHand: "right",
      federationRegistration: null,
    });
    // As formas sem hífen existem em revisões gravadas antes da padronização.
    for (const position of [...positions, "Ala Armador", "Ala Pivô"])
      expect(
        await sql(
          "private.valid_import_data($1::jsonb,true)",
          player(position),
        ),
        position,
      ).toBe(true);
    expect(
      await sql("private.valid_import_data($1::jsonb,true)", player("Goleiro")),
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 60000);

import { afterAll, beforeAll, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { platform } from "../../tests/fixtures/database-platform";
import { extractSupportedPdf } from "./extract";
import {
  pdfReviewSnapshotSchema,
  type PdfReviewSnapshot,
} from "./source-contract";
import {
  pdfSetupContextSchema,
  setupPdfReviewSchema,
  type PdfSetupContext,
  type SetupPdfReview,
} from "./setup-contract";
import { buildSetup, initialEdits, planSetup } from "./setup-plan";

const uid = (n: number) =>
  `fdb00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const root =
    "especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/modulos/source/docs/plan/referencias/modelos-boxscore/",
  adult = uid(12);
let db: PGlite;
let next = 1000;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(platform);
  for (const f of (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
  await db.exec(`
    insert into auth.users(id) values('${uid(1)}'),('${uid(2)}');
    insert into public.admin_access(user_id) values('${uid(1)}');
    insert into public.championships(id,name) values('${uid(10)}','Copa');
    insert into public.seasons(id,championship_id,year) values('${uid(11)}','${uid(10)}',2026);
    insert into public.disputes(id,season_id,gender,category,division) values
      ('${adult}','${uid(11)}','masculino','Adulto','Série Ouro'),
      ('${uid(13)}','${uid(11)}','masculino','Sub-22',null);
    insert into public.teams(id,name,abbreviation) values('${uid(20)}','Alcateia','ALC'),('${uid(21)}','AVABES','AVA');
    insert into public.registrations(id,dispute_id,team_id,name) values
      ('${uid(30)}','${uid(13)}','${uid(20)}','Alcateia'),
      ('${uid(31)}','${adult}','${uid(21)}','AVABES');
    insert into public.persons(id,name) values
      ('${uid(40)}','Atos Lorenzo Rosa'),('${uid(41)}','Igor Almeida'),('${uid(42)}','Marcus V. S. Morais'),('${uid(43)}','Bruno Curto Santana');
    insert into private.athletes(person_id,sex) values('${uid(40)}','male'),('${uid(41)}','male'),('${uid(42)}','male'),('${uid(43)}','male');
    insert into public.roster_entries(id,registration_id,dispute_id,person_id,jersey) values
      ('${uid(50)}','${uid(30)}','${uid(13)}','${uid(40)}','44'),
      ('${uid(51)}','${uid(30)}','${uid(13)}','${uid(41)}','8'),
      ('${uid(52)}','${uid(30)}','${uid(13)}','${uid(42)}',null),
      ('${uid(53)}','${uid(31)}','${adult}','${uid(43)}','6');
  `);
  await login(1);
}, 60000);
afterAll(() => db.close());

async function login(user: number) {
  await db.exec(
    `reset role;select set_config('request.jwt.claim.sub','${uid(user)}',false);set role authenticated;`,
  );
}
async function rpc(name: string, ...args: unknown[]) {
  const text = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a)));
  const cast = args
    .map((a, i) => `$${i + 1}::${typeof a === "string" ? "uuid" : "jsonb"}`)
    .join(",");
  return (
    await db.query<{ r: unknown }>(`select public.${name}(${cast}) r`, text)
  ).rows[0].r;
}
async function upload(path: string) {
  const bytes = new Uint8Array(await readFile(path)),
    p = await extractSupportedPdf(bytes, "jogo.pdf", "application/pdf"),
    id = uid(next++),
    commandId = uid(next++);
  await rpc("prepare_pdf_source", {
    commandId,
    source: {
      id,
      disputeId: adult,
      filename: p.filename,
      sha256: p.sha256,
      byteSize: bytes.length,
      pageCount: p.pageCount,
      parsed: p.parsed,
    },
  });
  await db.query(
    "insert into storage.objects(bucket_id,name,metadata,owner_id) values('boxscore-sources',$1,$2::jsonb,$3)",
    [
      `sources/${id}.pdf`,
      JSON.stringify({ mimetype: "application/pdf", size: bytes.length }),
      uid(1),
    ],
  );
  await rpc("finish_pdf_source", { commandId, sourceId: id });
  return id;
}
const review = async (id: string) =>
  pdfReviewSnapshotSchema.parse(await rpc("get_pdf_review", id));
const context = async (id: string) =>
  pdfSetupContextSchema.parse(await rpc("get_pdf_setup", id, adult));
const build = (
  s: PdfReviewSnapshot,
  c: PdfSetupContext,
  edit: (e: ReturnType<typeof initialEdits>) => void = () => {},
) => {
  const edits = initialEdits(s);
  edit(edits);
  const plan = planSetup(s, s.document, c, edits, "masculino");
  return {
    plan,
    command: () =>
      setupPdfReviewSchema.parse(
        buildSetup(s, s.document, c, edits, plan, "masculino", ""),
      ),
  };
};
const count = async (table: string) =>
  (await db.query<{ n: number }>(`select count(*)::int n from ${table}`))
    .rows[0].n;

let first: string, applied: SetupPdfReview;
it("sugere equipes, jogo e cadastros compatíveis sem gravar nada", async () => {
  first = await upload(`${root}Box Score FIBA ALC vs AVA 09 maio.pdf`);
  const before = await count("public.persons"),
    { plan } = build(await review(first), await context(first));
  expect(plan.teams).toEqual([`team:${uid(20)}`, `registration:${uid(31)}`]);
  expect(plan.game).toBe("new");
  const row = (name: string) =>
    plan.rows.find((r) => r.source.name.startsWith(name))!;
  // Same spelling is linked; a short or initialed name waits for the reviewer.
  expect(row("Atos").choice).toBe(`person:${uid(40)}`);
  expect(row("Igor").choice).toBe("");
  expect(row("Igor").compatible[0]).toMatchObject({
    person: { id: uid(41), contexts: ["Alcateia · Sub-22"] },
  });
  expect(row("Marcos Vinicius Siravegna").compatible[0].person.id).toBe(
    uid(42),
  );
  expect(row("Diego").choice).toBe("new");
  expect(row("Bruno Curto").choice).toBe(`person:${uid(43)}`);
  expect(plan.problems).toEqual(["Falta resolver 2 atletas."]);
  expect(await count("public.persons")).toBe(before);
});

it("cria jogo, inscrição e atletas de uma vez, e repetir não duplica", async () => {
  const s = await review(first),
    { plan, command } = build(s, await context(first), (e) => {
      for (const [name, id] of [
        ["Igor", 41],
        ["Marcos Vinicius Siravegna", 42],
      ] as const) {
        const index = s.source.parsed.teams[0].players.findIndex((p) =>
          p.name.startsWith(name),
        );
        e.rows[`0:${index}`] = { choice: `person:${uid(id)}` };
      }
    });
  expect(plan.problems).toEqual([]);
  expect(plan.counts).toMatchObject({
    games: 1,
    teams: 0,
    registrations: 1,
    linked: 1,
    enrolled: 3,
  });
  applied = command();
  const people = await count("public.persons");
  expect(await rpc("setup_pdf_review", applied)).toEqual({
    id: first,
    version: 1,
  });
  expect(await count("public.persons")).toBe(people + plan.counts.people);
  const totals = [
    await count("public.persons"),
    await count("public.roster_entries"),
    await count("public.games"),
  ];
  expect(await rpc("setup_pdf_review", applied)).toEqual({
    id: first,
    version: 1,
  });
  expect([
    await count("public.persons"),
    await count("public.roster_entries"),
    await count("public.games"),
  ]).toEqual(totals);
  const saved = await review(first);
  expect(saved.document.gameId).toBe(applied.game!.game.id);
  expect(saved.document.mappings.every((m) => m.rosterEntryId)).toBe(true);
  // Reopening finds the same game and everyone already linked.
  const again = build(saved, await context(first)).plan;
  expect(again.game).toBe(`game:${applied.game!.game.id}`);
  expect(again.counts).toMatchObject({ games: 0, enrolled: 0, people: 0 });
  expect(again.problems).toEqual([]);
});

it("uma recusa no meio não deixa nada criado", async () => {
  const id = await upload(`${root}Box Score FIBA IVV vs CAC 06 maio.pdf`),
    { plan, command } = build(await review(id), await context(id), (e) => {
      e.teams = ["new", "new"];
    });
  expect(plan.problems).toEqual([]);
  const good = command(),
    bad = structuredClone(good);
  bad.entries.at(-1)!.entry.personId = applied.persons[0].person.id;
  const before = [
    await count("public.teams"),
    await count("public.persons"),
    await count("public.games"),
  ];
  await expect(rpc("setup_pdf_review", bad)).rejects.toMatchObject({
    code: "PT409",
    message: "athlete_already_registered",
  });
  expect([
    await count("public.teams"),
    await count("public.persons"),
    await count("public.games"),
  ]).toEqual(before);
  await rpc("setup_pdf_review", good);
  expect(await count("public.teams")).toBe(before[0] + 2);
});

it("só cria: recusa edição de registro existente, outro campeonato e quem não é administrador", async () => {
  const change = (edit: (c: SetupPdfReview) => void) => {
    const c = structuredClone(applied);
    edit(c);
    return rpc("setup_pdf_review", c);
  };
  await expect(
    change((c) => {
      c.persons[0].expectedVersion = 1;
    }),
  ).rejects.toMatchObject({ code: "PT400" });
  await expect(
    change((c) => {
      c.persons[0].disputeId = uid(13);
    }),
  ).rejects.toMatchObject({ code: "PT400" });
  await expect(
    change((c) => {
      c.entries[0].entry.registrationId = uid(30);
    }),
  ).rejects.toMatchObject({ code: "PT400" });
  await login(2);
  await expect(rpc("setup_pdf_review", applied)).rejects.toMatchObject({
    code: "PT403",
  });
  await expect(rpc("get_pdf_setup", first, adult)).rejects.toMatchObject({
    code: "PT403",
  });
  await login(1);
});

// Local check with every real PDF: PDF_DIR=/path npx vitest run src/boxscore/setup-database.test.ts
const local = process.env.PDF_DIR;
it.runIf(local)(
  "todos os PDFs da pasta passam pela criação",
  async () => {
    const report: string[] = [];
    for (const f of readdirSync(local!).filter((f) =>
      f.startsWith("Box Score"),
    )) {
      let id: string;
      try {
        id = await upload(`${local}/${f}`);
      } catch (e) {
        report.push(`${f}: ${(e as Error).message}`);
        continue;
      }
      const s = await review(id),
        c = await context(id),
        auto = build(s, c).plan;
      const { plan, command } = build(s, c, (e) => {
        auto.teams.forEach((t, i) => {
          if (!t) e.teams[i] = "new";
        });
        if (!auto.game) e.game = "new";
        for (const r of auto.rows)
          if (r.blocked)
            e.rows[r.key] = {
              choice: r.compatible[0]
                ? `person:${r.compatible[0].person.id}`
                : "new",
            };
      });
      report.push(
        `${f}: equipes ${auto.teams.map((t) => t.split(":")[0] || "?")} jogo ${auto.game.split(":")[0]} ${JSON.stringify(plan.counts)}\n   ` +
          auto.rows
            .filter((r) => r.blocked)
            .map(
              (r) =>
                `#${r.jersey} ${r.source.name} ~ ${r.compatible.map((x) => `${x.person.name} ${Math.round(x.score * 100)}% #${x.person.entry?.jersey}`).join(" | ")}`,
            )
            .join("\n   "),
      );
      if (plan.problems.length) report.push(`   !! ${plan.problems.join(" ")}`);
      else await rpc("setup_pdf_review", command());
    }
    console.log(report.join("\n"));
  },
  120000,
);

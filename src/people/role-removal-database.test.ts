import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { platform } from "../../tests/fixtures/database-platform";

const uid = (n: number) =>
  `fdb00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const athlete = {
  sex: "female",
  birthDate: null,
  federationRegistration: null,
};
let db: PGlite;
let command = 100;

beforeAll(async () => {
  db = await PGlite.create();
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
    insert into public.registrations(id,dispute_id,team_id,name) values('${uid(14)}','${uid(12)}','${uid(13)}','Lobos');
    select set_config('request.jwt.claim.sub','${uid(1)}',false);
    set role authenticated;`);
}, 60000);
afterAll(() => db.close());

const person = (
  n: number,
  expectedVersion: number,
  roles: { athlete: typeof athlete | null; coach: boolean },
) =>
  db.query("select public.save_person($1::jsonb)", [
    JSON.stringify({
      commandId: uid(command++),
      expectedVersion,
      disputeId: null,
      confirmHomonym: false,
      person: {
        id: uid(n),
        name: `Pessoa ${n}`,
        nickname: null,
        publicBirthYear: null,
        heightCm: null,
        weightKg: null,
        position: null,
        dominantHand: null,
        originCity: null,
        originState: null,
        biography: null,
        ...roles,
      },
    }),
  ]);
const staff = (
  entry: number,
  n: number,
  expectedVersion: number,
  active: boolean,
) =>
  db.query("select public.save_staff_entry($1::jsonb)", [
    JSON.stringify({
      commandId: uid(command++),
      expectedVersion,
      entry: {
        id: uid(entry),
        registrationId: uid(14),
        personId: uid(n),
        role: "assistant",
        active,
      },
    }),
  ]);
const enroll = (entry: number, n: number) =>
  db.query("select public.save_roster_entry($1::jsonb)", [
    JSON.stringify({
      commandId: uid(command++),
      expectedVersion: 0,
      entry: {
        id: uid(entry),
        registrationId: uid(14),
        personId: uid(n),
        jersey: null,
        active: true,
      },
    }),
  ]);
const value = async (sql: string) =>
  (await db.query<{ v: unknown }>(`select ${sql} v`)).rows[0].v;
const roles = (n: number) =>
  value(
    `jsonb_build_object('coach',public.get_person('${uid(n)}')->'coach','athlete',public.get_person('${uid(n)}')->'athlete'<>'null'::jsonb)`,
  );
const found = (n: number, kind: string) =>
  value(
    `jsonb_array_length(public.list_persons('Pessoa ${n}','${kind}')->'items')`,
  );

it("retira o papel de técnico e preserva o vínculo encerrado", async () => {
  await person(20, 0, { athlete, coach: true });
  await staff(30, 20, 0, true);
  await expect(person(20, 1, { athlete, coach: false })).rejects.toMatchObject({
    code: "PT400",
    message: "coach_role_in_use",
  });
  expect(await roles(20)).toEqual({ coach: true, athlete: true });
  await staff(30, 20, 1, false);
  await person(20, 1, { athlete, coach: false });
  expect(await roles(20)).toEqual({ coach: false, athlete: true });
  expect(await found(20, "coach")).toBe(0);
  expect(await found(20, "athlete")).toBe(1);
  expect(
    await value(
      `jsonb_array_length(public.list_staff('${uid(14)}',false)->'items')`,
    ),
  ).toBe(1);
  await expect(staff(31, 20, 0, true)).rejects.toMatchObject({
    code: "PT400",
    message: "invalid_staff_context",
  });
});

it("devolve o papel de técnico ao marcar de novo", async () => {
  await person(20, 2, { athlete, coach: true });
  expect(await roles(20)).toEqual({ coach: true, athlete: true });
  await staff(31, 20, 0, true);
});

it("retira o papel de atleta só de quem nunca foi inscrito", async () => {
  await person(21, 0, { athlete, coach: true });
  await person(21, 1, { athlete: null, coach: true });
  expect(await roles(21)).toEqual({ coach: true, athlete: false });
  await person(22, 0, { athlete, coach: true });
  await enroll(40, 22);
  await expect(
    person(22, 1, { athlete: null, coach: true }),
  ).rejects.toMatchObject({ code: "PT400", message: "athlete_role_in_use" });
  expect(await roles(22)).toEqual({ coach: true, athlete: true });
});

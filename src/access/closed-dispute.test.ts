import { expect, it } from "vitest";
import { SupabaseAchievements } from "../achievements/provider";
import { SupabaseGames } from "../games/provider";
import { rejectClosedDispute } from "./provider";

const closed = () =>
  Promise.resolve(
    Response.json({ message: "dispute_closed" }, { status: 409 }),
  );
const config = { url: "https://db.example.test", key: "fixture" };
const expected = { status: 400, code: "dispute_closed" };

it("explica que o campeonato está encerrado em vez de pedir recarga", async () => {
  await expect(
    new SupabaseGames(config, closed).getSheet("token", crypto.randomUUID()),
  ).rejects.toMatchObject(expected);
  await expect(
    new SupabaseAchievements(config, closed).getWorkspace(
      "token",
      crypto.randomUUID(),
    ),
  ).rejects.toMatchObject(expected);
});
it("deixa os outros conflitos seguirem com o corpo intacto", async () => {
  const conflict = Response.json(
    { message: "version_conflict" },
    { status: 409 },
  );
  await rejectClosedDispute(conflict);
  expect(await conflict.json()).toEqual({ message: "version_conflict" });
  await rejectClosedDispute(new Response("indisponível", { status: 409 }));
});

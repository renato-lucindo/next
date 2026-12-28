import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { normalizeConfirmedGame } from "../src/statistics/confirmed-facts";
import { playerPublicFixture } from "./fixtures/player-public-browser";
import { confirmedPdfFixture } from "./fixtures/statistics-publications";

for (const width of [390, 940, 1366])
  test(`${width}px: perfil mostra os números do box score`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const f = await playerPublicFixture(page);
    const played = normalizeConfirmedGame(
      await confirmedPdfFixture("Box Score FIBA ALC vs AVA 09 maio.pdf"),
    )
      .filter((r) => r.played)
      .sort((a, b) => b.scoring!.points - a.scoring!.points);
    f.source.participations.forEach((p, i) => {
      const { source, scoring, advanced, foulsCommitted, foulsReceived } =
        played[i];
      Object.assign(p.fact, {
        source,
        scoring,
        advanced,
        foulsCommitted,
        foulsReceived,
        publicationVersion: played[i].publicationVersion,
        discipline: null,
      });
    });
    const latest = played[1].advanced!.statistics;
    const shot = (name: string) =>
      page.screenshot({
        path: info.outputPath(`${name}-${width}.png`),
        fullPage: true,
      });
    const check = async () => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      expect(
        (await new AxeBuilder({ page }).include("main").analyze()).violations,
      ).toEqual([]);
    };

    await page.goto(f.url);
    const headline = page.locator(".player-headline dl > div");
    await expect(headline).toHaveCount(7);
    await expect(headline.nth(5)).toContainText("REB");
    await expect(headline.nth(5).locator("dd")).toHaveText(
      new RegExp(`^${latest.rebounds}(,0)?$`, "u"),
    );
    await shot("resumo");
    await check();

    await page.goto(f.url + "?secao=estatisticas");
    const table = page.getByRole("table", {
      name: "Estatísticas por campeonato",
    });
    for (const label of ["MIN", "REB", "AST", "AP", "3P%", "LL%", "EF"])
      await expect(
        table.locator("thead").getByText(label, { exact: true }),
      ).toHaveCount(1);
    if (width === 1366)
      expect(
        await page
          .locator(".player-scroll")
          .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      ).toBe(true);
    await expect(page.locator(".player-scroll-hint")).toBeVisible({
      visible: width < 1366,
    });
    await shot("estatisticas");
    await check();
    await page.getByRole("button", { name: "Filtrar e ajustar" }).click();
    await page.getByLabel("+/- · Saldo em quadra").check();
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(
      table.locator("thead").getByText("+/-", { exact: true }),
    ).toHaveCount(1);

    await page.goto(f.url + "?secao=jogos");
    await expect(
      page.getByRole("table", { name: "Jogos do atleta", exact: true }),
    ).toContainText("REB");
    await shot("jogos");
    await check();

    await page.goto(f.url + "?secao=historico");
    await expect(
      page.locator('.player-records [data-metric="rebounds"]'),
    ).toContainText(
      String(
        Math.max(
          ...played.slice(0, 2).map((r) => r.advanced!.statistics.rebounds),
        ),
      ),
    );
    await shot("carreira");
    await check();
  });

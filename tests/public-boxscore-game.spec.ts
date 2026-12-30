import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { confirmedPdfFixture } from "./fixtures/statistics-publications";

for (const width of [360, 390, 940, 1366])
  test(`${width}px: jogo de PDF mostra o box score completo`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    const r = await confirmedPdfFixture(
      "Box Score FIBA ALC vs AVA 09 maio.pdf",
    );
    r.facts.players.forEach((p, i) => {
      p.person.name = ["Bernardo Furtado", "Rafael Perim", "Caio Nunes"][i % 3];
    });
    r.facts.players.at(-1)!.person.name =
      "Maximiliano Albuquerque de Vasconcelos Figueiredo";
    await page.route("**/api/public/games/" + r.id, (route) =>
      route.fulfill({ json: r }),
    );
    await page.goto("http://127.0.0.1:5174/resultado.html#" + r.id);
    const tables = page.locator(".boxscore-table");
    await expect(tables).toHaveCount(2);
    const group = (name: string) =>
      page
        .getByRole("group", { name: "Recorte das estatísticas individuais" })
        .getByRole("button", { name, exact: true });
    const heads = () =>
      tables
        .first()
        .locator("thead th:not(.jersey-cell, .athlete-cell)")
        .allInnerTexts();
    // Every statistic fits the width in one of the three groups.
    const fits = async (name: string) => {
      await page.screenshot({
        path: info.outputPath(`boxscore-${name}-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(() => {
          const scroll = [
              ...document.querySelectorAll<HTMLElement>(".public-athletes"),
            ],
            [first, second] = scroll.map((s) => s.getBoundingClientRect());
          return {
            page: document.documentElement.scrollWidth > innerWidth,
            inner: scroll.some((s) => s.scrollWidth > s.clientWidth + 1),
            stacked: second.top > first.bottom,
            clipped: [
              ...document.querySelectorAll<HTMLElement>(
                ".boxscore-table td, .boxscore-table thead th, .boxscore-table .game-header-tip",
              ),
            ]
              .filter((c) => c.scrollWidth > c.clientWidth + 1)
              .map((c) => c.textContent),
          };
        }),
      ).toEqual({
        page: false,
        inner: false,
        stacked: width < 1200,
        clipped: [],
      });
    };
    expect(await heads()).toEqual([
      "MIN",
      "PTS",
      "REB",
      "AST",
      "BR",
      "TO",
      "EF",
    ]);
    await fits("principais");
    const athlete = r.facts.players.find((p) => p.side === "home" && p.played)!;
    const row = tables.first().locator(`tr[data-jersey="${athlete.jersey}"]`);
    await expect(row.locator('[data-stat="rebounds"]')).toHaveText(
      String(athlete.advanced!.rebounds),
    );
    await expect(tables.first().locator("tfoot .points-cell")).toHaveText(
      String(r.facts.teams.home.points),
    );

    await group("Arremessos").click();
    expect(await heads()).toEqual([
      "AP",
      "2P",
      "2P%",
      "3P",
      "3P%",
      "LL",
      "LL%",
    ]);
    await fits("arremessos");
    await expect(row.locator('[data-stat="twoMade"]')).toHaveText(
      `${athlete.two}/${athlete.advanced!.twoPoints.attempted}`,
    );
    const shots = r.facts.players
      .filter((p) => p.side === "home" && p.played)
      .map((p) => p.advanced!.fieldGoals);
    const rate =
      (100 * shots.reduce((n, a) => n + a.made, 0)) /
      shots.reduce((n, a) => n + a.attempted, 0);
    await expect(tables.first().locator("tfoot td").first()).toHaveText(
      rate.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    );

    await group("Outros").click();
    expect(await heads()).toEqual(["RO", "RD", "ER", "FC", "FR", "+/-"]);
    await expect(group("Outros")).toHaveAttribute("aria-pressed", "true");
    await fits("outros");
    if (width < 600) {
      // Same density as Jogadores: 11px, one line per athlete.
      const compact = await tables.first().evaluate((t) => {
        return {
          font: getComputedStyle(t.querySelector("tbody td:last-child")!)
            .fontSize,
          row: Math.max(
            ...[...t.querySelectorAll("tbody tr, tfoot tr")].map(
              (tr) => tr.getBoundingClientRect().height,
            ),
          ),
        };
      });
      expect(compact.font).toBe("11px");
      expect(compact.row).toBeLessThanOrEqual(30);
    }
    expect(
      (await new AxeBuilder({ page }).include("main").analyze()).violations,
    ).toEqual([]);
  });

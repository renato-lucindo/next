import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { confirmedPdfFixture } from "./fixtures/statistics-publications";

for (const width of [390, 940, 1366])
  test(`${width}px: jogo de PDF mostra o box score completo`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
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
    for (const label of [
      "MIN",
      "AP",
      "2P%",
      "3P%",
      "LL%",
      "REB",
      "AST",
      "ER",
      "BR",
      "TO",
      "EF",
      "+/-",
    ])
      await expect(
        tables.first().locator("thead").getByText(label, { exact: true }),
      ).toHaveCount(1);
    const athlete = r.facts.players.find((p) => p.side === "home" && p.played)!;
    const row = tables.first().locator(`tr[data-jersey="${athlete.jersey}"]`);
    await expect(row.locator('[data-stat="rebounds"]')).toHaveText(
      String(athlete.advanced!.rebounds),
    );
    await expect(row.locator('[data-stat="twoMade"]')).toHaveText(
      `${athlete.two}/${athlete.advanced!.twoPoints.attempted}`,
    );
    await expect(tables.first().locator("tfoot .points-cell")).toHaveText(
      String(r.facts.teams.home.points),
    );

    const shots = r.facts.players
      .filter((p) => p.side === "home" && p.played)
      .map((p) => p.advanced!.fieldGoals);
    const rate =
      (100 * shots.reduce((n, a) => n + a.made, 0)) /
      shots.reduce((n, a) => n + a.attempted, 0);
    await expect(tables.first().locator("tfoot td").nth(4)).toHaveText(
      rate.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    );

    await page.screenshot({
      path: info.outputPath(`boxscore-${width}.png`),
      fullPage: true,
    });
    const layout = await page.evaluate(() => {
      const scroll = [
        ...document.querySelectorAll<HTMLElement>(".public-athletes"),
      ];
      const clipped = [
        ...document.querySelectorAll<HTMLElement>(
          ".boxscore-table td, .boxscore-table thead th, .boxscore-table .game-header-tip",
        ),
      ]
        .filter((c) => c.scrollWidth > c.clientWidth + 1)
        .map((c) => c.textContent);
      const [first, second] = scroll.map((s) => s.getBoundingClientRect());
      return {
        page: document.documentElement.scrollWidth > innerWidth,
        inner: scroll[0].scrollWidth > scroll[0].clientWidth + 1,
        stacked: second.top > first.bottom,
        clipped,
      };
    });
    expect(layout).toEqual({
      page: false,
      inner: width < 1366,
      stacked: true,
      clipped: [],
    });
    await expect(page.locator(".scroll-hint").first()).toBeVisible({
      visible: width === 390,
    });
    if (width === 390) {
      // Same density as Jogadores: 11px, one line per athlete, more columns.
      const compact = await tables.first().evaluate((t) => {
        const right = t.parentElement!.getBoundingClientRect().right;
        return {
          font: getComputedStyle(t.querySelector("tbody td:last-child")!)
            .fontSize,
          row: Math.max(
            ...[...t.querySelectorAll("tbody tr, tfoot tr")].map(
              (tr) => tr.getBoundingClientRect().height,
            ),
          ),
          metrics: [
            ...t.querySelectorAll("thead th:not(.jersey-cell, .athlete-cell)"),
          ].filter((h) => h.getBoundingClientRect().right <= right + 1).length,
        };
      });
      expect(compact.font).toBe("11px");
      expect(compact.row).toBeLessThanOrEqual(30);
      expect(compact.metrics).toBeGreaterThanOrEqual(7);
    }
    const scroll = page.locator(".public-athletes").first();
    await scroll.evaluate((e) => (e.scrollLeft = e.scrollWidth));
    await expect(row.locator(".athlete-cell")).toBeInViewport({ ratio: 1 });
    await expect(row.locator("td").last()).toBeInViewport({ ratio: 0.9 });
    await scroll.evaluate((e) => (e.scrollLeft = 0));
    expect(
      (await new AxeBuilder({ page }).include("main").analyze()).violations,
    ).toEqual([]);
  });

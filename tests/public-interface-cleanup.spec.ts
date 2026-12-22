import { test, expect } from "@playwright/test";
import { closeFilters, openTeams } from "./fixtures/filter-panel";
import { teamProfileBrowserFixture } from "./fixtures/team-profile";
import { playerPublicFixture } from "./fixtures/player-public-browser";
import { teamPublicFixture } from "./fixtures/team-public-browser";

test("refinamento público: consultas coletivas preservam carregamento acessível sem texto redundante", async ({
  page,
}) => {
  const f = await teamProfileBrowserFixture(page);
  for (const general of [false, true]) {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/public/teams/**", async (route) => {
      await pending;
      await route.fallback();
    });
    await page.goto(
      general ? f.url.split("?")[0] + "?secao=estatisticas" : f.url,
    );
    const result = page.locator(
      general
        ? ".team-profile-participation-results"
        : ".team-profile-collective",
    );
    await expect(result).toHaveAttribute("aria-busy", "true");
    await expect(
      page.getByText("Consultando estatísticas", { exact: false }),
    ).toHaveCount(0);
    release();
    await expect(result).toHaveAttribute("aria-busy", "false");
    await expect(result.getByRole("table")).toBeVisible();
  }
});

for (const width of [320, 375, 390, 430, 639, 640, 768, 1366]) {
  test(`refinamento público: cabeçalho enxuto e busca alinhada em ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await teamProfileBrowserFixture(page);
    await page.goto(`http://127.0.0.1:5174/publico.html#${f.source.disputeId}`);
    const table = page.locator(
      ".public-main[data-standings] .standings-explorer",
    );
    await expect(table).toBeVisible();
    await expect(page.locator(".public-dispute-status")).toHaveCount(0);
    await expect(
      page.locator(
        ".public-header .public-admin, .public-header .public-catalog-link",
      ),
    ).toHaveCount(0);
    const search = page.locator(".public-search-row form");
    await expect(search).toHaveCount(1);
    const sections = page.locator(".dispute-navigation");
    if (width > 1050) {
      await expect
        .poll(async () => {
          const a = (await search.boundingBox())!,
            b = (await table.boundingBox())!;
          return Math.max(Math.abs(a.x - b.x), Math.abs(a.width - b.width));
        })
        .toBeLessThan(2);
      expect((await search.boundingBox())!.y).toBeGreaterThan(
        (await sections.boundingBox())!.y,
      );
    } else {
      // Celular e tablet: busca encaixada na barra, na linha da marca.
      await expect(page.locator(".public-bar form")).toHaveCount(1);
      const mark = (await page.locator(".public-bar .brand").boundingBox())!,
        field = (await search.boundingBox())!;
      expect(field.x).toBeGreaterThan(mark.x + mark.width);
      expect(
        Math.abs(field.y + field.height / 2 - mark.y - mark.height / 2),
      ).toBeLessThan(2);
      expect((await sections.boundingBox())!.y).toBeGreaterThan(field.y);
    }
    await page.evaluate(() => {
      document.body.style.minHeight = "3000px";
      document.querySelector<HTMLElement>("#root")!.style.minHeight = "3000px";
      scrollTo(0, 400);
    });
    await expect
      .poll(async () => (await page.locator(".public-bar").boundingBox())!.y)
      .toBe(0);
    await page.evaluate(() => scrollTo(0, 0));
    if ([320, 390, 1366].includes(width))
      await page.screenshot({
        path: info.outputPath(`classificacao-${width}.png`),
        fullPage: true,
      });
    await page.goto(f.url);
    const games = page.locator(".team-profile-games");
    if (width < 640) {
      await expect(games.locator(".profile-match-row").first()).toBeVisible();
      await expect(games.locator(".player-match-team").first()).toHaveCSS(
        "overflow-wrap",
        "normal",
      );
      await expect(games.locator(".player-team-full").first()).toBeVisible();
    } else await expect(games.locator(".profile-match-row")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "← Voltar às equipes", exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("navigation", { name: "Seções da disputa" })
        .getByRole("link", { name: "Equipes", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath(`cabecalho-${width}.png`),
      fullPage: true,
    });
  });

  test(`refinamento público: recordes completos em ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await playerPublicFixture(page, { long: true });
    for (const [i, p] of f.source.participations.entries())
      p.game.date = `2026-10-${String(i + 1).padStart(2, "0")}`;
    await page.goto(f.url + "?secao=historico");
    const table = page.getByRole("table", {
      name: "Recordes da carreira",
      exact: true,
    });
    await expect(
      table.locator(".player-record-group-heading > th > div > span"),
    ).toHaveText([
      "Pontos",
      "2 Pontos Convertidos",
      "3 Pontos Convertidos",
      "Lances Livres Convertidos",
    ]);
    await table
      .getByRole("button", { name: "Ver top 5 de Pontos", exact: true })
      .click();
    const rows = table.locator('[data-metric="points"] [data-game]');
    await expect(rows).toHaveCount(5);
    const meta = rows.first().locator(".profile-match-metadata");
    const rank = (await meta.locator(".player-record-position").boundingBox())!,
      value = (await meta.locator(".player-record-value").boundingBox())!,
      date = (await meta.locator(".player-record-date").boundingBox())!;
    expect(value.x - rank.x - rank.width).toBeGreaterThanOrEqual(0);
    expect(value.x - rank.x - rank.width).toBeLessThanOrEqual(12);
    expect(
      Math.abs(
        date.x +
          date.width -
          (await meta.boundingBox())!.x -
          (await meta.boundingBox())!.width,
      ),
    ).toBeLessThan(2);
    await expect(meta.locator(".player-record-value")).toHaveText(/^\d+$/);
    await expect(meta.locator(".player-record-value")).toHaveCSS(
      "color",
      "rgb(7, 95, 202)",
    );
    expect(
      Number(
        await meta
          .locator(".player-record-value")
          .evaluate((e) => getComputedStyle(e).fontWeight),
      ),
    ).toBeGreaterThanOrEqual(700);
    const sizes = await rows.evaluateAll((es) =>
      es.map((e) =>
        parseFloat(
          getComputedStyle(e.querySelector(".player-record-value")!).fontSize,
        ),
      ),
    );
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    expect(sizes[1]).toBeGreaterThan(
      await meta
        .locator(".player-record-position")
        .evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
    );
    const backgrounds = await rows.evaluateAll((es) =>
      es.map((e) => getComputedStyle(e).backgroundColor),
    );
    expect(backgrounds[1]).not.toBe(backgrounds[2]);
    expect(backgrounds[1]).toBe(backgrounds[3]);
    if ([320, 390, 1366].includes(width))
      await page.screenshot({
        path: info.outputPath(`recordes-expandidos-${width}.png`),
        fullPage: true,
      });
    await table
      .getByRole("button", { name: "Recolher top 5 de Pontos", exact: true })
      .click();
    await expect(rows).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath(`recordes-${width}.png`),
      fullPage: true,
    });
  });
}

// Equipe e Fase ficam no painel "Filtrar" desde 21/12/2026; Modo segue como
// select nativo no celular.
test("refinamento público: Filtrar e Modo no celular conservam todas, nenhuma, subconjunto e URL", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const f = await teamPublicFixture(page);
  await page.goto(f.listUrl);
  const controls = page.locator(".team-list-mobile-controls");
  const toggle = page.getByRole("button", { name: /^Filtros/ });
  const mode = controls.getByRole("combobox", { name: "Modo", exact: true });
  await expect(controls.locator("select")).toHaveCount(1);
  for (const width of [320, 375, 390, 430, 639]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = [(await toggle.boundingBox())!, (await mode.boundingBox())!];
    for (const box of boxes) {
      expect(
        Math.abs(box.y + box.height - boxes[0].y - boxes[0].height),
      ).toBeLessThan(1);
      // 36px on phones, 32px above 600px (requested on 22/12/2026).
      expect(box.height).toBeGreaterThanOrEqual(width <= 600 ? 36 : 32);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath(`seletores-${width}.png`),
      fullPage: true,
    });
  }
  const panel = await openTeams(page);
  await panel
    .getByRole("button", { name: "Não selecionar nenhuma equipe", exact: true })
    .click();
  await expect(page).toHaveURL(/selection=none/);
  await panel
    .getByRole("button", { name: "Selecionar todas as equipes", exact: true })
    .click();
  await expect(page).toHaveURL(/selection=all/);
  const first = panel.locator("input[data-team]").first();
  const id = await first.getAttribute("data-team");
  await panel
    .getByRole("button", { name: "Não selecionar nenhuma equipe", exact: true })
    .click();
  await first.check();
  await panel
    .getByRole("combobox", { name: "Fase" })
    .selectOption({ label: "Eliminatórias" });
  await closeFilters(page);
  await mode.selectOption("total");
  await expect(page).toHaveURL(/scope=playoffs/);
  await expect(page).toHaveURL(/mode=total/);
  await page.reload();
  const again = await openTeams(page);
  await expect(again.getByRole("combobox", { name: "Fase" })).toHaveValue(
    "playoffs",
  );
  await expect(again.locator("input[data-team]:checked")).toHaveCount(1);
  await expect(again.locator("input[data-team]:checked")).toHaveAttribute(
    "data-team",
    id!,
  );
  await closeFilters(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);

  for (const width of [640, 768, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(controls).toHaveCount(0);
    await expect(toggle).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
});

test("refinamento público: carregamento sem texto redundante preserva aria-busy e retorno à equipe", async ({
  page,
}) => {
  const f = await teamProfileBrowserFixture(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/public/statistics/**", async (route) => {
    await pending;
    await route.fallback();
  });
  await page.goto(f.url + "&secao=jogadores");
  const results = page.getByRole("region", {
    name: "Resultado da consulta",
    exact: true,
  });
  await expect(results).toHaveAttribute("aria-busy", "true");
  await expect(
    page.getByText("Consultando estatísticas", { exact: false }),
  ).toHaveCount(0);
  release();
  await expect(results).toHaveAttribute("aria-busy", "false");
  await expect(results.getByRole("table")).toBeVisible();
  await results.locator('a[href^="/atleta.html"]').first().click();
  const back = page.getByRole("link", {
    name: "← Voltar à equipe",
    exact: true,
  });
  await expect(back).toBeVisible();
  await expect(back).toHaveCSS("text-decoration-line", "none");
  await back.hover();
  await expect(back).toHaveCSS("text-decoration-line", "none");
  await back.focus();
  await expect(back).toHaveCSS("outline-style", "solid");
  await back.click();
  await expect(results.getByRole("table")).toBeVisible();
});

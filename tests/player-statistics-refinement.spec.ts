import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  addFilterCondition,
  closeFilters,
  openTeams,
} from "./fixtures/filter-panel";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";

const scoresheetColumnOrder = [
  "games",
  "points",
  "pointsPerGame",
  "pointsShare",
  "twoMade",
  "threeMade",
  "freeMade",
  "foulsCommitted",
  "technicalFouls",
  "unsportsmanlikeFouls",
  "fiveFouls",
  "disqualifications",
];

for (const width of [390, 1366]) {
  for (const preference of ["default", "session", "url"] as const) {
    test(`súmula oferece somente 13 colunas em ${width}px com preferência ${preference}`, async ({
      page,
    }) => {
      const f = await statisticsBrowserFixture(page);
      await page.setViewportSize({ width, height: 844 });
      if (preference === "session") {
        await page.addInitScript(() =>
          sessionStorage.setItem(
            "statistics-selected-columns",
            "games,minutes,points,assists",
          ),
        );
      }
      await page.goto(f.url + (preference === "url" ? "&preset=all" : ""));
      await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
        f.pageRowCount,
      );
      await expect(
        page.getByRole("button", { name: /^Colunas · .* de 13/ }),
      ).toBeVisible();
      await expect(
        page.locator(
          'thead th[data-public-metric="minutes"], thead th[data-public-metric="assists"]',
        ),
      ).toHaveCount(0);
      await page.getByRole("button", { name: /^Colunas ·/ }).click();
      await expect(page.locator("input[data-column-choice]")).toHaveCount(13);
      await page.getByRole("button", { name: "Todas", exact: true }).click();
      await expect(
        page.locator("input[data-column-choice]:checked"),
      ).toHaveCount(13);
      await page.keyboard.press("Escape");
      await expect(page.locator("thead th[data-public-metric]")).toHaveCount(
        12,
      );
      const displayedColumns = await page
        .locator("thead th[data-public-metric]")
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getAttribute("data-public-metric")),
        );
      expect(displayedColumns).toEqual(scoresheetColumnOrder);
      const bodyColumns = await page
        .locator("tbody tr:first-child td[data-public-metric]")
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getAttribute("data-public-metric")),
        );
      expect(bodyColumns).toEqual(scoresheetColumnOrder);
    });
  }
}

test("boxscore mantém opções completas no mobile", async ({ page }) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(f.url);
  await expect(
    page.getByRole("button", { name: /^Colunas · 32 de 33/ }),
  ).toBeVisible();
  await expect(
    page.locator('thead th[data-public-metric="minutes"]'),
  ).toHaveCount(1);
});

test("súmula preserva seleção explícita válida, inclusive nenhuma coluna", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(f.url + "&preset=custom&columns=points,minutes,games");
  await expect(
    page.getByRole("button", { name: /^Colunas · 2 de 13/ }),
  ).toBeVisible();
  await expect(page.locator("thead th[data-public-metric]")).toHaveCount(2);
  expect(
    await page
      .locator("thead th[data-public-metric]")
      .evaluateAll((cells) =>
        cells.map((cell) => cell.getAttribute("data-public-metric")),
      ),
  ).toEqual(["games", "points"]);
  await page.goto(f.url + "&preset=custom&columns=");
  await expect(
    page.getByRole("button", { name: /^Colunas · 0 de 13/ }),
  ).toBeVisible();
  await expect(page.locator("thead th[data-public-metric]")).toHaveCount(0);
});

test("bordas: tabela e barra superior contêm o elástico só na horizontal", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
    f.pageRowCount,
  );
  const behavior = await page
    .locator(".scrollable-table-top, .statistics-table-wrap")
    .evaluateAll((elements) =>
      elements.map((el) => ({
        x: getComputedStyle(el).getPropertyValue("overscroll-behavior-x"),
        y: getComputedStyle(el).getPropertyValue("overscroll-behavior-y"),
        touch: getComputedStyle(el).touchAction,
      })),
    );
  expect(behavior).toEqual([
    { x: "none", y: "auto", touch: "auto" },
    { x: "none", y: "auto", touch: "auto" },
  ]);
});

test("bordas: arrastar a tabela rola a página, com o cabeçalho preso no topo", async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== "chromium" || !isMobile, "Gesto via CDP");
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
    f.pageRowCount,
  );
  const region = page.locator(".statistics-table-wrap");
  await region.evaluate((el) => {
    el.scrollIntoView({ block: "start" });
  });
  const before = await page.evaluate(() => scrollY);
  const cdp = await page.context().newCDPSession(page);
  const x = 200;
  const y = 500;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let step = 1; step <= 10; step++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - step * 20 }],
    });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeGreaterThan(before + 50);
  expect(await region.evaluate((el) => el.scrollTop)).toBe(0);
  // O cabeçalho preso ordena como o da tabela.
  const pinned = page.locator(".pinned-table-head-box");
  await expect(pinned).toHaveCount(1);
  await pinned.locator('[data-public-metric="games"] button').click();
  await expect(page).toHaveURL(/sort=games/);
});

test("bordas: sincronização não propaga offsets elásticos nem reescreve o mesmo valor", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(f.url);
  await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
    f.pageRowCount,
  );
  const result = await page
    .locator(".scrollable-table")
    .evaluate(async (el) => {
      const top = el.querySelector<HTMLElement>(".scrollable-table-top")!;
      const viewport = el.querySelector<HTMLElement>(".statistics-table-wrap")!;
      const descriptor = Object.getOwnPropertyDescriptor(
        Element.prototype,
        "scrollLeft",
      )!;
      const writes: number[] = [];
      Object.defineProperty(top, "scrollLeft", {
        configurable: true,
        get() {
          return descriptor.get!.call(top);
        },
        set(value: number) {
          writes.push(value);
          descriptor.set!.call(top, value);
        },
      });
      const maximum = viewport.scrollWidth - viewport.clientWidth;
      const targetMaximum = top.scrollWidth - top.clientWidth;
      for (const value of [-80, 0, 60.25, 60.25, maximum + 80]) {
        Object.defineProperty(viewport, "scrollLeft", {
          configurable: true,
          get: () => value,
        });
        viewport.dispatchEvent(new Event("scroll"));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }
      delete (viewport as Partial<HTMLElement>).scrollLeft;
      delete (top as Partial<HTMLElement>).scrollLeft;
      return {
        writes,
        maximum: Math.min(maximum, targetMaximum),
        final: top.scrollLeft,
      };
    });
  expect(result.writes).toEqual([60.25, result.maximum]);
  expect(result.final).toBe(result.maximum);
});

test("súmula: 50 linhas, paginação antes da legenda e controles sem formulário avançado", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { largeList: true });
  await page.goto(f.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table.locator("tbody tr")).toHaveCount(f.pageRowCount);
  await expect(page.getByText("Mais opções", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("Cobertura dos dados", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".legend-notes")).toHaveCount(0);
  const legend = page.getByRole("region", { name: "Legenda", exact: true });
  await expect(legend.locator("dt").filter({ hasText: /^PP%$/ })).toBeVisible();
  await expect(legend).toContainText("Participação nos Pontos");
  await expect(legend).not.toContainText("percentual dos pontos da equipe");
  const pager = page.getByRole("navigation", { name: "Paginação estatística" });
  expect(
    await pager.evaluate(
      (el) =>
        el.previousElementSibling?.classList.contains("statistics-explorer") &&
        el.nextElementSibling?.classList.contains("table-legend"),
    ),
  ).toBe(true);
  await pager.getByRole("button", { name: "Próxima página" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Página 2 de 3$/)).toBeVisible();
  await expect(page).toHaveURL(/page=2/);
  await expect(
    page
      .getByRole("heading", { name: "Participações no contexto", exact: true })
      .last(),
  ).toBeFocused();
  await page.reload();
  await expect(page.getByText(/Página 2 de 3$/)).toBeVisible();
  await pager.getByRole("button", { name: "Página anterior" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(f.pageRowCount);
  await table
    .getByRole("button", {
      name: "Ordenar por F (Faltas cometidas)",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/sort=foulsCommitted/);
  await expect(
    table.locator('[data-public-metric="foulsCommitted"][data-leader]'),
  ).toHaveCount(0);
  const search = page.getByRole("searchbox", {
    name: "Buscar atleta ou equipe",
  });
  await search.fill("joao");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  // Games played is one of the panel conditions (requested on 22/12/2026).
  await addFilterCondition(page, "J · Jogos", ">=", "2");
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
  await closeFilters(page);
  await page.getByRole("button", { name: "Remover filtro J ≥ 2" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Limpar filtros", exact: true })
    .first()
    .click();
  await expect(table.locator("tbody tr")).toHaveCount(f.pageRowCount);
  await openTeams(page);
  await page
    .getByRole("button", { name: "Não selecionar nenhuma equipe" })
    .click();
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Selecionar todas as equipes" })
    .click();
  await expect(table.locator("tbody tr")).toHaveCount(f.pageRowCount);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeFocused();
  await page.getByRole("button", { name: "Por jogo", exact: true }).click();
  await expect(page).toHaveURL(/mode=per-game/);
  await page.getByRole("button", { name: /^Colunas ·/ }).click();
  await page.locator('input[data-column-choice="pointsShare"]').uncheck();
  await expect(
    table.locator('thead th[data-public-metric="pointsShare"]'),
  ).toHaveCount(0);
  await expect(legend.locator("dt").filter({ hasText: /^PP%$/ })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Colunas ·/ })).toBeFocused();
  expect(f.state.queries.every((q) => q.get("pageSize") === "50")).toBe(true);
});

test("rótulos PP% e5F coincidem no cabeçalho, tooltip e legenda", async ({
  page,
}, info) => {
  // Native Safari traversal on macOS: microsoft/playwright#5609.
  const tab =
    info.project.use.browserName === "webkit" && process.platform === "darwin"
      ? "Alt+Tab"
      : "Tab";
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url + "&preset=custom&columns=pointsShare,fiveFouls");
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  const legend = page.getByRole("region", { name: "Legenda", exact: true });
  for (const [key, label, name] of [
    ["pointsShare", "PP%", "Participação nos Pontos"],
    ["fiveFouls", "5F", "Exclusões por cinco faltas"],
  ]) {
    const header = table.locator(`thead th[data-public-metric="${key}"]`);
    await expect(header).toHaveAccessibleName(name);
    const button = header.getByRole("button");
    await expect(button).toHaveAccessibleName(`Ordenar por ${label} (${name})`);
    await button.focus();
    await expect(button).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText(name);
    await page.keyboard.press("Escape");
    // Query completion may restore focus after dismissal; it is not a new intent.
    await button.evaluate((el) => {
      el.blur();
      el.focus({ preventScroll: true });
    });
    await expect(page.getByRole("tooltip")).toBeHidden();
    await page.keyboard.press(tab);
    await page.keyboard.press(`Shift+${tab}`);
    await expect(button).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText(name);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toBeHidden();
    // Safari may activate a button without assigning focus to it.
    f.state.delayNext = 100;
    const sortedResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/public/statistics/") &&
        new URL(response.url()).searchParams.get("sort") === key,
    );
    await button.evaluate((el) => {
      el.blur();
      (el as HTMLButtonElement).click();
      el.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await expect(button).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText(name);
    await page.keyboard.press("Escape");
    await sortedResponse;
    await expect(
      page.locator('[aria-label="Resultado da consulta"]'),
    ).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("tooltip")).toBeHidden();
    if (info.project.use.hasTouch) await button.tap();
    else await button.hover();
    await expect(page.getByRole("tooltip")).toHaveText(name);
    // A delayed scroll event must not revive the tip dismissed by Escape.
    await button.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      el.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await expect(page.getByRole("tooltip")).toBeHidden();
    if (info.project.use.hasTouch) await button.tap();
    else {
      await page.mouse.move(0, 0);
      await button.hover();
    }
    await expect(page.getByRole("tooltip")).toHaveText(name);
    const entry = legend.locator("dl > div").filter({
      has: page.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }),
    });
    await expect(entry.locator("dd")).toHaveText(name);
    const readable = await entry.locator("dd").evaluate((element) => {
      const style = getComputedStyle(element);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      context.font = style.font;
      return (
        Math.max(
          ...element
            .textContent!.split(" ")
            .map((word) => context.measureText(word).width),
        ) <=
        element.clientWidth + 1
      );
    });
    expect(readable).toBe(true);
    if (key === "fiveFouls")
      await page.screenshot({
        path: info.outputPath("rotulos.png"),
        fullPage: true,
      });
    await page.keyboard.press("Escape");
  }
  const scan = await new AxeBuilder({ page }).analyze();
  expect(scan.violations).toEqual([]);
});

for (const width of [1366, 1920, 390, 320])
  test(`espaçamento, nomes longos, foco, contenção e axe em${width}px`, async ({
    page,
  }, info) => {
    const f = await statisticsBrowserFixture(page, { largeList: true });
    f.source.games[0].snapshot.facts.players[0].person.name =
      "José Antônio de Albuquerque e Vasconcelos Filho";
    await page.setViewportSize({
      width,
      height: width === 1366 ? 768 : width === 1920 ? 1080 : 844,
    });
    await page.goto(
      f.url +
        "&preset=custom&columns=games,points,pointsPerGame,pointsShare,foulsCommitted",
    );
    const table = page.getByRole("table", {
      name: "Estatísticas dos atletas",
      exact: true,
    });
    await expect(table.locator("tbody tr")).toHaveCount(f.pageRowCount);
    const geometry = await table.evaluate((el) => ({
      padding: [...el.querySelectorAll("tbody tr:first-child :is(th,td)")].map(
        (c) => ({
          value: getComputedStyle(c).paddingLeft,
          metric: c.matches("td[data-public-metric]"),
          position: c.matches(".statistics-position"),
        }),
      ),
      spare:
        el.closest(".statistics-table-wrap")!.getBoundingClientRect().right -
        el.getBoundingClientRect().right,
      documentOverflow: document.documentElement.scrollWidth > innerWidth,
      widths: {
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
        inner: innerWidth,
        body: document.body.getBoundingClientRect().width,
      },
      overflow: [...document.querySelectorAll("body *")]
        .filter(
          (el) =>
            el.getBoundingClientRect().right > innerWidth &&
            !el.closest(".statistics-table-wrap"),
        )
        .map((el) => ({
          tag: el.tagName,
          css: el.className,
          width: el.getBoundingClientRect().width,
          right: el.getBoundingClientRect().right,
        }))
        .slice(0, 15),
    }));
    // Metric and position gutters shrink with the smaller table type
    // (requested on 21/12/2026): 7.5px, and 6px/4px on phones.
    const phone = width <= 600;
    expect(
      geometry.padding.map((p) => p.value),
      JSON.stringify(geometry.padding),
    ).toEqual(
      geometry.padding.map((p) =>
        p.metric
          ? phone
            ? "6px"
            : "7.5px"
          : p.position
            ? phone
              ? "4px"
              : "7.5px"
            : phone
              ? "10px"
              : "14px",
      ),
    );
    expect(
      geometry.documentOverflow,
      JSON.stringify([geometry.widths, geometry.overflow]),
    ).toBe(false);
    if (width >= 1366) {
      const gutter = await table.evaluate((el) => {
        const viewport = el.closest<HTMLElement>(".statistics-table-wrap")!;
        return viewport.offsetWidth - viewport.clientWidth;
      });
      expect(geometry.spare).toBeLessThanOrEqual(gutter + 1);
    }
    const region = page.getByRole("region", {
      name: "Tabela estatística rolável",
    });
    await region.focus();
    await expect(region).toBeFocused();
    await page.keyboard.press("ArrowRight");
    // O foco na tabela rola a página; no topo, nenhum alvo fica parcialmente
    // sob a barra fixa no momento da medição.
    await page.evaluate(() => scrollTo(0, 0));
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(scan.violations).toEqual([]);
    await page.screenshot({
      path: `.preview-artifacts/players-refinement-${width}-${info.project.name}.png`,
      fullPage: true,
    });
    if (width === 1366) {
      // 200% browser zoom yields half the CSS viewport; text-only expansion is checked as well.
      await page.addStyleTag({ content: "html {font-size:200%}" });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `.preview-artifacts/players-refinement-text200-${info.project.name}.png`,
        fullPage: true,
      });
      await page.addStyleTag({ content: "html {font-size:100%}" });
      await page.setViewportSize({ width: 683, height: 450 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(
        page.getByRole("button", { name: "Próxima página", exact: true }),
      ).toBeEnabled();
      await page.screenshot({
        path: `.preview-artifacts/players-refinement-zoom200-${info.project.name}.png`,
        fullPage: true,
      });
    }
  });

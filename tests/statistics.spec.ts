import { test, expect } from "@playwright/test";
import {
  addFilterCondition,
  chooseScope,
  closeFilters,
  openFilters,
  openTeams,
  showTeamColumn,
} from "./fixtures/filter-panel";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";
import { regulationBrowserFixture } from "./fixtures/regulation-browser";
import { tid } from "./fixtures/text-import";
import {
  buildStatisticsPage,
  parseStatisticsQuery,
} from "../src/statistics/query";

for (const withBoxscore of [false, true]) {
  test(`colunas estáveis, siglas centrais e filtros acessíveis: boxscore=${withBoxscore}`, async ({
    page,
  }, info) => {
    const f = await statisticsBrowserFixture(page, { withBoxscore });
    await page.route("**/api/public/statistics/**", async (route) => {
      const query = parseStatisticsQuery(
        new URL(route.request().url()).searchParams,
      );
      const data = buildStatisticsPage(f.source, query);
      for (const row of data.rows) {
        if (withBoxscore)
          row.metrics.plusMinus = {
            status: "available",
            value:
              query.mode === "per-game"
                ? -12345678 / Math.max(row.coverage.plusMinusGames, 1)
                : -12345678,
          };
        row.metrics.points = { status: "available", value: 12345678 };
        row.metrics.twoMade = {
          status: "available",
          value:
            query.mode === "per-game"
              ? 12345678 / Math.max(row.gamesPlayed, 1)
              : 12345678,
        };
      }
      await route.fulfill({ json: data });
    });
    await page.goto(
      f.url + "&mode=total" + (withBoxscore ? "&preset=all" : ""),
    );
    const table = page.getByRole("table", {
      name: "Estatísticas dos atletas",
      exact: true,
    });
    await expect(table).toBeVisible();
    const clear = page.getByRole("button", {
      name: "Limpar filtros",
      exact: true,
    });
    await expect(clear).toHaveCount(0);
    const measure = () =>
      table.locator("thead th").evaluateAll((items) =>
        items.map((el) => ({
          x: el.getBoundingClientRect().x,
          width: el.getBoundingClientRect().width,
        })),
      );
    const before = await measure();
    const modeResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/public/statistics/") &&
        new URL(response.url()).searchParams.get("mode") === "per-game",
    );
    await page.getByRole("button", { name: "Por jogo", exact: true }).click();
    await modeResponse;
    await expect(
      page.locator('[aria-label="Resultado da consulta"]'),
    ).toHaveAttribute("aria-busy", "false");
    await expect(table.locator("tbody")).toContainText("12.345.678");
    const after = await measure();
    expect(after.length).toBe(before.length);
    after.forEach((value, index) => {
      expect(
        Math.abs(value.width - before[index].width),
        `mode width column ${index}`,
      ).toBeLessThan(1);
      expect(
        Math.abs(value.x - before[index].x),
        `mode x column ${index}`,
      ).toBeLessThan(1);
    });
    for (const th of await table.locator("th.bb-metric-column").all()) {
      await expect(th).toHaveCSS("text-align", "center");
      const delta = await th.evaluate((el) => {
        const label = el
            .querySelector("button > span")!
            .getBoundingClientRect(),
          cell = el.getBoundingClientRect();
        return Math.abs(label.x + label.width / 2 - cell.x - cell.width / 2);
      });
      expect(delta).toBeLessThan(2);
    }
    await expect(clear).toHaveCount(0);
    // Games and starts share one J/T column (Jogos/Titular), as requested on 21/12/2026.
    await table
      .getByRole("button", {
        name: "Ordenar por J/T (Jogos/Titular)",
        exact: true,
      })
      .click();
    await expect(
      table.getByRole("columnheader", { name: "Jogos/Titular", exact: true }),
    ).toHaveAttribute("aria-sort", "descending");
    const sorted = await measure();
    sorted.forEach((value, index) => {
      expect(Math.abs(value.width - after[index].width)).toBeLessThan(1);
      expect(Math.abs(value.x - after[index].x)).toBeLessThan(1);
    });
    await expect(clear).toHaveCount(0);
    expect(
      await table
        .locator("tbody td[data-public-metric]")
        .evaluateAll((cells) => [
          ...new Set(cells.map((cell) => getComputedStyle(cell).textAlign)),
        ]),
    ).toEqual(["right"]);
    const columnPicker = page.locator(".column-picker");
    await columnPicker.getByRole("button", { name: /Colunas/ }).click();
    await columnPicker
      .getByRole("checkbox", { name: "GD · Desqualificações", exact: true })
      .uncheck();
    await page.keyboard.press("Escape");
    await expect(
      table.locator('th[data-public-metric="disqualifications"]'),
    ).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    const search = page.getByRole("searchbox", {
      name: "Buscar atleta ou equipe",
    });
    await expect(search).toHaveAttribute("placeholder", "Nome do atleta");
    await expect(page.locator(".bb-query-search svg").first()).toBeVisible();
    await expect(page.locator(".local-search-label").locator("..")).toHaveCSS(
      "position",
      "absolute",
    );
    await search.fill("inexistente");
    await search.press("Enter");
    await expect(clear.first()).toBeVisible();
    await clear.first().click();
    await expect(search).toHaveValue("");
    await expect(clear).toHaveCount(0);
    await expect(
      table.locator('th[data-public-metric="disqualifications"]'),
    ).toHaveCount(0);
    await expect(
      table.getByRole("columnheader", { name: "Jogos/Titular", exact: true }),
    ).toHaveAttribute("aria-sort", "descending");
    await expect(
      page.getByRole("button", { name: "Por jogo", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const screenshot = info.outputPath("consulta.png");
    await page.screenshot({ path: screenshot, fullPage: true });
    await info.attach("consulta-estatisticas", {
      path: screenshot,
      contentType: "image/png",
    });
  });
}

test("nome corrigido é único na tabela e tooltip; células e equipes não têm tooltip", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  const personId = f.source.games[0].snapshot.facts.players[0].person.id;
  for (const game of f.source.games)
    for (const player of game.snapshot.facts.players)
      if (player.person.id === personId) player.person.name = "Nome anterior";
  const latest = f.source.games[0].snapshot;
  latest.publishedAt = "2026-11-03T14:00:00Z";
  latest.facts.players[0].person.name = "Nome corrigido";
  await page.goto(f.url + "&q=Nome%20corrigido");
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table.locator("tbody tr")).toHaveCount(1);
  const name = table.locator("tbody th[scope=row]");
  await expect(name).toHaveAttribute("title", "Nome corrigido");
  await expect(name.locator(".player-name")).toHaveText("MJ");
  await expect(name.locator(".player-name")).toHaveAttribute(
    "aria-label",
    "MJ — nome completo: Nome corrigido",
  );
  await expect(
    table.locator(
      "tbody td[title], tbody .player-jersey[title], tbody .missing[title]",
    ),
  ).toHaveCount(0);
  await expect(table).not.toContainText("Nome anterior");
  await expect(table).not.toContainText("var.");
});

test("nome estatístico liga à identidade estável no perfil público", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  const person = f.source.games[0].snapshot.facts.players[0].person;
  await expect(
    table.locator(`a[href^="/atleta.html"][href*="#${person.id}?"]`).first(),
  ).toBeVisible();
  // On phones the team under the athlete is plain text (rows follow the type
  // since 22/12/2026); the Equipe column still links to the team.
  if (page.viewportSize()!.width <= 600) {
    await expect(table.locator(".player-team-mobile").first()).toBeVisible();
    await showTeamColumn(page);
  }
  const team = f.source.games[0].snapshot.game.home;
  await expect(
    table
      .locator(
        `a[href^="/equipe.html"][href*="#${team.team.id}?disputeId=${f.source.disputeId}&registrationId=${team.registrationId}"]`,
      )
      .first(),
  ).toBeVisible();
});

test("comparação resume todas inscrições e destaca melhor/pior sem transformar ausência em empate", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, {
      multipleRegistrations: true,
    }),
    first = f.source.games[0].snapshot.facts.players[0].person.id,
    second = f.source.games[1].snapshot.facts.players[0].person.id;
  await page.goto(
    f.url + `&mode=total&preset=simple&compare=${first},${second}`,
  );
  const table = page.getByRole("table", {
    name: "Resumo comparativo dos atletas",
    exact: true,
  });
  await expect(table).toBeVisible();
  const points = table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Pontos", exact: true }),
  });
  await expect(
    points.getByLabel("Melhor valor: 4", { exact: true }),
  ).toBeVisible();
  await expect(
    points.getByLabel("Pior valor: 2", { exact: true }),
  ).toBeVisible();
});

test("disputa salva oferece estatísticas em outra aba sem substituir edição administrativa", async ({
  page,
}) => {
  await regulationBrowserFixture(page);
  await page.goto(
    `http://127.0.0.1:5174/foundation.html#campeonato/${tid(1)}/${tid(3)}/regulamento`,
  );
  await page.getByRole("button", { name: "Ver no site", exact: true }).click();
  const link = page.getByRole("menuitem", {
    name: "Estatísticas publicadas",
    exact: true,
  });
  await expect(link).toHaveAttribute(
    "href",
    `/estatisticas.html#${tid(3)}?scope=all`,
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/u);
  await expect(
    page.getByRole("menuitem", { name: "Equipes publicadas", exact: true }),
  ).toHaveAttribute("href", `/equipes.html#${tid(3)}?scope=all`);
});

test("seleção por teclado mantém foco após consulta e limita comparação a dois atletas", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.goto(f.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await page.getByText("Mais opções", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Comparar atletas na tabela", exact: true })
    .check();
  const boxes = table.getByRole("checkbox"),
    label = await boxes.first().getAttribute("aria-label");
  await boxes.first().focus();
  await page.keyboard.press("Space");
  const first = table.getByRole("checkbox", { name: label!, exact: true });
  await expect(first).toBeChecked();
  await expect(
    page
      .getByRole("table", {
        name: "Resumo comparativo dos atletas",
        exact: true,
      })
      .getByRole("columnheader", { name: /Resumo:/u }),
  ).toBeVisible();
  await expect(first).toBeFocused();
  await boxes.nth(1).check();
  await expect(boxes.nth(2)).toBeDisabled();
});
test("condição incompleta não é adicionada e o foco segue no editor", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.goto(f.url);
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  const panel = await openFilters(page);
  const add = panel.getByRole("button", {
    name: "Adicionar condição",
    exact: true,
  });
  await expect(add).toBeDisabled();
  await panel.getByRole("textbox", { name: "Valor" }).fill("3");
  await add.click();
  await expect(panel.getByRole("textbox", { name: "Valor" })).toBeFocused();
  await expect(panel.getByRole("textbox", { name: "Valor" })).toHaveValue("");
  const chip = page.getByRole("button", { name: /^Remover filtro / });
  await expect(chip).toHaveCount(1);
  await page.keyboard.press("Escape");
  await chip.click();
  await expect(chip).toHaveCount(0);
});

test("atalho para conteúdo preserva URL da consulta e permite foco por teclado", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.goto(f.url);
  await expect(page.getByRole("table")).toBeVisible();
  const url = page.url();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Ir para estatísticas" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  expect(page.url()).toBe(url);
  await expect(page.getByRole("main")).toBeFocused();
});

test("consulta estatística pagina, compartilha URL e restaura recorte ao recarregar", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, {
    withBoxscore: true,
    largeList: true,
  });
  await page.goto(f.url + "&preset=simple&mode=total");
  await expect(
    page.getByRole("heading", {
      name: "Estatísticas dos atletas",
      exact: true,
    }),
  ).toBeVisible();
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table.getByRole("row")).toHaveCount(51);
  await expect(
    page.getByRole("status").filter({
      hasText: `${f.source.games.reduce((n, g) => n + g.snapshot.facts.players.length, 0)} registros por equipe`,
    }),
  ).toBeVisible();
  const next = page.getByRole("button", {
    name: "Próxima página",
    exact: true,
  });
  await next.click();
  await expect(page).toHaveURL(/page=2/u);
  await next.click();
  const rest =
    f.source.games.reduce((n, g) => n + g.snapshot.facts.players.length, 0) -
    100;
  await expect(table.getByRole("row")).toHaveCount(rest + 1);
  await expect(page).toHaveURL(/page=3/u);
  await page.reload();
  await expect(table.getByRole("row")).toHaveCount(rest + 1);
  // Reload can leave headless Chromium without compositor frames for click's
  // stability check. Exercise the native keyboard path after restoration;
  // mouse activation remains covered by the comparison/filter tests above.
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  const toggle = page.getByRole("button", { name: /^Filtros/ });
  await expect(toggle).toBeVisible();
  await toggle.press("Enter");
  await page
    .getByRole("combobox", { name: "Fase" })
    .selectOption({ label: "Fase regular" });
  await expect(page).toHaveURL(/page=1/u);
  await expect(
    page.getByRole("status").filter({ hasText: "88 registros por equipe" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Fase" })).toHaveValue(
    "regular",
  );
});
test("MIN oculta por30 preserva coluna e remove filtro/ordem incompatíveis", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.goto(f.url + "&preset=all&sort=minutes&filters=minutes:%3E:0");
  await page.getByText("Mais opções", { exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Ordenar por", exact: true }),
  ).toHaveValue("minutes");
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("per-30");
  await expect(
    page.getByRole("columnheader", { name: "Minutos", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Ordenar por", exact: true }),
  ).toHaveValue("points");
  const columns = page.getByRole("group", { name: "Colunas visíveis" });
  await page.getByText("Personalizar colunas", { exact: true }).click();
  await expect(
    columns.getByLabel("Minutos (MIN)", { exact: true }),
  ).toBeChecked();
  await expect(
    columns.getByLabel("Minutos (MIN)", { exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("total");
  await expect(
    page.getByRole("columnheader", { name: "Minutos", exact: true }),
  ).toBeVisible();
});
test("comparação fora da página mantém todas inscrições do atleta e permite remover seleção", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, {
      multipleRegistrations: true,
    }),
    first = f.source.games[0].snapshot.facts.players[0].person.id,
    second = f.source.games[1].snapshot.facts.players[0].person.id;
  await page.goto(f.url + `&page=2&compare=${first},${second}`);
  const comparison = page.getByRole("region", {
    name: "Comparação de atletas",
    exact: true,
  });
  await expect(
    comparison.getByText("Outra inscrição", { exact: true }),
  ).toBeVisible();
  await expect(
    comparison.getByRole("link", {
      name: "MJ — nome completo: João 3-0",
      exact: true,
    }),
  ).toHaveCount(2);
  await expect(
    comparison.getByRole("link", {
      name: "MJ — nome completo: João 2-0",
      exact: true,
    }),
  ).toHaveCount(1);
  await comparison
    .getByRole("button", { name: /Remover MJ — nome completo: João 3-0/u })
    .click();
  await expect(
    comparison.getByText("Outra inscrição", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    comparison.getByRole("link", {
      name: "MJ — nome completo: João 2-0",
      exact: true,
    }),
  ).toHaveCount(1);
});
test("busca/filtros por teclado, equipes vazias e líderes antes da página têm estados claros", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.goto(f.url);
  const search = page.getByLabel("Buscar atleta ou equipe", { exact: true });
  await search.fill("joao");
  await search.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: /^3 registros por equipe\b/u }),
  ).toBeVisible();
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  await addFilterCondition(page, /^PTS ·/, ">=", "3");
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
  await closeFilters(page);
  await page.getByRole("button", { name: "Remover filtro PTS ≥ 3" }).click();
  const panel = await openTeams(page);
  await panel
    .getByRole("button", { name: "Não selecionar nenhuma equipe" })
    .click();
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remover filtro Nenhuma equipe" }),
  ).toHaveCount(1);
  await panel
    .getByRole("button", { name: "Selecionar todas as equipes" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: /^3 registros por equipe\b/u }),
  ).toBeVisible();
});
test("amostra insuficiente difere de ausência sem esconder atleta e filtros não usam valor fictício", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { insufficient: true });
  await page.goto(f.url + "&mode=per-30");
  await expect(
    page.getByLabel("Amostra insuficiente", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("—", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByText("Cobertura dos dados", { exact: true }),
  ).toHaveCount(0);
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  await addFilterCondition(page, /^PTS ·/, ">=", "0");
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
});
test("falha de consulta permite retry e contexto sem publicação não finge tabela de zeros", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  f.state.failNext = true;
  await page.goto(f.url);
  await expect(page.getByRole("alert")).toContainText(
    "Não foi possível consultar",
  );
  await page
    .getByRole("button", { name: "Tentar novamente", exact: true })
    .click();
  await expect(
    page.getByRole("table", { name: "Estatísticas dos atletas", exact: true }),
  ).toBeVisible();
  f.state.empty = true;
  await page.reload();
  await expect(
    page.getByText("Ainda não há resultados confirmados nesta disputa.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});
test("resposta antiga não substitui recorte novo;320px conserva controles e tabela rolável", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(f.url);
  await expect(page.getByRole("table")).toBeVisible();
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  await openFilters(page);
  f.state.delayNext = 300;
  await chooseScope(page, "Fase regular");
  await chooseScope(page, "Todas as fases");
  await expect(
    page.getByRole("status").filter({
      hasText: `${f.source.games.reduce((n, g) => n + g.snapshot.facts.players.length, 0)} registros por equipe`,
    }),
  ).toBeVisible();
  await page.waitForTimeout(350);
  await expect(page.getByRole("combobox", { name: "Fase" })).toHaveValue("all");
  await closeFilters(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("region", {
      name: "Tabela estatística rolável",
      exact: true,
    }),
  ).toHaveAttribute("tabindex", "0");
  await page.screenshot({
    path: `.preview-artifacts/statistics-${test.info().project.name}-320.png`,
    fullPage: true,
  });
});

test("filtro em edição resiste à confirmação tardia da navegação de busca", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page, { withBoxscore: true });
  await page.goto(f.url);
  await page
    .getByRole("table", { name: "Estatísticas dos atletas", exact: true })
    .waitFor();
  const search = page.getByLabel("Buscar atleta ou equipe", { exact: true });
  await search.fill("joao");
  await search.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: /^3 registros por equipe\b/u }),
  ).toBeVisible();
  // Filters moved into the shared "Filtrar" panel (requested on 21/12/2026).
  const panel = await openFilters(page);
  await panel.getByRole("combobox", { name: "Métrica" }).selectOption("points");
  const value = panel.getByRole("textbox", { name: "Valor" });
  await value.fill("3");
  // Multiple queued fragment notifications can observe the same current URL.
  await page.evaluate(() =>
    window.dispatchEvent(new HashChangeEvent("hashchange")),
  );
  await expect(value).toHaveValue("3");
  await panel
    .getByRole("button", {
      name: "Adicionar condição",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Nenhuma participação atende à consulta.", { exact: true }),
  ).toBeVisible();
});

for (const width of [320, 390, 639, 640, 1366, 1920]) {
  test(`controles uniformes e 50 jogadores na rolagem da página em${width}px`, async ({
    page,
  }, info) => {
    const f = await statisticsBrowserFixture(page, { largeList: true });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(f.url);
    const table = page.getByRole("table", {
      name: "Estatísticas dos atletas",
      exact: true,
    });
    await expect(table.locator("tbody tr")).toHaveCount(50);
    await expect(
      page.locator('[aria-label="Resultado da consulta"]'),
    ).toHaveAttribute("aria-busy", "false");
    const controls = await page
      .locator(
        ".filters input,.table-toolbar .filter-panel > button,.table-toolbar .column-picker > button,.table-toolbar .segmented",
      )
      .evaluateAll((es) =>
        es.map((e) => ({
          search: e.matches("input"),
          height: e.getBoundingClientRect().height,
          font: getComputedStyle(e).fontSize,
        })),
      );
    // Teams and minimum games now live inside the "Filtrar" panel (21/12/2026).
    expect(controls.length).toBeGreaterThanOrEqual(4);
    for (const control of controls) {
      // Search keeps 44px; controls follow the table type (22/12/2026).
      const expected = control.search ? 44 : 36;
      expect(Math.abs(control.height - expected)).toBeLessThan(1);
    }
    for (const field of await page.locator(".filters input").all())
      await expect(field).toHaveCSS("font-size", "16px");
    const iconDelta = await page
      .locator(".filters .bb-query-search")
      .evaluate((e) => {
        const icon = e.querySelector("svg")!.getBoundingClientRect(),
          input = e.querySelector("input")!.getBoundingClientRect();
        return Math.abs(icon.y + icon.height / 2 - input.y - input.height / 2);
      });
    expect(iconDelta).toBeLessThan(1);
    const playerWidth = (await table
      .locator("thead th.statistics-player")
      .boundingBox())!.width;
    // Compact identity: names end in an ellipsis instead of widening the column.
    // Narrower since the smaller table type (requested on 21/12/2026).
    expect(playerWidth).toBeGreaterThanOrEqual(width <= 600 ? 112 : 176);
    // Metric gutters shrink with the type: 7.5px, 6px on phones (21/12/2026).
    for (const cell of await table
      .locator("tbody tr:first-child td.bb-metric-value")
      .all())
      await expect(cell).toHaveCSS(
        "padding-left",
        width <= 600 ? "6px" : "7.5px",
      );
    const region = page.getByRole("region", {
      name: "Tabela estatística rolável",
      exact: true,
    });
    // Na vertical a tabela segue a página; por dentro só rola para os lados.
    expect(await region.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(
      false,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 390 || width === 1366) {
      const screenshot = info.outputPath(`controles-${width}.png`);
      await page.screenshot({ path: screenshot, fullPage: true });
      await info.attach("controles", {
        path: screenshot,
        contentType: "image/png",
      });
    }
    const next = page.getByRole("button", {
      name: "Próxima página",
      exact: true,
    });
    await next.click();
    await expect(page.getByText(/Página 2 de 3$/)).toBeVisible();
    await next.click();
    await expect(table.locator("tbody tr")).toHaveCount(10);
    await expect(page.getByText(/Página 3 de 3$/)).toBeVisible();
    await page.reload();
    await expect(table.locator("tbody tr")).toHaveCount(10);
  });
}

test("coluna decimal mantém inteiros, zeros, percentuais e ausências coerentes", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.route("**/api/public/statistics/**", async (route) => {
    const data = buildStatisticsPage(
      f.source,
      parseStatisticsQuery(new URL(route.request().url()).searchParams),
    );
    for (const [index, value] of [1, 1.5, null, 0].entries())
      data.rows[index].metrics.twoMade =
        value === null
          ? { status: "unavailable", value: null }
          : { status: "available", value };
    data.rows[0].metrics.pointsShare = { status: "available", value: 100 };
    data.rows[1].metrics.pointsShare = { status: "available", value: 12.5 };
    await route.fulfill({ json: data });
  });
  await page.goto(f.url + "&mode=total");
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expect(table).toBeVisible();
  const values = table.locator('tbody td[data-public-metric="twoMade"]');
  await expect(values.nth(0)).toHaveText("1,0");
  await expect(values.nth(1)).toHaveText("1,5");
  await expect(values.nth(2)).toHaveText("—");
  await expect(values.nth(3)).toHaveText("0,0");
  await expect(
    table.locator('tbody td[data-public-metric="pointsShare"]').first(),
  ).toHaveText("100,0%");
});

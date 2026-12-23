import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";
import { teamPublicFixture } from "./fixtures/team-public-browser";
import { teamProfileBrowserFixture } from "./fixtures/team-profile";
import { playerPublicFixture } from "./fixtures/player-public-browser";

// Fonte menor nas tabelas públicas de estatística, para caber mais colunas
// (solicitado em 21/12/2026). Celular: 11px em células, cabeçalhos e segunda
// linha, como o Basketball Reference. Desktop: 16px (subiu de 12px, solicitado em
// 22/12/2026).
const sizes = (table: Locator) =>
  table.evaluate((t) => {
    const px = (e: Element | null) =>
      e ? parseFloat(getComputedStyle(e).fontSize) : null;
    return {
      td: px(t.querySelector("tbody td:last-child")),
      th: px(t.querySelector("thead th:last-child")),
      sub: px(t.querySelector(".player-team-mobile, .player-jersey")),
    };
  });
async function expectCompact(page: Page, table: Locator, twoLines = false) {
  await expect(table.locator("tbody tr").first()).toBeVisible();
  const mobile = page.viewportSize()!.width <= 600;
  const s = await sizes(table);
  const size = mobile ? 11 : 16;
  expect(s.td).toBe(size);
  expect(s.th).toBe(size);
  if (s.sub !== null) expect(s.sub).toBe(size);
  // Linhas acompanham a fonte (22/12/2026): uma linha de texto até 30px no
  // celular e 36px no desktop; duas (atleta e equipe, no celular) até 38px.
  const heights = await table.evaluate((t) => ({
    head: t.querySelector("thead")!.getBoundingClientRect().height,
    rows: [...t.querySelectorAll("tbody tr")].map(
      (r) => r.getBoundingClientRect().height,
    ),
  }));
  expect(heights.head).toBeLessThanOrEqual(mobile ? 31 : 37);
  expect(Math.max(...heights.rows)).toBeLessThanOrEqual(
    twoLines ? (mobile ? 38 : 53) : mobile ? 30 : 36,
  );
}

test("tabelas de atletas, equipes e jogadores da equipe usam a fonte compacta", async ({
  page,
}) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  const table = page.getByRole("table", {
    name: "Estatísticas dos atletas",
    exact: true,
  });
  await expectCompact(page, table, page.viewportSize()!.width <= 600);
  // Text outside the tables keeps its size.
  await expect(
    page.getByRole("searchbox", { name: "Buscar atleta ou equipe" }),
  ).toHaveCSS("font-size", "16px");
  const axe = await new AxeBuilder({ page })
    .include(".statistics-table")
    .withRules(["color-contrast"])
    .analyze();
  expect(axe.violations).toEqual([]);
  if (page.viewportSize()!.width <= 600) {
    // Atleta, J/T, PTS, PPJ and PP% fit without horizontal scrolling.
    const visible = await table.evaluate((t) => {
      const region = t.closest(".statistics-table-wrap") ?? t.parentElement!;
      const right = region.getBoundingClientRect().right;
      return ["games", "points", "pointsPerGame", "pointsShare"].every((k) => {
        const th = t.querySelector(`thead th[data-public-metric="${k}"]`);
        return th && th.getBoundingClientRect().right <= right + 1;
      });
    });
    expect(visible).toBe(true);
  }
  const teams = await teamPublicFixture(page);
  await page.goto(teams.listUrl);
  await expectCompact(
    page,
    page.getByRole("table", { name: "Estatísticas das equipes", exact: true }),
  );
});

test("página da equipe e perfil do atleta usam a fonte compacta", async ({
  page,
}) => {
  const team = await teamProfileBrowserFixture(page);
  await page.goto(team.url + "&secao=jogadores");
  await expectCompact(
    page,
    page.getByRole("table", { name: "Estatísticas dos atletas", exact: true }),
  );
  const player = await playerPublicFixture(page);
  await page.goto(player.url);
  await page.getByRole("tab", { name: "Estatísticas", exact: true }).click();
  await expectCompact(
    page,
    page.getByRole("table", {
      name: "Estatísticas por campeonato",
      exact: true,
    }),
    true,
  );
});

// Coluna de posição (22/12/2026): sigla "Pos", sem ponto, e números
// centralizados sob ela.
async function expectCenteredRank(table: Locator) {
  await expect(table.locator("tbody tr").first()).toBeVisible();
  const head = table.locator("thead th").first();
  await expect(head).toHaveText("Pos");
  await expect(head).toHaveCSS("text-align", "center");
  const cell = table.locator("tbody tr").first().locator("td").first();
  await expect(cell).toHaveCSS("text-align", "center");
  const offset = await cell.evaluate((c) => {
    const range = document.createRange();
    range.selectNodeContents(c);
    const text = range.getBoundingClientRect();
    const box = c.getBoundingClientRect();
    return text.left + text.width / 2 - (box.left + box.width / 2);
  });
  expect(Math.abs(offset)).toBeLessThanOrEqual(1);
  // Um caractere a menos: a coluna também fica mais estreita.
  const width = (await cell.boundingBox())!.width;
  expect(width).toBeLessThanOrEqual(
    table.page().viewportSize()!.width <= 600 ? 33 : 46,
  );
}

test('posição aparece como "Pos", centralizada, nas tabelas', async ({
  page,
}) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  await expectCenteredRank(
    page.getByRole("table", { name: "Estatísticas dos atletas", exact: true }),
  );
  const teams = await teamPublicFixture(page);
  await page.goto(teams.listUrl);
  await expectCenteredRank(
    page.getByRole("table", { name: "Estatísticas das equipes", exact: true }),
  );
});

// Com o espaço liberado, o nome do atleta mostra mais letras (22/12/2026).
test("coluna do atleta comporta nomes maiores", async ({ page }) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  const cell = page
    .getByRole("table", { name: "Estatísticas dos atletas", exact: true })
    .locator("tbody .statistics-player, tbody .reference-player")
    .first();
  await expect(cell).toBeVisible();
  const mobile = page.viewportSize()!.width <= 600;
  expect((await cell.boundingBox())!.width).toBeGreaterThanOrEqual(
    mobile ? 143 : 239,
  );
});

// Paginação do mesmo tamanho dos botões de cima, só com seta (22/12/2026).
test("botões de página acompanham os demais controles", async ({ page }) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  const filters = page.getByRole("button", { name: /^Filtros/ });
  await expect(filters).toBeVisible();
  const height = (await filters.boundingBox())!.height;
  for (const name of ["Página anterior", "Próxima página"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toHaveText("");
    const box = (await button.boundingBox())!;
    expect(box.height).toBe(height);
    expect(box.width).toBe(height);
  }
});

// Paginação à direita da tabela e camisa junto da equipe (22/12/2026), para
// sobrar mais espaço ao nome do atleta.
test("paginação fica alinhada à direita da tabela", async ({ page }) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  const next = page.getByRole("button", { name: "Próxima página" });
  await expect(next).toBeVisible();
  const table = (await page.locator(".statistics-table-wrap").boundingBox())!;
  const button = (await next.boundingBox())!;
  expect(
    Math.abs(button.x + button.width - (table.x + table.width)),
  ).toBeLessThanOrEqual(2);
});
test("camisa aparece depois do nome da equipe, não junto do atleta", async ({
  page,
}) => {
  const players = await statisticsBrowserFixture(page);
  await page.goto(players.url);
  const row = page
    .getByRole("table", { name: "Estatísticas dos atletas", exact: true })
    .locator("tbody tr")
    .first();
  await expect(row).toBeVisible();
  await expect(row.locator(".player-line .player-jersey")).toHaveCount(0);
  const team = row.locator(
    page.viewportSize()!.width <= 600 ? ".player-team-mobile" : ".team-name",
  );
  await expect(team.locator(".player-jersey")).toHaveText(/^(#|—)/);
  await expect(team).toHaveText(/^[^#—]+\s(#[\d /]+|—)$/);
  // A camisa não corta um nome de equipe longo (o maior dos dados reais).
  const cut = await team.locator(".team-label").evaluate((e) => {
    e.textContent = "Saldanha da Gama";
    return e.scrollWidth - e.clientWidth;
  });
  expect(cut).toBeLessThanOrEqual(0);
});

// Na aba de jogadores da equipe, nome e camisa dividem a linha: o nome termina
// em reticências em vez de passar por cima da coluna seguinte (22/12/2026).
test("nome longo não invade a coluna J/T na página da equipe", async ({
  page,
}) => {
  const team = await teamProfileBrowserFixture(page);
  await page.goto(team.url + "&secao=jogadores");
  const cell = page
    .getByRole("table", { name: "Estatísticas dos atletas", exact: true })
    .locator("tbody th[scope=row]")
    .first();
  await expect(cell).toBeVisible();
  const overflow = await cell.evaluate((c) => {
    c.querySelector(".player-name")!.textContent =
      "Guilherme Martins Belo Paulo de Albuquerque Montenegro";
    return (
      c.querySelector(".player-jersey")!.getBoundingClientRect().right -
      c.getBoundingClientRect().right
    );
  });
  expect(overflow).toBeLessThanOrEqual(0);
});

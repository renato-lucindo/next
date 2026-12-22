import { expect, test } from "@playwright/test";
import { statisticsBrowserFixture } from "./fixtures/statistics-browser";

for (const width of [320, 390]) {
  test(`bordas nativas, alinhamento e duas barras em ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const f = await statisticsBrowserFixture(page);
    await page.goto(f.url);
    await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
      f.pageRowCount,
    );
    const region = page.getByRole("region", {
      name: "Tabela estatística rolável",
    });
    const top = page.locator(".scrollable-table-top");
    await region.scrollIntoViewIfNeeded();
    const dimensions = await region.evaluate((el) => ({
      x: el.scrollWidth - el.clientWidth,
      y: el.scrollHeight - el.clientHeight,
    }));
    expect(dimensions.x).toBeGreaterThan(60);
    // Por dentro a tabela só rola para os lados; a vertical é da página.
    expect(dimensions.y).toBe(0);
    await region.evaluate((el) => el.scrollTo(60, 0));
    await expect
      .poll(() => top.evaluate((el) => el.scrollLeft))
      .toBeCloseTo(60, 0);
    await top.evaluate((el) => el.scrollTo(30, 0));
    await expect
      .poll(() => region.evaluate((el) => el.scrollLeft))
      .toBeCloseTo(30, 0);
    for (const x of [0, dimensions.x]) {
      await region.evaluate((el, left) => {
        el.scrollTo(left, 0);
        scrollTo(0, el.getBoundingClientRect().top + scrollY + 200);
      }, x);
      const pinned = page.locator(".pinned-table-head-box");
      await expect(pinned).toHaveCount(1);
      await expect
        .poll(() => top.evaluate((el) => el.scrollLeft))
        .toBeCloseTo(x, 0);
      await expect
        .poll(() => pinned.evaluate((el) => el.scrollLeft))
        .toBeCloseTo(x, 0);
      const geometry = await region.evaluate((el) => {
        const copy = document.querySelector(".pinned-table-head-box")!;
        const cells = (root: Element) =>
          [...root.querySelectorAll("thead th")].map((cell) =>
            cell.getBoundingClientRect(),
          );
        const own = cells(el);
        return {
          // Encostado na barra de navegação, que também fica presa.
          gap:
            copy.getBoundingClientRect().top -
            document.querySelector(".public-bar")!.getBoundingClientRect()
              .bottom,
          bar: document.querySelector(".public-bar")!.getBoundingClientRect()
            .top,
          shift: Math.max(
            ...cells(copy).flatMap((cell, index) => [
              Math.abs(cell.left - own[index]!.left),
              Math.abs(cell.right - own[index]!.right),
            ]),
          ),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(geometry.bar).toBe(0);
      expect(Math.abs(geometry.gap)).toBeLessThanOrEqual(1);
      expect(geometry.shift).toBeLessThanOrEqual(1);
      expect(geometry.overflow).toBe(false);
    }
    await page.screenshot({
      path: `.preview-artifacts/bordas-${width}-${info.project.name}.png`,
    });
    await region.focus();
    await page.keyboard.press("Home");
    await expect(region).toBeFocused();
  });
}

test("a barra superior alcança a última coluna e acompanha redução de colunas", async ({
  page,
}) => {
  const f = await statisticsBrowserFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(f.url);
  await expect(page.locator(".statistics-table tbody tr")).toHaveCount(
    f.pageRowCount,
  );
  const region = page.locator(".statistics-table-wrap");
  const top = page.locator(".scrollable-table-top");
  await top.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect
    .poll(() =>
      region.evaluate((el) =>
        Math.abs(el.scrollLeft - (el.scrollWidth - el.clientWidth)),
      ),
    )
    .toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: /^Colunas ·/ }).click();
  const options = page.locator("input[data-column-choice]");
  const optionCount = await options.count();
  await expect(
    page.locator('input[data-column-choice="team"]'),
  ).not.toBeChecked();
  await expect(page.locator("input[data-column-choice]:checked")).toHaveCount(
    optionCount - 1,
  );
  // All metrics start selected on mobile. Remove all to verify scroll clamping.
  await page.getByRole("button", { name: "Nenhuma" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect.poll(() => top.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.locator(".scrollable-table")).not.toHaveAttribute(
    "data-shadow-right",
    "true",
  );
});

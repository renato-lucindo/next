import { readFile } from "node:fs/promises";
import { getDocumentProxy } from "unpdf";
import { beforeAll, describe, expect, it } from "vitest";
import { parseFibaGeniusBoxscore } from "./parser";
import { parseBasketballSiteBoxscore } from "./site-parser";
import type { PositionedTextItem } from "./types";

const root =
  "especificacao/BASE-DO-BASQUETE-ARQUITETURA-20261022/modulos/source/docs/plan/referencias/modelos-boxscore/";
async function pages(name: string) {
  const pdf = await getDocumentProxy(
    new Uint8Array(await readFile(root + name)),
  );
  const result: PositionedTextItem[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    result.push(
      content.items.flatMap((item) =>
        "str" in item
          ? [
              {
                str: item.str,
                x: item.transform[4] as number,
                y: item.transform[5] as number,
                width: item.width,
                height: item.height,
              },
            ]
          : [],
      ),
    );
  }
  return result;
}
/** The reports resize columns per game: the four samples already differ by up to 12 points. */
const moved = (source: PositionedTextItem[][], from: number, by: number) =>
  source.map((items) =>
    items.map((item) => (item.x >= from ? { ...item, x: item.x + by } : item)),
  );

describe("box score columns in other positions", () => {
  for (const [name, parse, from] of [
    ["Box Score FIBA ALC vs AVA 09 maio.pdf", parseFibaGeniusBoxscore, 160],
    ["Box Score FIBA IVV vs CAC 06 maio.pdf", parseFibaGeniusBoxscore, 160],
    ["Box Score FIBA SAL vs SAN 09 maio.pdf", parseFibaGeniusBoxscore, 160],
    ["Boxscore-site.pdf", parseBasketballSiteBoxscore, 165],
  ] as const)
    describe(name, () => {
      let source: PositionedTextItem[][];
      beforeAll(async () => {
        source = await pages(name);
      }, 15000);
      for (const by of [-10, -6, 6, 10])
        it(`reads the same game with columns moved ${by} points`, () => {
          const expected = parse(source);
          expect(parse(moved(source, from, by))).toEqual(expected);
        });
    });
});

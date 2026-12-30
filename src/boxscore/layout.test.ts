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

describe("FIBA report variations found in real games", () => {
  let source: PositionedTextItem[][];
  beforeAll(async () => {
    source = await pages("Box Score FIBA IVV vs CAC 06 maio.pdf");
  }, 15000);
  const edited = (
    change: (item: PositionedTextItem) => PositionedTextItem | null,
  ) => source.map((items) => items.flatMap((item) => change(item) ?? []));

  it("reads the English export", () => {
    const words: [string, string][] = [
      ["Box Score FIBA", "FIBA Box Score"],
      ["Jogo Nº:", "Game No.:"],
      ["Duração do Jogo:", "Game Duration:"],
      ["qua. 06 mai. 2026 Hora de Início:", "Wed 6 May 2026 Start time:"],
      ["Arremessos", "Field Goals"],
      ["Rebotes Ofensivos", "Offensive Rebounds"],
      ["Rebotes", "Rebounds"],
      ["Totais", "Totals"],
      ["Não jogou", "Did Not Play"],
      ["Pontos de Erros", "Points from Turnovers"],
      ["Pontos no Garrafão", "Points in the Paint"],
      ["Pontos de Segunda Chance", "Second Chance Points"],
      ["Pontos de Contra-ataque", "Fast Break Points"],
      ["Pontos do Banco", "Bench Points"],
      ["Maior Liderança", "Biggest Lead"],
      ["Maior Sequência de Pontos", "Biggest Scoring Run"],
      ["Tempo na Liderança", "Time with Lead"],
      ["Mudanças na Liderança", "Lead Changes"],
      ["Vezes Empatadas", "Times Tied"],
    ];
    const english = edited((item) => ({
      ...item,
      str:
        item.str === "NJ"
          ? "DNP"
          : words.reduce(
              (text, [from, to]) => text.replace(from, to),
              item.str,
            ),
    }));
    expect(parseFibaGeniusBoxscore(english)).toEqual(
      parseFibaGeniusBoxscore(source),
    );
  });

  it("ignores officials whose country looks like a team abbreviation", () => {
    const officials = source.map((items) => [
      ...items,
      { str: "Árbitro: FULANO (BRA)", x: 346, y: 714.6, width: 90, height: 9 },
    ]);
    expect(parseFibaGeniusBoxscore(officials)).toEqual(
      parseFibaGeniusBoxscore(source),
    );
  });

  it("does not take the date for a venue when the report has none", () => {
    const without = edited((item) =>
      item.str.includes("Hora de Início")
        ? { ...item, str: item.str.replace(/^[^,]*,\s*/u, "") }
        : item,
    );
    expect(parseFibaGeniusBoxscore(without)).toEqual({
      ...parseFibaGeniusBoxscore(source),
      venue: "",
    });
  });

  it("calculates efficiency when the export leaves the column out", () => {
    const top = Math.max(
      ...source[0].filter((i) => /\bEF\b/.test(i.str)).map((i) => i.y),
    );
    const without = edited((item) => {
      if (item.y > top + 1.5 || item.y < 260 || item.x < 510) return item;
      const words = item.str.trim().split(/\s+/);
      const centers = words.map(
        (_, n) => item.x + (item.width * (n + 0.5)) / words.length,
      );
      const kept = words.filter((_, n) => centers[n] < 529 || centers[n] > 545);
      return kept.length ? { ...item, str: kept.join(" ") } : null;
    });
    const result = parseFibaGeniusBoxscore(without);
    expect(result.warnings).toHaveLength(1);
    expect({ ...result, warnings: [] }).toEqual(
      parseFibaGeniusBoxscore(source),
    );
  });
});

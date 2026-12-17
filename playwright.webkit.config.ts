import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// WebKit on Windows does not expose CSS overscroll-behavior. CI runs these
// scenarios with Playwright's WebKit on Linux (ubuntu-latest): macOS runners
// stayed queued until the job was cancelled, without ever running the tests.
export default defineConfig({
  ...base,
  grep: /refinamento público|Equipes|bordas|barra superior|súmula desktop|boxscore conserva|rótulos PP%|partida aceita|recortes atualizam|máximos e totais|alinhamento, DNP/,
  projects: [
    {
      name: "webkit-desktop",
      testMatch:
        /(?:public-interface-cleanup|public-mobile-tables|public-navigation-refinement|player-statistics-(boundaries|refinement|desktop)|team-refinement|public-game-detail)\.spec\.ts/,
      use: { browserName: "webkit", viewport: { width: 1366, height: 768 } },
    },
    {
      name: "webkit-mobile",
      testMatch:
        /(?:public-interface-cleanup|public-mobile-tables|public-navigation-refinement|player-statistics-refinement|team-refinement|public-game-detail)\.spec\.ts/,
      use: {
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});

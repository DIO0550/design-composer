import assert from "node:assert/strict";
import { After, AfterAll, Before, BeforeAll, setDefaultTimeout } from "@cucumber/cucumber";
import { chromium } from "playwright";
import { createServer } from "vite";

setDefaultTimeout(30_000);

let server;
let browser;
let scenarioStarted = false;

BeforeAll(async function () {
  server = await createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "e2e-tauri",
        transformIndexHtml() {
          return [
            {
              tag: "script",
              attrs: { type: "module", src: "/e2e/support/tauri.mjs" },
              injectTo: "head-prepend",
            },
          ];
        },
      },
    ],
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
});

Before(async function () {
  scenarioStarted = true;
  this.page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  this.page.setDefaultTimeout(15_000);
  await this.page.goto(server.resolvedUrls.local[0]);
});

After(async function () {
  await this.page?.close();
});

AfterAll(async function () {
  await Promise.all([browser?.close(), server?.close()]);
  assert.ok(scenarioStarted, "実行対象のシナリオがありません");
});

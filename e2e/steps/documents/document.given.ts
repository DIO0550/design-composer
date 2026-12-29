import assert from "node:assert/strict";
import { Given } from "@cucumber/cucumber";
import type { BrowserWorld } from "../../support/browser.ts";

Given<BrowserWorld>(
  "「開く」から {string} を開いている",
  async function (file: string) {
    await this.page.getByRole("button", { name: "開く", exact: true }).click();
    const tabs = this.page.getByRole("navigation", {
      name: "開いているドキュメント",
    });
    await tabs.getByRole("button", { name: file, exact: true }).waitFor();
    assert.deepEqual(await this.page.getByRole("alert").allTextContents(), []);
  },
);

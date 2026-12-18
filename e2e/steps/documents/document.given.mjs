import assert from "node:assert/strict";
import { Given } from "@cucumber/cucumber";

Given("「開く」から {string} を開いている", async function (file) {
  await this.page.getByRole("button", { name: "開く", exact: true }).click();
  const tabs = this.page.getByRole("navigation", { name: "開いているドキュメント" });
  await tabs.getByRole("button", { name: file, exact: true }).waitFor();
  assert.deepEqual(await this.page.getByRole("alert").allTextContents(), []);
});

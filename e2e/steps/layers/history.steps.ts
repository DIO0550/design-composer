import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import type { Locator, Page } from "playwright";
import type { BrowserWorld } from "../../support/browser.ts";

/** レイヤーの操作と表示確認を左ペインのツリーに限る。 */
function layerTree(page: Page) {
  return page.getByRole("region", { name: "ツリー", exact: true });
}

/** 読み上げ名が指定した名前と完全に一致する行を探す。 */
function layerRow(tree: Locator, name: string) {
  return tree.getByRole("button", { name, exact: true });
}

When<BrowserWorld>(
  "レイヤー {string} の名前を {string} に変更する",
  async function (before: string, after: string) {
    const tree = layerTree(this.page);
    await layerRow(tree, before).dblclick();
    const field = tree.getByRole("textbox", { name: "名前を編集" });
    await field.fill(after);
    await field.press("Enter");
  },
);

When<BrowserWorld>("変更を取り消す", async function () {
  await this.page.keyboard.press("ControlOrMeta+z");
});

When<BrowserWorld>("変更をやり直す", async function () {
  await this.page.keyboard.press("ControlOrMeta+Shift+z");
});

Then<BrowserWorld>(
  "ツリーのレイヤー名は {string} になる",
  async function (name: string) {
    const tree = layerTree(this.page);
    const row = layerRow(tree, name);
    await row.getByText(name, { exact: true }).waitFor({ state: "visible" });
    assert.equal(await tree.getByRole("button").count(), 1);
  },
);

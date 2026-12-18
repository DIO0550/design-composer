import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";

/** キャンバスに同名の要素がある場合もツリーの行だけを探す。 */
function layerRow(tree, name) {
  return tree.getByRole("button", { name, exact: true });
}

Given("「開く」から {string} を開いている", async function (file) {
  await this.page.getByRole("button", { name: "開く", exact: true }).click();
  const tabs = this.page.getByRole("navigation", { name: "開いているドキュメント" });
  await tabs.getByRole("button", { name: file, exact: true }).waitFor();
  this.tree = this.page.getByRole("region", { name: "ツリー", exact: true });
  await this.tree.waitFor();
  assert.deepEqual(await this.page.getByRole("alert").allTextContents(), []);
});

When("レイヤー {string} の名前を {string} に変更する", async function (before, after) {
  await layerRow(this.tree, before).dblclick();
  const field = this.tree.getByRole("textbox", { name: "名前を編集" });
  await field.fill(after);
  await field.press("Enter");
});

When("変更を取り消す", async function () {
  await this.page.keyboard.press("ControlOrMeta+z");
});

When("変更をやり直す", async function () {
  await this.page.keyboard.press("ControlOrMeta+Shift+z");
});

Then("ツリーのレイヤー名は {string} になる", async function (name) {
  await layerRow(this.tree, name).waitFor();
  assert.equal(await this.tree.getByRole("button").count(), 1);
});

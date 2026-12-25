// check-typecheck-coverage.mjs の判定表。一時リポジトリを作り、報告されるパスと終了コードを見る。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const Checker = fileURLToPath(new URL("./check-typecheck-coverage.mjs", import.meta.url));
const SourceOnlyConfig = JSON.stringify({ include: ["src"] });

// リンクされた worktree から push すると GIT_DIR が渡り、外さないと一時リポジトリではなく元のリポジトリを読み書きする。
const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...IsolatedEnv } = process.env;

function writeSources(root, sources) {
  for (const [path, source] of Object.entries(sources)) {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, source);
  }
}

function createRepository(context, sources) {
  const root = mkdtempSync(join(tmpdir(), "typecheck-coverage-cases-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeSources(root, { "src/main.ts": "export {};", ...sources });
  execFileSync("git", ["init", "--quiet"], { cwd: root, env: IsolatedEnv });
  execFileSync("git", ["add", "--force", "--", "."], { cwd: root, env: IsolatedEnv });
  return root;
}

function check(root) {
  const result = spawnSync(process.execPath, [Checker], { cwd: root, env: IsolatedEnv, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

function assertReports(result, paths) {
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.trim().split("\n").map((line) => line.split(": ")[0]), paths);
}

function assertPasses(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
}

test("include に無いフォルダの TypeScript は、4 種類の拡張子とも止まる", (context) => {
  const paths = ["e2e/a.cts", "e2e/b.mts", "e2e/c.ts", "e2e/d.tsx"];
  const sources = Object.fromEntries(paths.map((path) => [path, "export {};"]));
  assertReports(check(createRepository(context, { "tsconfig.json": SourceOnlyConfig, ...sources })), paths);
});

test("ドットで始まるフォルダは、名前だけの include では tsc が読み飛ばすので止まり、glob で書けば通る", (context) => {
  const checkInclude = (include) => {
    const config = JSON.stringify({ include: ["src", include] });
    return check(createRepository(context, { "tsconfig.json": config, ".storybook/main.ts": "export {};" }));
  };
  assertReports(checkInclude(".storybook"), [".storybook/main.ts"]);
  assertPasses(checkInclude(".storybook/**/*"));
});

test("include に入れたフォルダの TypeScript は通る", (context) => {
  const config = JSON.stringify({ include: ["src", "e2e"] });
  assertPasses(check(createRepository(context, { "tsconfig.json": config, "e2e/a.ts": "export {};" })));
});

test("exclude で外した TypeScript は止まる", (context) => {
  const config = JSON.stringify({ include: ["src"], exclude: ["src/legacy"] });
  assertReports(check(createRepository(context, { "tsconfig.json": config, "src/legacy/old.ts": "export {};" })), ["src/legacy/old.ts"]);
});

test("references の先の tsconfig が対象にする TypeScript は通る", (context) => {
  const config = JSON.stringify({ include: ["src"], references: [{ path: "./tsconfig.node.json" }] });
  const nodeConfig = JSON.stringify({ compilerOptions: { composite: true }, include: ["vite.config.ts"] });
  assertPasses(check(createRepository(context, { "tsconfig.json": config, "tsconfig.node.json": nodeConfig, "vite.config.ts": "export {};" })));
});

test("検査スクリプトの置き場の外にある JavaScript は、include の中でも 4 種類の拡張子とも止まる", (context) => {
  const paths = ["e2e/a.mjs", "src/b.cjs", "src/c.js", "src/d.jsx"];
  const sources = Object.fromEntries(paths.map((path) => [path, ""]));
  assertReports(check(createRepository(context, { "tsconfig.json": SourceOnlyConfig, ...sources })), paths);
});

test("検査スクリプトの置き場の JavaScript は通り、同じ場所の TypeScript は止まる", (context) => {
  const sources = { ".github/scripts/check.mjs": "", ".github/scripts/lib/part.mjs": "", ".github/scripts/typed.ts": "export {};" };
  assertReports(check(createRepository(context, { "tsconfig.json": SourceOnlyConfig, ...sources })), [".github/scripts/typed.ts"]);
});

test("git が追跡していないファイルと、作業ツリーから消したファイルは見ない", (context) => {
  const root = createRepository(context, { "tsconfig.json": SourceOnlyConfig, "e2e/removed.ts": "export {};" });
  rmSync(join(root, "e2e/removed.ts"));
  writeSources(root, { "dist/bundle.js": "" });
  assertPasses(check(root));
});

test("tsconfig が無い・壊れているときは、違反とは別の終了コードになる", (context) => {
  const missing = check(createRepository(context, {}));
  assert.equal(missing.status, 2, missing.stderr);
  const broken = check(createRepository(context, { "tsconfig.json": '{ "include": [' }));
  assert.equal(broken.status, 2, broken.stderr);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const LintRunner = fileURLToPath(new URL("./run-lint.mjs", import.meta.url));
const SelectedPath = "oxlint input.ts";
const CompoundMessage = "if の複合条件には名前を付けてください。";

function lintFixture(context, sources) {
  const root = mkdtempSync(join(tmpdir(), "compound-if-cases-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, SelectedPath), "export const selected = true;");
  for (const [path, source] of Object.entries(sources)) {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, source);
  }
  const result = spawnSync(process.execPath, [LintRunner, "--format", "json", SelectedPath], {
    cwd: root,
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function assertCompoundLocations(result, locations) {
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.trim().split("\n"), locations.map((location) => `${location}: ${CompoundMessage}`));
}

test("通常の if・else if と else 内の if は演算子を指して各 1 件で止まる", (context) => {
  const source = [
    "if (a && b && c) {",
    "  work();",
    "} else if (d || e) {",
    "  retry();",
    "} else {",
    "  if (",
    "    f",
    "    || g",
    "  ) {",
    "    fallback();",
    "  }",
    "}",
  ].join("\n");
  const result = lintFixture(context, { "src/branches.ts": source });
  assertCompoundLocations(result, ["src/branches.ts:1:12", "src/branches.ts:3:14", "src/branches.ts:8:5"]);
});

test("括弧・否定・型だけのラッパーで囲んでも複合条件は止まる", (context) => {
  const source = [
    "if ((a && b)) {}",
    "if (!((a || b) as boolean)) {}",
    "if ((a && b) satisfies boolean) {}",
    "if (<boolean>(a || b)) {}",
    "if ((a && b)!) {}",
    "if ((a || b)<boolean>) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/wrapped.ts": source });
  assertCompoundLocations(result, [
    "src/wrapped.ts:1:8",
    "src/wrapped.ts:2:10",
    "src/wrapped.ts:3:8",
    "src/wrapped.ts:4:17",
    "src/wrapped.ts:5:8",
    "src/wrapped.ts:6:8",
  ]);
});

test("単独条件・変数・?? と、比較や引数での値選択は通る", (context) => {
  const source = [
    "if (ready) {}",
    "if (!!ready) {}",
    "const canSave = a && b;",
    "if (canSave) {}",
    "if (value ?? fallback) {}",
    "if (value ?? (a || b)) {}",
    "if ((label || defaultLabel) === target) {}",
    "if (predicate(a && b)) {}",
    "if (choices[a || b]) {}",
    "if (pickFirst ? (a && b) : c) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/single.ts": source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("if 外の JSX・ループ・三項式・return は対象にしない", (context) => {
  const source = [
    "export const view = <div>{a && b}</div>;",
    "while (a && b) { work(); }",
    "for (; a || b;) { work(); }",
    "export const selected = a || b ? 1 : 0;",
    "export function read() { return a && b; }",
  ].join("\n");
  const result = lintFixture(context, { "src/not-if.tsx": source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("4 種類の拡張子とテスト配下を調べ、src 外と TypeScript 以外は対象にしない", (context) => {
  const paths = [
    "src/__tests__/fixture.normal.test.cts",
    "src/logic.mts",
    "src/syntax.ts",
    "src/view.tsx",
  ];
  const sources = Object.fromEntries(paths.map((path) => [path, "if (a && b) {}"]));
  const result = lintFixture(context, {
    ...sources,
    "docs/outside.ts": "if (a && b) {}",
    "src/outside.js": "if (a && b) {}",
    "src/outside.jsx": "if (a && b) {}",
    "src/outside.mjs": "if (a && b) {}",
    "src/outside.cjs": "if (a && b) {}",
  });
  assertCompoundLocations(result, paths.map((path) => `${path}:1:7`));
});

test("不正な TypeScript は複合条件の違反とは別の終了コードになる", (context) => {
  const result = lintFixture(context, { "src/broken.ts": "export function broken(" });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /^src\/broken\.ts:1:\d+: 構文エラー TS\d+:/);
  assert.doesNotMatch(result.stderr, /if の複合条件/);
});

test("lint は oxlint に指定ファイルと JSON 指定を渡し、両方の構文違反を報告する", (context) => {
  const result = lintFixture(context, {
    ".oxlintrc.json": JSON.stringify({ rules: { curly: ["error", "all"] } }),
    "unselected.js": "if (ready) work();",
    "src/mixed.ts": "function use(a, b, c, d) { if (a && b) {} }",
  });
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.number_of_files, 1);
  assert.deepEqual(report.diagnostics, []);
  assert.deepEqual(result.stderr.trim().split("\n"), [
    "src/mixed.ts:1:23: 仮引数は最大 3 つまでです。",
    `src/mixed.ts:1:34: ${CompoundMessage}`,
  ]);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const LintRunner = fileURLToPath(new URL("./run-lint.mjs", import.meta.url));
const SelectedPath = "oxlint input.ts";
const CompoundMessage = "if に直書きする && / || は合計 1 個までです。条件に名前を付けてください。";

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

test("if・else if と else 内の if は 2 個目の演算子を指して各 1 件で止まる", (context) => {
  const source = [
    "if (a && b && c) {",
    "  work();",
    "} else if (d || e || f) {",
    "  retry();",
    "} else {",
    "  if (",
    "    g || h",
    "    || i",
    "  ) {",
    "    fallback();",
    "  }",
    "}",
  ].join("\n");
  const result = lintFixture(context, { "src/branches.ts": source });
  assertCompoundLocations(result, ["src/branches.ts:1:12", "src/branches.ts:3:19", "src/branches.ts:8:5"]);
});

test("左右の括弧や優先順位にかかわらず、混在する演算子をソース順で数える", (context) => {
  const source = [
    "if ((a && b) || c) {}",
    "if (a && (b || c)) {}",
    "if (a || b && c) {}",
    "if ((a && b) || (c && d)) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/grouped.ts": source });
  assertCompoundLocations(result, ["src/grouped.ts:1:14", "src/grouped.ts:2:13", "src/grouped.ts:3:12", "src/grouped.ts:4:14"]);
});

test("括弧・否定・型だけのラッパーで囲んでも複合条件は止まる", (context) => {
  const source = [
    "if ((a && b && c)) {}",
    "if (!((a || b || c) as boolean)) {}",
    "if ((a && b && c) satisfies boolean) {}",
    "if (<boolean>(a || b || c)) {}",
    "if ((a && b && c)!) {}",
    "if ((a || b || c)<boolean>) {}",
    "if (a && !(b || c)) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/wrapped.ts": source });
  assertCompoundLocations(result, [
    "src/wrapped.ts:1:13",
    "src/wrapped.ts:2:15",
    "src/wrapped.ts:3:13",
    "src/wrapped.ts:4:22",
    "src/wrapped.ts:5:13",
    "src/wrapped.ts:6:13",
    "src/wrapped.ts:7:14",
  ]);
});

test("単独条件・名前付きの条件・直接の演算子 1 個までは通る", (context) => {
  const source = [
    "if (ready) {}",
    "if (!!ready) {}",
    "const canSave = a && b && c;",
    "if (canSave) {}",
    "if (a && b) {}",
    "if (a || b) {}",
    "if ((a && b)) {}",
    "if (!(a || b)) {} else if (c && d) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/single.ts": source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("比較・呼び出し・??・添字・三項式の内側は数えない", (context) => {
  const source = [
    "if (value ?? fallback) {}",
    "if (value ?? (a || b || c)) {}",
    "if ((fallbackA || fallbackB || fallbackC) === expected && ready) {}",
    "if (predicate(a && b && c)) {}",
    "if (choices[a || b || c]) {}",
    "if (pickFirst ? (a && b && c) : d) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/value-selection.ts": source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("if 外の JSX・ループ・三項式・return は対象にしない", (context) => {
  const source = [
    "export const view = <div>{a && b && c}</div>;",
    "while (a && b && c) { work(); }",
    "for (; a || b || c;) { work(); }",
    "export const selected = a || b || c ? 1 : 0;",
    "export function read() { return a && b && c; }",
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
  const source = "if (a && b && c) {}";
  const sources = Object.fromEntries(paths.map((path) => [path, source]));
  const result = lintFixture(context, {
    ...sources,
    "docs/outside.ts": source,
    "src/outside.js": source,
    "src/outside.jsx": source,
    "src/outside.mjs": source,
    "src/outside.cjs": source,
  });
  assertCompoundLocations(result, paths.map((path) => `${path}:1:12`));
});

test("不正な TypeScript は複合条件の違反とは別の終了コードになる", (context) => {
  const result = lintFixture(context, { "src/broken.ts": "export function broken(" });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /^src\/broken\.ts:1:\d+: 構文エラー TS\d+:/);
  assert.ok(!result.stderr.includes(CompoundMessage));
});

test("lint は oxlint に指定ファイルと JSON 指定を渡し、両方の構文違反を報告する", (context) => {
  const result = lintFixture(context, {
    ".oxlintrc.json": JSON.stringify({ rules: { curly: ["error", "all"] } }),
    "unselected.js": "if (ready) work();",
    "src/mixed.ts": "function use(a, b, c, d) { if (a && b || c) {} }",
  });
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.number_of_files, 1);
  assert.deepEqual(report.diagnostics, []);
  assert.deepEqual(result.stderr.trim().split("\n"), [
    "src/mixed.ts:1:23: 仮引数は最大 3 つまでです。",
    `src/mixed.ts:1:39: ${CompoundMessage}`,
  ]);
});

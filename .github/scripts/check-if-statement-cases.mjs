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
const ElseIfMessage = "else if は使わないでください。";

function logicalChain(operatorCount) {
  return Array.from({ length: operatorCount + 1 }, () => "ready").join(" && ");
}

function lintFixture(context, sources) {
  const root = mkdtempSync(join(tmpdir(), "if-statement-cases-"));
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

function assertDiagnostics(result, diagnostics) {
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.trim().split("\n"), diagnostics);
}

function assertCompoundLocations(result, locations) {
  assertDiagnostics(result, locations.map((location) => `${location}: ${CompoundMessage}`));
}

test("if と else ブロック内の if は 2 個目の演算子を指して各 1 件で止まる", (context) => {
  const source = [
    "if (a && b && c) {",
    "  work();",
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
  assertCompoundLocations(result, ["src/branches.ts:1:12", "src/branches.ts:6:5"]);
});

test("else if の連鎖は条件の演算子の数にかかわらず、各 if の位置で 1 件ずつ止まる", (context) => {
  const source = [
    "if (a) {} else if (b) {}",
    "else if (c && d) {}",
    "else if (e || f || g) {",
    "  if (g && h && i) {}",
    "}",
  ].join("\n");
  const result = lintFixture(context, { "src/chain.ts": source });
  assertDiagnostics(result, [
    `src/chain.ts:1:16: ${ElseIfMessage}`,
    `src/chain.ts:2:6: ${ElseIfMessage}`,
    `src/chain.ts:3:6: ${ElseIfMessage}`,
    `src/chain.ts:4:14: ${CompoundMessage}`,
  ]);
});

test("else と if がコメントや改行で離れていても if の位置で止まる", (context) => {
  const source = [
    "if (active) {}",
    "else /* 次の候補 */",
    "  // 別の判定へ",
    "  if (ready) {}",
  ].join("\n");
  const result = lintFixture(context, { "src/commented.ts": source });
  assertDiagnostics(result, [`src/commented.ts:4:3: ${ElseIfMessage}`]);
});

test("else ブロック、then の中、同じ階層にある独立した if は通る", (context) => {
  const source = [
    "if (a) { if (b) {} } else { if (c && d) {} }",
    "if (a) if (b || c) {}",
    "if (e) {}",
    "if (f) {} else { work(); }",
  ].join("\n");
  const result = lintFixture(context, { "src/independent.ts": source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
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

test("&& が 1800 個ある変数の初期化式は検査エラーにならない", (context) => {
  const result = lintFixture(context, { "src/deep-initializer.ts": `const selected = ${logicalChain(1800)};` });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("&& が 12500 個ある if も 2 個目の演算子だけを指す", (context) => {
  const result = lintFixture(context, { "src/deep-if.ts": `if (${logicalChain(12500)}) {}` });
  assertCompoundLocations(result, ["src/deep-if.ts:1:20"]);
});

test("非 null アサーションが 12500 個重なる if も 2 個目の演算子だけを指す", (context) => {
  const result = lintFixture(context, { "src/deep-wrapper.ts": `if ((a && b && c)${"!".repeat(12500)}) {}` });
  assertCompoundLocations(result, ["src/deep-wrapper.ts:1:13"]);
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
    "if (!(a || b)) {}",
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
  const source = "if (a && b && c) {} else if (ready) {}";
  const sources = Object.fromEntries(paths.map((path) => [path, source]));
  const result = lintFixture(context, {
    ...sources,
    "docs/outside.ts": source,
    "src/outside.js": source,
    "src/outside.jsx": source,
    "src/outside.mjs": source,
    "src/outside.cjs": source,
  });
  assertDiagnostics(result, paths.flatMap((path) => [
    `${path}:1:12: ${CompoundMessage}`,
    `${path}:1:26: ${ElseIfMessage}`,
  ]));
});

test("不正な TypeScript は if 文の違反とは別の終了コードになる", (context) => {
  const result = lintFixture(context, { "src/broken.ts": "export function broken(" });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /^src\/broken\.ts:1:\d+: 構文エラー TS\d+:/);
  assert.ok(!result.stderr.includes(CompoundMessage));
  assert.ok(!result.stderr.includes(ElseIfMessage));
});

test("lint は oxlint に指定ファイルと JSON 指定を渡し、仮引数と if 文の違反を報告する", (context) => {
  const result = lintFixture(context, {
    ".oxlintrc.json": JSON.stringify({ rules: { curly: ["error", "all"] } }),
    "unselected.js": "if (ready) work();",
    "src/mixed.ts": "function use(a, b, c, d) { if (a && b || c) {} else if (ready) {} }",
  });
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.number_of_files, 1);
  assert.deepEqual(report.diagnostics, []);
  assert.deepEqual(result.stderr.trim().split("\n"), [
    "src/mixed.ts:1:23: 仮引数は最大 3 つまでです。",
    `src/mixed.ts:1:39: ${CompoundMessage}`,
    `src/mixed.ts:1:53: ${ElseIfMessage}`,
  ]);
});

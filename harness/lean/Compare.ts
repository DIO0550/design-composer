/** Cases.lean の各行から画面座標を組み立て、CanvasView と CanvasBounds の公開 API を照合する。 */
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const Source = join(import.meta.dirname, "../../src");
registerHooks({
  resolve(name, context, next) {
    if (!name.startsWith("@/")) {
      return next(name, context);
    }
    const base = join(Source, name.slice(2));
    const file = existsSync(base + ".ts") ? base + ".ts" : join(base, "index.ts");
    return next(pathToFileURL(file).href, context);
  },
});

const { CanvasBounds } = await import("../../src/features/editor/features/canvas/domains/canvas-bounds/index.ts");
const { CanvasView } = await import("../../src/features/editor/features/canvas/domains/canvas-view/index.ts");

/** 除算前の分子と分母をともに整数として正確に表せるか。 */
function hasSafeFractionParts(numerator: number, denominator: number): boolean {
  return Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator);
}

/** Lean が出力する分数だけを受け取る。 */
function rational(token: string): number {
  if (!/^-?\d+\/[1-9]\d*$/.test(token)) {
    throw new Error("Invalid rational " + token);
  }
  const [n, d] = token.split("/").map(Number);
  if (!hasSafeFractionParts(n, d)) {
    throw new Error("Unsafe rational " + token);
  }
  return n / d;
}

/** モデルごとに件数と入力の一意性を確かめ、期待値を含む行を返す。 */
function readCases(
  rows: readonly string[],
  { kind, count, inputs }: Readonly<{ kind: "fitTo" | "bounds"; count: number; inputs: number }>,
) {
  if (rows.length !== count) {
    throw new Error(`Expected ${count} ${kind} rows, received ${rows.length}`);
  }
  const seen = new Set<string>();
  return rows.map((row) => {
    const [name, ...tokens] = row.split(",");
    const valid = name === kind && tokens.length === 14;
    if (!valid) {
      throw new Error("Invalid " + kind + " row " + row);
    }
    const values = tokens.map(rational);
    const key = values.slice(0, inputs).join(",");
    if (seen.has(key)) {
      throw new Error("Duplicate " + kind + " input " + key);
    }
    seen.add(key);
    return { row, values };
  });
}

const Rows = readFileSync(0, "utf8").trim().split("\n");
const FitCount = 6812;
const Fits = readCases(Rows.slice(0, FitCount), { kind: "fitTo", count: FitCount, inputs: 11 });
const Bounds = readCases(Rows.slice(FitCount), { kind: "bounds", count: 3 ** 8, inputs: 8 });

const Tolerance = 1e-8;

/** モデルと実装の最大絶対誤差が有限かつ許容範囲か。 */
function isWithinTolerance(error: number): boolean {
  return Number.isFinite(error) && error <= Tolerance;
}

let empty = 0;
let maxError = 0;
for (const { row, values } of Fits) {
  const [scale, dx, dy, x, y, w, h, left, top, width, height, expected, ex, ey] = values;
  const view = { ...CanvasView.create(), scale, offset: { x: dx, y: dy } };
  const viewport = { left, top, width, height };
  const target = {
    left: left + x * scale + dx,
    top: top + y * scale + dy,
    width: w * scale,
    height: h * scale,
  };
  const actual = CanvasView.fitTo(view, { target, viewport });
  const error = Math.max(
    Math.abs(actual.scale - expected),
    Math.abs(actual.offset.x - ex),
    Math.abs(actual.offset.y - ey),
  );
  if (!isWithinTolerance(error)) {
    throw new Error(`fitTo mismatch: Lean row ${row}, TypeScript ${JSON.stringify(actual)}`);
  }
  maxError = Math.max(maxError, error);
  if (actual.dragFrom !== view.dragFrom) {
    throw new Error("Unexpected drag change " + row);
  }
  if (Math.min(w, h, width, height) > 0) {
    continue;
  }
  empty++;
  if (actual !== view) {
    throw new Error("Expected original view " + row);
  }
}
if (empty !== 8) {
  throw new Error(`Expected 8 empty cases, received ${empty}`);
}
console.log(`PASS ${Fits.length} fitTo comparisons (empty=${empty}, maxError=${maxError})`);

// 各座標とその差が 1/4 px の整数倍で正確に表せるため、境界のずれを許容しない。
for (const { row, values } of Bounds) {
  const [ax, ay, bx, by, cx, cy, dx, dy, left, top, width, height, inside, overlap] = values;
  const point = { x: cx, y: cy };
  const bounds = CanvasBounds.spanning({ x: ax, y: ay }, { x: bx, y: by });
  const other = CanvasBounds.spanning(point, { x: dx, y: dy });
  const actual = [
    bounds.left, bounds.top, bounds.width, bounds.height,
    Number(CanvasBounds.contains(bounds, point)),
    Number(CanvasBounds.overlaps(bounds, other)),
  ];
  const expected = [left, top, width, height, inside, overlap];
  if (!actual.every((value, index) => value === expected[index])) {
    throw new Error(`CanvasBounds mismatch: Lean row ${row}, TypeScript ${JSON.stringify(actual)}`);
  }
}
console.log(`PASS ${Bounds.length} CanvasBounds comparisons`);

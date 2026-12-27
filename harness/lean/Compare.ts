/** Cases.lean の各行から画面座標を組み立て、実際の CanvasView.fitTo を呼ぶ。 */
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

const Rows = readFileSync(0, "utf8").trim().split("\n");
if (Rows.length !== 6812) {
  throw new Error(`Expected 6812 rows, received ${Rows.length}`);
}

const Tolerance = 1e-8;

/** モデルと実装の最大絶対誤差が有限かつ許容範囲か。 */
function isWithinTolerance(error: number): boolean {
  return Number.isFinite(error) && error <= Tolerance;
}

const Inputs = new Set<string>();
let empty = 0;
let maxError = 0;
for (const row of Rows) {
  const values = row.split(",").map(rational);
  if (values.length !== 14) {
    throw new Error("Invalid row " + row);
  }
  const key = values.slice(0, 11).join(",");
  if (Inputs.has(key)) {
    throw new Error("Duplicate input " + key);
  }
  Inputs.add(key);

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
console.log(`PASS ${Rows.length} comparisons (empty=${empty}, maxError=${maxError})`);

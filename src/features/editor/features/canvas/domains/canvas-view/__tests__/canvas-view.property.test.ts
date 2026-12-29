import fc from "fast-check";
import { expect, test } from "vitest";
import { CanvasView } from "../index";

const QuarterPixels = fc.integer({ min: -4000, max: 4000 }).map((n) => n / 4);
const Delta = fc.record({ x: QuarterPixels, y: QuarterPixels });
const Scale = fc.integer({ min: 10, max: 400 }).map((percent) => percent / 100);

test("移動量はパンに依らず両軸とも倍率分だけ拡縮し、画面から戻すと元の量になる", () => {
  fc.assert(
    fc.property(Scale, Delta, Delta, (scale, pan, delta) => {
      const view = CanvasView.panBy({ ...CanvasView.create(), scale }, pan);
      const screen = CanvasView.toScreenOffset(view, delta);
      expect(screen.x).toBeCloseTo(delta.x * scale, 9);
      expect(screen.y).toBeCloseTo(delta.y * scale, 9);

      const restored = CanvasView.toDocumentOffset(view, screen);
      expect(restored.x).toBeCloseTo(delta.x, 9);
      expect(restored.y).toBeCloseTo(delta.y, 9);
    }),
    {
      seed: 1639,
      numRuns: 100,
      examples: [
        [0.1, { x: 12, y: -18 }, { x: -3.75, y: 0.5 }],
        [1, { x: -4, y: 7 }, { x: 0, y: 0 }],
        [4, { x: 3, y: 0 }, { x: 0.25, y: -9 }],
      ],
    },
  );
});

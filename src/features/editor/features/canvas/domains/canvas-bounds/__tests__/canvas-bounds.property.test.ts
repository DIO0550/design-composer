import fc from "fast-check";
import { expect, test } from "vitest";
import { CanvasBounds } from "../index";

// 接触と 1/4 px の隙間を丸め誤差なく区別する。
const Coordinate = fc.integer({ min: -8192, max: 8192 }).map((n) => n / 4);
const Point = fc.record({ x: Coordinate, y: Coordinate });
const Length = fc.nat(8192).map((n) => n / 4);
const Rectangle = fc.record({
  left: Coordinate,
  top: Coordinate,
  width: Length,
  height: Length,
});
const Runs = { seed: 1666, numRuns: 200 };

test("対角の 2 点をどちらから引いても両端に四辺が揃う", () => {
  fc.assert(
    fc.property(Point, Point, (from, to) => {
      const bounds = CanvasBounds.spanning(from, to);
      expect(bounds.left).toBe(Math.min(from.x, to.x));
      expect(bounds.top).toBe(Math.min(from.y, to.y));
      expect(bounds.left + bounds.width).toBe(Math.max(from.x, to.x));
      expect(bounds.top + bounds.height).toBe(Math.max(from.y, to.y));
      expect(CanvasBounds.spanning(to, from)).toEqual(bounds);
    }),
    Runs,
  );
});

test("点が縦横とも対角の 2 点の間にあるときだけ境界を含めて内側になる", () => {
  const from = { x: 3.25, y: -1 };
  const to = { x: -2, y: 5 };
  fc.assert(
    fc.property(Point, Point, Point, (a, b, point) => {
      const withinX = (point.x - a.x) * (point.x - b.x) <= 0;
      const withinY = (point.y - a.y) * (point.y - b.y) <= 0;
      const bounds = CanvasBounds.spanning(a, b);
      expect(CanvasBounds.contains(bounds, point)).toBe(withinX && withinY);
    }),
    {
      ...Runs,
      examples: [
        [from, to, from],
        [from, to, to],
        [from, from, from],
        [from, to, { x: -2.25, y: 2 }],
        [from, to, { x: 1, y: 5.25 }],
      ],
    },
  );
});

test("縦横に共通部分があるときだけ矩形はどちらから見ても重なる", () => {
  const bounds = { left: -1, top: 8, width: 10, height: 4 };
  fc.assert(
    fc.property(Rectangle, Rectangle, (a, b) => {
      const right = Math.min(a.left + a.width, b.left + b.width);
      const bottom = Math.min(a.top + a.height, b.top + b.height);
      const commonX = Math.max(a.left, b.left) <= right;
      const commonY = Math.max(a.top, b.top) <= bottom;
      const expected = commonX && commonY;
      expect(CanvasBounds.overlaps(a, b)).toBe(expected);
      expect(CanvasBounds.overlaps(b, a)).toBe(expected);
    }),
    {
      ...Runs,
      examples: [
        [bounds, { left: 2, top: 3, width: 2, height: 5 }],
        [bounds, { left: 2, top: 12, width: 2, height: 5 }],
        [bounds, { left: -4, top: 9, width: 3, height: 2 }],
        [bounds, { left: 9, top: 9, width: 3, height: 2 }],
        [bounds, { left: 9, top: 12, width: 3, height: 2 }],
        [bounds, { left: 9.25, top: 9, width: 3, height: 2 }],
        [bounds, { left: 2, top: 2.75, width: 2, height: 5 }],
        [bounds, { left: 1, top: 9, width: 2, height: 1 }],
        [bounds, { left: 9, top: 8, width: 0, height: 0 }],
        [bounds, { left: 3, top: 6, width: 0, height: 9 }],
      ],
    },
  );
});

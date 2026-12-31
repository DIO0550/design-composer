import { expect, test } from "vitest";
import { Axes } from "@/domains/unit/axis";
import { Option } from "@/utils/Option";
import { Constraint, Constraints } from "../index";

test("親が縮むと max の子は縮んだ分だけ戻る", () => {
  expect(
    Constraint.offsetAfter(Constraints.Max, 140, {
      axis: Axes.Width,
      before: 300,
      after: 200,
    }),
  ).toBe(40);
});

test("親が縮んで右辺を追い越すと max の子の位置は負になる", () => {
  expect(
    Constraint.offsetAfter(Constraints.Max, 40, {
      axis: Axes.Width,
      before: 300,
      after: 200,
    }),
  ).toBe(-60);
});

test("親が縮むと stretch の子は縮んだ分だけ短くなる", () => {
  expect(
    Constraint.lengthAfter(Constraints.Stretch, 180, {
      axis: Axes.Width,
      before: 300,
      after: 200,
    }),
  ).toBe(80);
});

test("変更前の長さが 0 の親では scale の子の位置が変わらない", () => {
  expect(
    Constraint.offsetAfter(Constraints.Scale, 40, {
      axis: Axes.Width,
      before: 0,
      after: 200,
    }),
  ).toBe(40);
});

test("変更前の長さが 0 の親では scale の子の長さが変わらない", () => {
  expect(
    Constraint.lengthAfter(Constraints.Scale, 80, {
      axis: Axes.Width,
      before: 0,
      after: 200,
    }),
  ).toBe(80);
});

test("語彙にない綴りは追従の仕方として読めない", () => {
  expect(
    Option.isSome(Constraint.fromProps({ constraintX: "left" }, Axes.Width)),
  ).toBe(false);
});

test("追従の指定が無い props からは追従の仕方を読めない", () => {
  expect(
    Option.isSome(Constraint.fromProps({ placement: "absolute" }, Axes.Width)),
  ).toBe(false);
});

const HalvedWidth = { axis: Axes.Width, before: 200, after: 100 } as const;

test("親の幅が半分になると scale の子の位置は端数を保って半分になる", () => {
  expect(Constraint.offsetAfter(Constraints.Scale, 41, HalvedWidth)).toBe(20.5);
});

test("親の幅が半分になると scale の子の長さは端数を保って半分になる", () => {
  expect(Constraint.lengthAfter(Constraints.Scale, 81, HalvedWidth)).toBe(40.5);
});

test("親の幅が 100 から 70 に縮むと scale の子の位置 45 は丸めの境界 31.5 をわずかに下回る", () => {
  expect(
    Constraint.offsetAfter(Constraints.Scale, 45, {
      axis: Axes.Width,
      before: 100,
      after: 70,
    }),
  ).toBe(31.499999999999996);
});

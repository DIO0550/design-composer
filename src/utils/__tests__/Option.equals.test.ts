import { expect, test } from "vitest";
import { Option } from "../Option";

test.each([
  { missingSide: "左", left: Option.none, right: Option.some("a") },
  { missingSide: "右", left: Option.some("a"), right: Option.none },
  { missingSide: "両方", left: Option.none, right: Option.none },
])("equals は $missingSide に値がないとき比較関数を呼ばない", ({
  left,
  right,
}) => {
  expect(() =>
    Option.equals(left, right, () => {
      throw new Error("片方に値がないため比較できません");
    }),
  ).not.toThrow();
});

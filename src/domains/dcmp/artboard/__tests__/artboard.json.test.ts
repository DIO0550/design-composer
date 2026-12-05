import { expect, test } from "vitest";
import { Json } from "@/utils/Json";
import { Result } from "@/utils/Result";
import { Artboard } from "../index";

test("artboard は name・サイズ・children から読み込まれる", () => {
  const artboard = Result.unwrap(
    Artboard.fromJson(
      Json.create(
        { name: "screen", width: 375, height: 812, children: [] },
        "artboards[0]",
      ),
    ),
  );

  expect(artboard).toEqual({
    name: "screen",
    width: 375,
    height: 812,
    children: [],
  });
});

test("children が欠けている artboard は読み込めない", () => {
  const result = Artboard.fromJson(
    Json.create({ name: "screen", width: 375, height: 812 }, "artboards[0]"),
  );

  expect(Result.isOk(result)).toBe(false);
});

test("artboard のデコードエラーはフィールドの読み取り順に並び、未知フィールドのエラーが最後に付く", () => {
  const result = Artboard.fromJson(
    Json.create(
      {
        name: false,
        width: 375,
        height: "bad",
        children: false,
        unknown: true,
      },
      "artboards[0]",
    ),
  );

  expect(Result.isOk(result) ? [] : result.error).toEqual([
    expect.objectContaining({
      kind: "invalid-type",
      path: "artboards[0].name",
    }),
    expect.objectContaining({
      kind: "invalid-type",
      path: "artboards[0].height",
    }),
    expect.objectContaining({
      kind: "invalid-type",
      path: "artboards[0].children",
    }),
    expect.objectContaining({
      kind: "unknown-field",
      path: "artboards[0].unknown",
    }),
  ]);
});

test("artboard は仕様の定義順で書き出される", () => {
  const written = Artboard.toJson({
    name: "screen",
    width: 375,
    height: 812,
    props: { gap: "md" },
    children: [],
  });

  expect(Object.keys(written)).toEqual([
    "name",
    "width",
    "height",
    "props",
    "children",
  ]);
});

test("children は空でも必須フィールドとして書き出される", () => {
  const written = Artboard.toJson({
    name: "screen",
    width: 375,
    height: 812,
    children: [],
  });

  expect(written).toEqual({
    name: "screen",
    width: 375,
    height: 812,
    children: [],
  });
});

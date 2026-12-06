import { expect, test } from "vitest";
import { Json } from "@/utils/Json";
import { Result } from "@/utils/Result";
import { recordCursor } from "./Json.setup";

test("期待と違う型の値は位置つきで報告される", () => {
  expect(
    Json.errorsOf(Json.string(Json.create(16, "artboards[0].name"))),
  ).toEqual([
    {
      kind: "invalid-type",
      path: "artboards[0].name",
      message: "expected string but got number",
    },
  ]);
});

test("null は型が違う値として報告される", () => {
  expect(Json.errorsOf(Json.number(Json.create(null, "width")))).toEqual([
    {
      kind: "invalid-type",
      path: "width",
      message: "expected number but got null",
    },
  ]);
});

test("配列をオブジェクトとして読もうとすると型が違う値として報告される", () => {
  expect(Json.errorsOf(Json.record(Json.create([], "tokens")))).toEqual([
    {
      kind: "invalid-type",
      path: "tokens",
      message: "expected object but got array",
    },
  ]);
});

test("必須フィールドが無いと欠落として報告される", () => {
  const record = recordCursor({}, "artboards[0]");

  expect(Json.errorsOf(Json.required(record, "name", Json.string))).toEqual([
    {
      kind: "missing-field",
      path: "artboards[0].name",
      message: '"name" is required',
    },
  ]);
});

test("任意フィールドに null が書かれていると不在ではなく型違いとして報告される", () => {
  const record = recordCursor({ props: null }, "artboards[0]");

  expect(Json.errorsOf(Json.optional(record, "props", Json.string))).toEqual([
    {
      kind: "invalid-type",
      path: "artboards[0].props",
      message: "expected string but got null",
    },
  ]);
});

test("知らないフィールドは未知のフィールドとして報告される", () => {
  const record = recordCursor({ name: "screen", zoom: 1.5 });

  expect(
    Json.errorsOf(Json.knownFields(Result.ok("ok"), record, ["name"])),
  ).toEqual([
    { kind: "unknown-field", path: "zoom", message: 'unknown field "zoom"' },
  ]);
});

test("プロトタイプ由来のキーはフィールドとして存在しない扱いになる", () => {
  const record = recordCursor({});

  expect(Json.errorsOf(Json.required(record, "toString", Json.string))).toEqual(
    [
      {
        kind: "missing-field",
        path: "toString",
        message: '"toString" is required',
      },
    ],
  );
});

test("複数の値をまとめるとき失敗した分のエラーがすべて集まる", () => {
  const combined = Json.combine2(
    Json.string(Json.create(1, "a")),
    Json.string(Json.create(2, "b")),
    (a, b) => `${a}${b}`,
  );

  expect(Json.errorsOf(combined).map((error) => error.path)).toEqual([
    "a",
    "b",
  ]);
});

test("辞書の中の複数の不正はまとめて報告される", () => {
  const decoded = Json.mapOf(
    Json.create({ sm: "8", md: "16" }, "spacing"),
    Json.number,
  );

  expect(Json.errorsOf(decoded).map((error) => error.path)).toEqual([
    "spacing.sm",
    "spacing.md",
  ]);
});

test("配列の中の複数の不正は位置つきでまとめて報告される", () => {
  const decoded = Json.arrayOf(Json.create([1, 2], "names"), Json.string);

  expect(Json.errorsOf(decoded).map((error) => error.path)).toEqual([
    "names[0]",
    "names[1]",
  ]);
});

test("値の位置は入れ子をたどった形で示される", () => {
  const decoded = Json.mapOf(
    Json.create({ card: { title: 1 } }, "components"),
    (cursor) => Json.mapOf(cursor, Json.string),
  );

  expect(Json.errorsOf(decoded).map((error) => error.path)).toEqual([
    "components.card.title",
  ]);
});

test("配列・null・文字列は読み込んだ直後のオブジェクトとして判定されない", () => {
  expect([[], null, "card"].map((value) => Json.isRecord(value))).toEqual([
    false,
    false,
    false,
  ]);
});

import { expect, test } from "vitest";
import { Json } from "@/utils/Json";
import { Option } from "@/utils/Option";
import { Result } from "@/utils/Result";
import { recordCursor } from "./Json.setup";

test("文字列を期待する位置に文字列があるとその値が取り出せる", () => {
  expect(Result.unwrap(Json.string(Json.create("hello", "name")))).toBe(
    "hello",
  );
});

test("数値を期待する位置に数値があるとその値が取り出せる", () => {
  expect(Result.unwrap(Json.number(Json.create(16, "width")))).toBe(16);
});

test("必須フィールドが存在するとその値がデコードされる", () => {
  const record = recordCursor({ name: "screen" });

  expect(Result.unwrap(Json.required(record, "name", Json.string))).toBe(
    "screen",
  );
});

test("任意フィールドが存在しないと値を持たない", () => {
  const record = recordCursor({});

  expect(
    Option.isSome(Result.unwrap(Json.optional(record, "props", Json.string))),
  ).toBe(false);
});

test("任意フィールドが存在するとデコードした値を持つ", () => {
  const record = recordCursor({ props: "primary" });

  expect(Result.unwrap(Json.optional(record, "props", Json.string))).toEqual(
    Option.some("primary"),
  );
});

test("辞書は値ごとにデコードされて名前が保たれる", () => {
  const decoded = Json.mapOf(
    Json.create({ sm: 8, md: 16 }, "spacing"),
    Json.number,
  );

  expect(Result.unwrap(decoded)).toEqual({ sm: 8, md: 16 });
});

test("配列は要素ごとにデコードされて順序が保たれる", () => {
  const decoded = Json.arrayOf(Json.create(["a", "b"], "names"), Json.string);

  expect(Result.unwrap(decoded)).toEqual(["a", "b"]);
});

test("知っているフィールドだけのオブジェクトはそのまま通る", () => {
  const record = recordCursor({ name: "screen" });
  const decoded = Json.knownFields(Result.ok("ok"), record, ["name"]);

  expect(Result.unwrap(decoded)).toBe("ok");
});

test("辞書は名前の昇順で書き出される", () => {
  const written = Json.sortedMap({ md: 16, xs: 4, lg: 24 }, (value) => value);

  expect(Object.keys(written)).toEqual(["lg", "md", "xs"]);
});

test("未設定の値はフィールドとして現れない", () => {
  expect(Json.definedField("spread", undefined)).toEqual({});
});

test("設定された値はフィールドとして現れる", () => {
  expect(Json.definedField("spread", 4)).toEqual({ spread: 4 });
});

test("空のオブジェクトはフィールドとして現れない", () => {
  expect(Json.nonEmptyField("props", {})).toEqual({});
});

test("空の配列はフィールドとして現れない", () => {
  expect(Json.nonEmptyField("children", [])).toEqual({});
});

test("未設定の値はキーごとフィールドとして現れない", () => {
  expect(Json.nonEmptyField("props", undefined)).toStrictEqual({});
});

test("中身のある値はフィールドとして現れる", () => {
  expect(Json.nonEmptyField("props", { gap: "md" })).toEqual({
    props: { gap: "md" },
  });
});

test("配列の要素の位置は、配列の位置に添字を角括弧で続けて綴る", () => {
  expect(Json.elementPath("artboards", 2)).toBe("artboards[2]");
});

test("オブジェクトは読み込んだ直後のオブジェクトとして判定される", () => {
  expect(Json.isRecord({ gap: "md" })).toBe(true);
});

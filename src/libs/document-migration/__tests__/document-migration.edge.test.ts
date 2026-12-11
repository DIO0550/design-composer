import { expect, test } from "vitest";
import type { JsonRecord } from "@/utils/Json";
import { Result } from "@/utils/Result";
import {
  DocumentMigration,
  DocumentMigrationError,
  type MigrationSteps,
} from "../index";

function setupFailingSteps(): MigrationSteps {
  return { 0: () => Result.err("tokens が読めない形になっている") };
}

test("major がアプリより大きいファイルは unsupported-format-version になる", () => {
  const document: JsonRecord = { formatVersion: "2.0" };

  expect(DocumentMigration.toCurrent(document)).toEqual(
    Result.err({
      kind: "unsupported-format-version",
      fileVersion: { major: 2, minor: 0 },
      appVersion: { major: 1, minor: 1 },
    }),
  );
});

test("major が一致し minor がアプリより大きいファイルは unsupported-format-version になる", () => {
  const document: JsonRecord = { formatVersion: "1.5" };

  expect(DocumentMigration.toCurrent(document)).toEqual(
    Result.err({
      kind: "unsupported-format-version",
      fileVersion: { major: 1, minor: 5 },
      appVersion: { major: 1, minor: 1 },
    }),
  );
});

test("新しすぎるファイルのメッセージはアプリの更新を促す", () => {
  const result = DocumentMigration.toCurrent({ formatVersion: "2.0" });

  expect(
    Result.isOk(result) ? "" : DocumentMigrationError.message(result.error),
  ).toContain("update the app");
});

test("変換すべき major のステップが無いと missing-migration-step になる", () => {
  const document: JsonRecord = { formatVersion: "0.9" };

  expect(DocumentMigration.toCurrent(document)).toEqual(
    Result.err({ kind: "missing-migration-step", fromMajor: 0 }),
  );
});

test("ステップが失敗すると理由を持つ migration-step-failed になる", () => {
  const document: JsonRecord = { formatVersion: "0.9" };

  expect(DocumentMigration.toCurrent(document, setupFailingSteps())).toEqual(
    Result.err({
      kind: "migration-step-failed",
      fromMajor: 0,
      reason: "tokens が読めない形になっている",
    }),
  );
});

test("formatVersion が major.minor 形式でない入力はそのまま通る", () => {
  const document: JsonRecord = { formatVersion: "1" };

  expect(DocumentMigration.toCurrent(document)).toEqual(Result.ok(document));
});

test("オブジェクトでない入力はそのまま通る", () => {
  expect(DocumentMigration.toCurrent([])).toEqual(Result.ok([]));
});

test("null はマイグレーションでそのまま通る", () => {
  expect(DocumentMigration.toCurrent(null)).toEqual(Result.ok(null));
});

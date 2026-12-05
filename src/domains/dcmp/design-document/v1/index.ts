import { Artboard } from "@/domains/dcmp/artboard";
import { ComponentSet } from "@/domains/dcmp/component";
import {
  FormatVersion,
  type FormatVersionOf,
} from "@/domains/dcmp/format-version";
import { TokenSet } from "@/domains/dcmp/token";
import {
  Json,
  type JsonCursor,
  type JsonDecoded,
  type JsonObject,
} from "@/utils/Json";
import { Result } from "@/utils/Result";

/** この版が JSON 上で持つトップレベルフィールド(docs/01-file-format.md)。 */
const DocumentFields = [
  "formatVersion",
  "tokens",
  "components",
  "artboards",
] as const;

/** この版の major。型にもデコードの検証にもこの1箇所から与える。 */
const Major = 1;

/**
 * major 1 の仕様で書かれたドキュメント(docs/01-file-format.md)。
 *
 * `formatVersion` の major が型に固定されているので、この型の値は 1 以外の major を名乗
 * れない（中身の形と名乗る版が食い違う状態を作れない）。minor は後方互換な追加なので幅
 * を持つ（1.0 のファイルも 1.3 のファイルもこの形）。
 */
export type DesignDocumentV1 = Readonly<{
  formatVersion: FormatVersionOf<typeof Major>;
  tokens: TokenSet;
  components: ComponentSet;
  artboards: readonly Artboard[];
}>;

export const DesignDocumentV1 = {
  /**
   * JSON のデータモデルからこの版のドキュメントを組み立てる。検証するのは形（必須フィー
   * ルド・型・未知フィールド）だけで、スキーマ検証は `DesignDocument.collectErrors` の
   * 担当。
   *
   * `formatVersion` はこの版の major を名乗っているかまで見る（違う major のテキストを
   * この型の値にしないための境界）。互換性判定とマイグレーション自体はデコードより前に
   * `libs/document-migration` が済ませている。
   *
   * @param cursor ファイルから読んだ JSON の値と、その位置
   * @returns 読めたドキュメント。オブジェクトでなければ `invalid-type` の `err`。そうで
   *   なければトップレベルのフィールドの欠落（`missing-field`）・各フィールドの中身の失敗・
   *   major 1 以外の `formatVersion`（`invalid-type`）・トップレベルの知らないフィールド
   *   （`unknown-field`）を、最初の 1 件で打ち切らずすべて並べた `err`
   */
  fromJson(cursor: JsonCursor): JsonDecoded<DesignDocumentV1> {
    return Result.flatMap(Json.record(cursor), (record) =>
      Json.knownFields(
        Json.combine4(
          [
            Json.required(record, "formatVersion", (version) =>
              FormatVersion.fromJsonOf(version, Major),
            ),
            Json.required(record, "tokens", TokenSet.fromJson),
            Json.required(record, "components", ComponentSet.fromJson),
            Json.required(record, "artboards", (artboards) =>
              Json.arrayOf(artboards, Artboard.fromJson),
            ),
          ],
          ([formatVersion, tokens, components, artboards]) => ({
            formatVersion,
            tokens,
            components,
            artboards,
          }),
        ),
        record,
        DocumentFields,
      ),
    );
  },

  /**
   * この版のドキュメントを JSON のデータモデルへ落とす。
   * 明示的に設定された値だけを書き、スキーマのデフォルト値は書かない
   * （ドキュメントはそもそも明示的な props しか保持しない）。
   *
   * @param document 書き出すドキュメント
   * @returns 4 つのトップレベルフィールドを持つオブジェクト。`formatVersion` は
   *   `"major.minor"` の文字列で、ドキュメントが名乗る版のまま書く
   */
  toJson(document: DesignDocumentV1): JsonObject {
    return {
      formatVersion: FormatVersion.format(document.formatVersion),
      tokens: TokenSet.toJson(document.tokens),
      components: ComponentSet.toJson(document.components),
      artboards: document.artboards.map(Artboard.toJson),
    };
  },
} as const;

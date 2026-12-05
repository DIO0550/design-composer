import { Px } from "@/domains/unit/px";
import type { Brand } from "@/types/Brand";
import type { ValueOf } from "@/types/ValueOf";
import {
  Json,
  type JsonCursor,
  type JsonDecoded,
  type JsonObject,
} from "@/utils/Json";
import { NumberEx } from "@/utils/NumberEx";
import { Option } from "@/utils/Option";
import { Result } from "@/utils/Result";
import { ColorToken } from "../color";

/*
 * ぼかしを他の値域付きの型と別物にするための目印。`unique symbol` は宣言した場所
 * ごとに別の型になるので、書体のサイズ等と取り違えても型で弾ける
 * （`src/types/Brand.ts`）。値は持たないので実行時には何も残らない。
 */
declare const BlurBrand: unique symbol;

/**
 * 影のトークン（docs/04-tokens.md「shadows」）。`spread` だけ省略できる。
 *
 * 値域を課すのは編集で受け取る側（`ShadowFieldEdit`）。
 */
export type ShadowToken = Readonly<{
  x: number;
  y: number;
  blur: number;
  spread?: number;
  color: ColorToken;
}>;

/**
 * ぼかしの大きさ（docs/04-tokens.md「shadows」の `blur`）。単位は px。
 */
export type Blur = Brand<number, typeof BlurBrand>;

export const Blur = {
  /**
   * @param value ぼかしにしたい数値
   * @returns 有限で 0 以上のときだけ some。CSS の blur-radius はマイナスを取れない
   */
  create(value: number): Option<Blur> {
    return NumberEx.isFiniteNonNegative(value)
      ? Option.some(value as Blur)
      : Option.none;
  },
} as const;

/**
 * 影が持つフィールドを名前で指すための対応表(docs/04-tokens.md「shadows」)。
 * `ShadowField` はここから導出し、フィールドを二重管理しない。
 *
 * `satisfies` が見るのは**キーの過不足と綴り**だけで、キーに割り当てた値がずれてもここでは
 * 落ちない。並びが要るときは `ShadowToken.fields` を使い、`Object.values` をそこ 1 箇所に
 * 閉じる。
 */
export const ShadowFields = {
  X: "x",
  Y: "y",
  Blur: "blur",
  Spread: "spread",
  Color: "color",
} as const satisfies Readonly<
  Record<Capitalize<keyof Required<ShadowToken>>, keyof Required<ShadowToken>>
>;

/** 影が持つフィールドの名前。 */
export type ShadowField = ValueOf<typeof ShadowFields>;

/**
 * 影の1フィールドの書き換え。
 * フィールドごとに値の型が違うので直和にして、「x に hex」「color に数値」を
 * 型で表現できなくする。
 *
 * ずれと広がりはマイナスが正当なので素の `number` のまま。
 */
export type ShadowFieldEdit =
  | Readonly<{ field: "x" | "y" | "spread"; value: number }>
  | Readonly<{ field: "blur"; value: Blur }>
  | Readonly<{ field: "color"; value: ColorToken }>;

/** 数値で受け取る影のフィールド。`color` だけは hex なので外れる。 */
export type ShadowNumberField = Exclude<ShadowField, "color">;

export const ShadowFieldEdit = {
  /**
   * 数値のフィールドの書き換えを作る。
   *
   * @param field 書き換えるフィールド
   * @param value 入力欄から数値として読めた値
   * @returns そのフィールドの値域を満たすときだけ some。ずれと広がりは有限であればよい
   */
  createNumeric(
    field: ShadowNumberField,
    value: number,
  ): Option<ShadowFieldEdit> {
    switch (field) {
      case "blur":
        return Option.map(Blur.create(value), (blur) => ({
          field,
          value: blur,
        }));
      case "x":
      case "y":
      case "spread":
        return Number.isFinite(value)
          ? Option.some({ field, value })
          : Option.none;
    }
  },
} as const;

/** `box-shadow` に渡せる値。`x y blur spread color` の順に並ぶ。 */
export type BoxShadowValue = `${Px} ${Px} ${Px} ${Px} ${string}`;

/** 影の値の読み書き・`box-shadow` への展開と、JSON 表現との相互変換。 */
export const ShadowToken = {
  /**
   * 影が持つフィールドの一覧。
   *
   * @returns `ShadowFields` に書いた順のフィールド
   */
  fields(): readonly ShadowField[] {
    return Object.values(ShadowFields);
  },

  /**
   * 影の広がり。省略された spread は 0 とみなす(docs/04-tokens.md)。
   *
   * @param shadow 広がりを読む影
   * @returns 書かれた広がり。省略されていれば 0
   */
  spreadOf(shadow: ShadowToken): number {
    return shadow.spread ?? 0;
  },

  /**
   * 値を正規形へ倒す。影が正規形を持つのは中の生 hex だけ(docs/04-tokens.md「shadows」
   * の `color`)。
   *
   * `spread` の 0 は省略へ倒さない。
   *
   * 保存形式の規則なので、書き込みの境界(`Token.normalized`)からだけ通す。
   *
   * @param shadow 倒す元の影
   * @returns 色だけを `ColorToken.normalize` で倒したもの。ずれ・ぼかし・広がりは変わらない
   */
  normalized(shadow: ShadowToken): ShadowToken {
    return { ...shadow, color: ColorToken.normalize(shadow.color) };
  },

  /**
   * 1フィールドだけ差し替えた影を返す。
   *
   * 正規化はここでは通さない。保存形式の規則は書き込みの境界が持つ
   * (`Token.normalized`)ので、ここで通すと同じ正規化が経路上で二重に走る。
   *
   * 値域の検査もここには無い。ぼかしの値が `Blur` なので、マイナスのぼかしは
   * そもそも組み立てられない(ずれと広がりはマイナスが正当なので素の `number`)。
   *
   * @param shadow 差し替える前の影
   * @param edit 差し替えるフィールドと、その値
   * @returns `edit` のフィールドだけが入れ替わった影。省略されていた spread も書き換えれば
   *   持つようになる
   */
  withField(shadow: ShadowToken, edit: ShadowFieldEdit): ShadowToken {
    switch (edit.field) {
      case "x":
        return { ...shadow, x: edit.value };
      case "y":
        return { ...shadow, y: edit.value };
      case "blur":
        return { ...shadow, blur: edit.value };
      case "spread":
        return { ...shadow, spread: edit.value };
      case "color":
        return { ...shadow, color: edit.value };
    }
  },

  /**
   * `box-shadow` に渡す値へ展開する。
   *
   * @param shadow 展開する影
   * @returns `x y blur spread color` の並び。長さは px を付け、省略された spread は `0px`、
   *   色は正規化せず持っている綴りのまま
   */
  cssValue(shadow: ShadowToken): BoxShadowValue {
    return `${Px.create(shadow.x)} ${Px.create(shadow.y)} ${Px.create(shadow.blur)} ${Px.create(
      ShadowToken.spreadOf(shadow),
    )} ${shadow.color}`;
  },

  /**
   * JSON 上の影のオブジェクトを読む。
   *
   * @param cursor 影の値と、その位置
   * @returns 読んだ影。色は `ColorToken.fromJson` で倒し、数値の範囲（負のぼかしなど）は
   *   見ない。オブジェクトでなければ `invalid-type`、spread 以外のフィールドが無ければ
   *   `missing-field`、値の型が違えば `invalid-type`、知らないフィールドがあれば
   *   `unknown-field` で、1 件で打ち切らずすべて集めた `err`
   */
  fromJson(cursor: JsonCursor): JsonDecoded<ShadowToken> {
    return Result.flatMap(Json.record(cursor), (record) =>
      Json.knownFields(
        Json.combine5(
          [
            Json.required(record, "x", Json.number),
            Json.required(record, "y", Json.number),
            Json.required(record, "blur", Json.number),
            Json.optional(record, "spread", Json.number),
            Json.required(record, "color", ColorToken.fromJson),
          ],
          /*
           * 読み込みでは書かれている表現をそのまま保つ（`"spread": 0` を
           * 省略へ倒さない）。倒すと、開いて別のトークンを直しただけで
           * 触っていない影の書き出しが変わる。色は `ColorToken.fromJson` が
           * 読んだ時点で小文字へ倒している。
           */
          ([x, y, blur, spread, color]) => ({
            x,
            y,
            blur,
            ...(Option.isSome(spread) ? { spread: spread.value } : {}),
            color,
          }),
        ),
        record,
        ShadowToken.fields(),
      ),
    );
  },

  /**
   * 省略された spread は書き戻さない(既定値の書き出しを避ける)。
   *
   * @param shadow 書き出す影
   * @returns x / y / blur / spread / color の順の JSON オブジェクト。spread は書かれていれば
   *   0 でも書き、色は `ColorToken.toJson` で正規形へ倒す
   */
  toJson(shadow: ShadowToken): JsonObject {
    return {
      x: shadow.x,
      y: shadow.y,
      blur: shadow.blur,
      ...Json.definedField("spread", shadow.spread),
      color: ColorToken.toJson(shadow.color),
    };
  },
} as const;

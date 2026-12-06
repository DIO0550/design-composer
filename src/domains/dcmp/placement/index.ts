import type { AxisResize } from "@/domains/dcmp/axis-length";
import { Constraint } from "@/domains/dcmp/constraint";
import { CssDeclaration } from "@/domains/dcmp/css-declaration";
import { PropEdit, type Props } from "@/domains/dcmp/node";
import { Axes, type Axis } from "@/domains/unit/axis";
import { Offset } from "@/domains/unit/offset";
import { Px } from "@/domains/unit/px";
import type { NonEmptyArray } from "@/types/NonEmptyArray";
import type { ValueOf } from "@/types/ValueOf";
import { Option } from "@/utils/Option";

/**
 * その軸の座標を持つ prop 名（docs/03「配置の指定」）。
 * 綴りを知っているのがこのモジュールだけ、という状態を軸で引く側にも広げるための表。
 */
const OffsetProps = {
  width: "x",
  height: "y",
} as const satisfies Readonly<Record<Axis, keyof AbsolutePlacement>>;

/** 配置の指定を持つ prop の名前（docs/03「配置の指定」）。 */
type PlacementPropName =
  | "placement"
  | ValueOf<typeof OffsetProps>
  | ReturnType<typeof Constraint.prop>;

/**
 * 配置の指定を持つ 5 prop の名前（docs/03「配置の指定」）。
 * `PropEdit.clear` が空でない並びを求めるので、先頭を固定した形で持つ。
 */
const PlacementPropNames: NonEmptyArray<PlacementPropName> = [
  "placement",
  ...Object.values(OffsetProps),
  ...Object.values(Axes).map(Constraint.prop),
];

/**
 * フローから外れ、親からの相対座標で置かれる配置。
 * 座標を動かす操作はこの枝でしか意味を持たないので、枝そのものを型として公開する。
 */
export type AbsolutePlacement = Readonly<{
  mode: "absolute";
  x: number;
  y: number;
}>;

/**
 * 親の中でのノードの置かれ方
 * (docs/03「配置の指定」)。
 * 座標を持つのは `absolute` のときだけであることを構造で表す。
 *
 * 指しているのは `.dcmp` のノードが親の中でどう置かれるかで、インスタンスを
 * 置いている最中(`InstancePlacementIndicator`)でも、解決値をラベルのどちら側へ
 * 添えるか(`ResolvedValuePlacement`)でもない。
 */
export type Placement = Readonly<{ mode: "flow" }> | AbsolutePlacement;

export const Placement = {
  /** 配置の指定を持つ 5 prop の名前（docs/03「配置の指定」）。 */
  PropNames: PlacementPropNames,

  /**
   * props から置かれ方を組み立てる。
   *
   * 決まらないのはスキーマ違反のときで、不正は `DesignDocument.collectErrors` が出す。出力は
   * `flow` と同じになる。
   *
   * @param props 配置を読み取る props(デフォルト解決済みでなくてよい)
   * @returns 置かれ方。`absolute` なのに座標が数値でない・知らないモードなど、置き場所を
   *   決められないときは `none`
   */
  fromProps(props: Props): Option<Placement> {
    const { placement, x, y } = props;
    if (placement === "flow") {
      return Option.some({ mode: "flow" });
    }
    const hasCoordinates = typeof x === "number" && typeof y === "number";
    const isAbsoluteWithCoordinates =
      placement === "absolute" && hasCoordinates;
    if (isAbsoluteWithCoordinates) {
      return Option.some({ mode: "absolute", x, y });
    }
    return Option.none;
  },

  /**
   * props から、座標で置かれるときの配置だけを取り出す。
   *
   * @param props 配置を読み取る props(デフォルト解決済みでなくてよい)
   * @returns 絶対配置ならその配置。フローと、置き場所が決まらないとき(`fromProps` が
   *   `none`)は `none`
   */
  absoluteFromProps(props: Props): Option<AbsolutePlacement> {
    return Option.flatMap(
      Placement.fromProps(props),
      (placement): Option<AbsolutePlacement> =>
        placement.mode === "absolute" ? Option.some(placement) : Option.none,
    );
  },

  /**
   * 座標だけを平面上の位置として取り出す。
   *
   * @param placement 座標を読む配置
   * @returns 親の回る前の左上から、親の向きで見た位置
   */
  offset(placement: AbsolutePlacement): Offset {
    return { x: placement.x, y: placement.y };
  },

  /**
   * 座標をずらした配置。
   *
   * @param placement ずらす前の配置
   * @param delta 動かす量。ドキュメント上の px（画面上の量なら倍率で割り戻してから渡す）
   * @returns 座標をずらした配置
   */
  moveBy(placement: AbsolutePlacement, delta: Offset): AbsolutePlacement {
    return {
      ...placement,
      x: Math.round(placement.x + delta.x),
      y: Math.round(placement.y + delta.y),
    };
  },

  /**
   * `from` から `to` へ動かすための移動量（`moveBy` の逆向き）。
   *
   * ドラッグ中の見た目を先に動かすのに使う。**丸めた行き先から逆算する**ので、
   * 丸めも込みでプレビューと画面上の位置が一致する（親を付け替える回に書かれる座標は
   * さらに原点のずれと向きの違いを含むが、見た目はここで決まる / `RepositionTarget`）。
   *
   * @param from 動かす前の配置
   * @param to 動かした後の配置
   * @returns ドキュメント上の px で表した移動量
   */
  delta(from: AbsolutePlacement, to: AbsolutePlacement): Offset {
    return Offset.delta(from, to);
  },

  /**
   * 親の軸方向の長さが変わったときに、追従した座標を書く編集
   * （docs/03「配置の指定」の追従の表のうち、位置の列）。
   *
   * @param placement 追従する子の今の配置
   * @param constraint その軸の追従の仕方
   * @param resize 親のその軸の長さの変化
   * @returns 座標を書き換える編集 1 件。追従しても位置が変わらないときは `none`
   */
  followPropEdit(
    placement: AbsolutePlacement,
    constraint: Constraint,
    resize: AxisResize,
  ): Option<PropEdit> {
    const prop = OffsetProps[resize.axis];
    const offset = placement[prop];
    const followed = Math.round(
      Constraint.offsetAfter(constraint, offset, resize),
    );
    return followed === offset
      ? Option.none
      : Option.some(PropEdit.set([prop], followed));
  },

  /**
   * その軸の座標だけを置き直す編集。
   *
   * リサイズで始点側の辺を掴んだ軸だけが動くので、動いていない軸の prop を巻き込まない
   * ために軸ごとに 1 件で返す。
   *
   * @param axis 置き直す軸
   * @param offset 置き直したあとの座標
   * @returns その軸の座標を設定する編集 1 件。座標は整数
   */
  positionPropEdit(axis: Axis, offset: number): PropEdit {
    return PropEdit.set([OffsetProps[axis]], Math.round(offset));
  },

  /**
   * 配置を props の編集へ戻す（`fromProps` の逆向きのうち、座標の 2 prop）。
   *
   * prop 名を知っているのがこのモジュールだけ、という状態を保つために編集の側もここが組み立
   * てる。
   *
   * @param placement 書き戻す配置
   * @returns 横と縦の座標を設定する編集 2 件
   */
  toPropEdits(placement: AbsolutePlacement): readonly PropEdit[] {
    return Object.values(OffsetProps).map((prop) =>
      PropEdit.set([prop], placement[prop]),
    );
  },

  /**
   * 配置の指定のうち書かれているものを、別のノードへ同じ値で書く編集（グループ化で、包む
   * ノードの配置を Box へ移すときなど）。
   *
   * @param props 写し元の props（デフォルト解決済みでないもの。書かれている prop だけを写す
   *   ため）
   * @returns 配置の 5 prop のうち `props` に書かれているものを、同じ値で設定する編集。1 件も
   *   書かれていなければ空
   */
  collectWrittenPropEdits(props: Props): readonly PropEdit[] {
    return PropEdit.collectWritten(props, PlacementPropNames);
  },

  /**
   * 絶対配置にする編集（`clearPropEdit` の対）。座標は `toPropEdits` で別に書く。
   *
   * @returns `placement` を `absolute` に設定する編集 1 件
   */
  absoluteModePropEdit(): PropEdit {
    return PropEdit.set(["placement"], "absolute");
  },

  /**
   * 配置の指定をすべて未設定へ戻す編集。戻したノードはフローで置かれる。
   *
   * @returns 配置の 5 prop を消去する編集 1 件
   */
  clearPropEdit(): PropEdit {
    return PropEdit.clear(PlacementPropNames);
  },

  /**
   * 絶対配置を CSS の宣言にする。
   *
   * フローの Box が出す `position: relative` は「子の基準になれる」という Box の性質なので
   * `BoxElement` が持つ。
   *
   * @param placement 宣言にする絶対配置
   * @returns `position` と座標の 3 件
   */
  declarations(placement: AbsolutePlacement): readonly CssDeclaration[] {
    return [
      CssDeclaration.create("position", "absolute"),
      CssDeclaration.create("left", Px.create(placement.x)),
      CssDeclaration.create("top", Px.create(placement.y)),
    ];
  },
} as const;

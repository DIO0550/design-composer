import type { IndexMove } from "@/types/IndexMove";
import { Option } from "@/utils/Option";

/** 落ちる先を示す線を、行のどちら側へ引くか。 */
export type DropSide = "before" | "after";

/**
 * 並べ替えのために掴んでから離すまでの状態（docs/06-ui.md「編集操作の一覧」の並べ替え）。
 *
 * 同じ行へ戻って離した場合は移動先が元の位置なので並べ替えが起きず、押した行が選ばれるだけ
 * になる。
 */
export type ReorderDrag =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "held"; fromIndex: number }>
  | Readonly<{ kind: "dragging"; fromIndex: number; toIndex: number }>;

/** 掴んでいない状態。 */
const Idle: ReorderDrag = { kind: "idle" };

export const ReorderDrag = {
  /**
   * 掴んでいない状態。始点であり、離した後・並びの外へ出た後に戻る先でもある（`NodeDrag` が
   * `release` の中で `create` へ戻すのと同じ形）。
   *
   * @returns 掴んでいない状態。毎回同じ値を返す
   */
  create(): ReorderDrag {
    return Idle;
  },

  /**
   * その位置の行を掴む。まだ動かしていないので落ちる先は無い。
   *
   * @param fromIndex 掴んだ行の並びの中での位置
   * @returns 掴んだ状態
   */
  grab(fromIndex: number): ReorderDrag {
    return { kind: "held", fromIndex };
  },

  /**
   * ポインタが並びの中の行へ入ったことを反映する。
   *
   * 掴んでいなければ何も起きない（ただのホバー）。掴んだ行そのものへ入り直した
   * ときも動かしていないことと同じなので、落ちる先を持たない状態へ戻す。
   *
   * @param drag 今の状態
   * @param index ポインタが入った行の位置
   * @returns 掴んでいれば落ちる先を更新した状態、掴んでいなければそのまま
   */
  enter(drag: ReorderDrag, index: number): ReorderDrag {
    if (drag.kind === "idle") {
      return drag;
    }
    return index === drag.fromIndex
      ? ReorderDrag.grab(drag.fromIndex)
      : { kind: "dragging", fromIndex: drag.fromIndex, toIndex: index };
  },

  /**
   * 離したときに起きる移動。
   *
   * 同じ `release` にすると、同じ綴りが同じ層で 2 つの意味を持つ（rules/naming.md「戻り値を
   * 名前に出す」）。
   *
   * @param drag 離す前の状態
   * @returns 動かしていたならその移動。掴んだだけ・掴んでいないなら `none`
   */
  releasedMove(drag: ReorderDrag): Option<IndexMove> {
    return drag.kind === "dragging"
      ? Option.some({ fromIndex: drag.fromIndex, toIndex: drag.toIndex })
      : Option.none;
  },

  /**
   * その位置の行が今掴まれているか。掴んでいる行を淡く見せるのに使う。
   *
   * 動かしている間も真。
   *
   * @param drag 今の状態
   * @param index 見たい行の位置
   * @returns 掴んでいる行なら true
   */
  isHeld(drag: ReorderDrag, index: number): boolean {
    return drag.kind !== "idle" && drag.fromIndex === index;
  },

  /**
   * その位置の行に落ちる先の線を引くなら、どちら側か。
   *
   * 前へ動かすと入った行の手前に、後ろへ動かすと入った行の後ろに落ちる
   * （`ArrayEx.moveWithin` が間を詰めるため）。
   *
   * 分けると `isDropTarget(drag, index) ? dropSide(drag) : none` を各消費側が書くことになる
   * （rules/coding.md「同じ処理が2箇所に現れたら共通化する」）。
   *
   * @param drag 今の状態
   * @param index 見たい行の位置
   * @returns その行が落ちる先ならどちら側か。落ちる先でなければ `none`
   */
  dropSideAt(drag: ReorderDrag, index: number): Option<DropSide> {
    const isNotDropTarget = drag.kind !== "dragging" || drag.toIndex !== index;
    if (isNotDropTarget) {
      return Option.none;
    }
    return Option.some(drag.toIndex < drag.fromIndex ? "before" : "after");
  },
} as const;

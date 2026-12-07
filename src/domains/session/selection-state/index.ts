import type { TwoOrMoreArray } from "@/types/TwoOrMoreArray";
import { ArrayEx } from "@/utils/ArrayEx";
import { Option } from "@/utils/Option";

/**
 * エディタ画面で今どれが選ばれているか（docs/06-ui.md「選択」）。
 */
export type SelectionState =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "single"; name: string }>
  | Readonly<{
      kind: "multiple";
      names: TwoOrMoreArray<string>;
    }>;

export const SelectionState = {
  /** 何も選んでいない状態。 */
  None: { kind: "none" } as const satisfies SelectionState,

  /**
   * 選ばれている名前の並びから状態を作る。
   *
   * 外から `multiple` を直接組み立てるとこの分岐を通らずに 1 件の `multiple` が作れてしまう。
   *
   * @param names 選ばれているものの名前。同じ名前は最初に現れた位置に 1 つだけ残し、並びは
   *   そのまま保つ
   * @returns 重複を畳んだ件数が 0 件なら未選択、1 件なら単一選択、2 件以上なら複数選択
   */
  create(names: readonly string[]): SelectionState {
    const distinctNames = ArrayEx.distinct(names);
    if (distinctNames.length === 0) {
      return SelectionState.None;
    }
    const [first, second, ...rest] = distinctNames;
    if (distinctNames.length === 1) {
      return { kind: "single", name: first };
    }
    return { kind: "multiple", names: [first, second, ...rest] };
  },

  /**
   * 名前 1 つから選択を作る。`singleName` の逆向き。
   *
   * @param name 選ばれた 1 つの名前。選べるものが無ければ `none`
   * @returns 名前があれば単一選択、無ければ未選択
   */
  fromName(name: Option<string>): SelectionState {
    return SelectionState.create(Option.isSome(name) ? [name.value] : []);
  },

  /**
   * 1 つだけ選ばれているときの、その名前。
   *
   * 単一選択を前提とする操作はすべてこれを通す。複数選択で `none` を返すことで、「複数選ん
   * でいる間は単一前提の操作が成立しない」が分岐ではなくこの 1 つの関数で決まる。
   *
   * @param selection 名前の出どころになる選択
   * @returns 単一選択ならその名前。未選択と複数選択では `none`
   */
  singleName(selection: SelectionState): Option<string> {
    return selection.kind === "single"
      ? Option.some(selection.name)
      : Option.none;
  },

  /**
   * 2 つ以上選ばれているときの、その件数。`singleName` の対。
   *
   * @param selection 件数の出どころになる選択
   * @returns 複数選択なら選ばれている件数。未選択と単一選択では `none`
   */
  multipleCount(selection: SelectionState): Option<number> {
    return selection.kind === "multiple"
      ? Option.some(SelectionState.count(selection))
      : Option.none;
  },

  /**
   * 選ばれているものの名前すべて。
   *
   * @param selection 名前の出どころになる選択
   * @returns 選ばれている名前の並び。未選択なら空
   */
  names(selection: SelectionState): readonly string[] {
    switch (selection.kind) {
      case "none":
        return [];
      case "single":
        return [selection.name];
      case "multiple":
        return selection.names;
    }
  },

  /**
   * 選ばれている件数。
   *
   * @param selection 数える選択
   * @returns `names` の件数。何も選んでいなければ 0
   */
  count(selection: SelectionState): number {
    return SelectionState.names(selection).length;
  },

  /**
   * その名前が選ばれているか。
   *
   * @param selection 探す選択
   * @param name 探す名前（単一名前空間の名前）
   * @returns 選ばれている名前のどれかと一致すれば `true`。何も選んでいなければ `false`
   */
  includes(selection: SelectionState, name: string): boolean {
    return SelectionState.names(selection).includes(name);
  },
} as const;

import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import type { NonEmptyArray } from "@/types/NonEmptyArray";
import { Option } from "@/utils/Option";
import { EditHistory } from "../index";
import { documentOfWidth } from "./setup";

const InitialWidth = 375;
type HistoryAction = "undo" | "redo" | NonEmptyArray<number>;

const Width = fc.constantFrom(InitialWidth, 414, 768);
const WidthChanges = fc
  .tuple(Width, fc.array(Width, { maxLength: 3 }))
  .map(([first, rest]) => [first, ...rest] as const);
const EditSequences = fc.array(
  fc.oneof(WidthChanges, fc.constantFrom("undo", "redo")),
  { minLength: 6, maxLength: 24 },
);

const HistoryCases: readonly (readonly HistoryAction[])[] = [
  [[414], "undo", [375, 375], "redo"],
  [[414], "undo", [375, 768, 375], "redo"],
  ...fc.sample(EditSequences, { seed: 1637, numRuns: 64 }),
];

type WidthTimeline = Readonly<{ widths: readonly number[]; cursor: number }>;

/**
 * ひとまとまりの編集が確定した時点の幅を時系列に並べ、取り消しとやり直しは位置だけを変える。
 *
 * @param timeline 操作前の時系列と現在位置
 * @param action 移動方向または編集途中も含む幅の列
 * @returns 操作後の時系列と現在位置
 */
function nextTimeline(
  timeline: WidthTimeline,
  action: HistoryAction,
): WidthTimeline {
  const { widths, cursor } = timeline;
  if (action === "undo") {
    return { widths, cursor: Math.max(0, cursor - 1) };
  }
  if (action === "redo") {
    return { widths, cursor: Math.min(widths.length - 1, cursor + 1) };
  }

  const start = widths[cursor];
  if (action.every((width) => width === start)) {
    return timeline;
  }
  const retained = widths.slice(0, cursor + 1);
  const finalWidth = action[action.length - 1];
  if (finalWidth === start) {
    return { widths: retained, cursor };
  }
  return { widths: [...retained, finalWidth], cursor: cursor + 1 };
}

/**
 * 取り消し・やり直しまたはひとまとまりの編集を履歴に反映する。
 *
 * @param history 操作前の履歴
 * @param action 移動方向または編集途中も含む幅の列
 * @returns 操作後の履歴。移動先がなければ元の履歴
 */
function applyHistoryAction(
  history: EditHistory,
  action: HistoryAction,
): EditHistory {
  if (typeof action === "string") {
    return Option.unwrapOr(EditHistory[action](history), history);
  }
  const [first, ...rest] = action;
  return rest.reduce(
    (current, width) => EditHistory.amend(current, documentOfWidth(width)),
    EditHistory.record(history, documentOfWidth(first)),
  );
}

/**
 * 移動先の版を幅で区別する。
 *
 * @param destination 取り消しまたはやり直しの結果
 * @returns 移動先の幅。移動できないときは「なし」
 */
function destinationWidth(destination: Option<EditHistory>): number | "なし" {
  if (!Option.isSome(destination)) {
    return "なし";
  }
  return destination.value.present.artboards[0].width;
}

oracleProperty({
  id: "連続編集を取り消し・やり直しすると確定した版を順にたどれる",
  owns: ["src/features/editor/domains/edit-history/index.ts"],
  law: {
    statement:
      "最終的に幅が変わった編集だけを一度で戻せる。途中で一度でも幅が変わるとやり直し先は消える。",
    authority: "docs/06-ui.md「編集操作の一覧」undo / redo",
    limits:
      "アートボード 1 枚の幅の編集に限る。入力をひとまとまりに区切る UI は対象外。",
  },
  histories: HistoryCases.map((actions, index) => ({ actions, index })),
  label: ({ index }) => `操作列 ${index + 1}`,
  model: ({ actions }) => {
    // 途中の時系列をすべて複製せず、モデル内だけで直前の状態を引き継ぐ。
    let timeline: WidthTimeline = { widths: [InitialWidth], cursor: 0 };
    return actions.map((action) => {
      timeline = nextTimeline(timeline, action);
      const { widths, cursor } = timeline;
      return {
        present: widths[cursor],
        undo: widths[cursor - 1] ?? "なし",
        redo: widths[cursor + 1] ?? "なし",
      };
    });
  },
  driver: ({ actions }, observe) => {
    actions.reduce(
      (current, action, index) => {
        const next = applyHistoryAction(current, action);
        observe(`操作 ${index + 1}`, {
          present: next.present.artboards[0].width,
          undo: destinationWidth(EditHistory.undo(next)),
          redo: destinationWidth(EditHistory.redo(next)),
        });
        return next;
      },
      EditHistory.create(documentOfWidth(InitialWidth)),
    );
  },
  check: (_, trace, expected) =>
    differs(
      "各操作後の幅",
      "履歴の移動",
      trace.map(({ value }) => value),
      expected,
    ) ?? pass,
});

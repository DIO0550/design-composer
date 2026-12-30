import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { Result } from "@/utils/Result";
import { DesignDocument } from "../index";
import { documentWithSiblings } from "./sibling-setup";

type Move = Readonly<{ from: number; to: number }>;

const Sequences = fc.integer({ min: 3, max: 8 }).chain((count) => {
  const index = fc.nat(count - 1);
  return fc.record({
    count: fc.constant(count),
    moves: fc.array(fc.record({ from: index, to: index }), {
      minLength: 3,
      maxLength: 16,
    }),
  });
});
const Cases = [
  {
    count: 3,
    moves: [
      { from: 0, to: 2 },
      { from: 1, to: 1 },
      { from: 2, to: 0 },
    ],
  },
  ...fc.sample(Sequences, { seed: 1639, numRuns: 64 }),
];

/**
 * 移動先以外では、通過した区間の兄弟だけが一つずつ隣へずれる。
 *
 * @param names 移動前の並び
 * @param move 移動元と移動後の位置
 * @returns 各位置に来るレイヤーの名前
 */
function expectedOrder(
  names: readonly string[],
  move: Move,
): readonly string[] {
  const { from, to } = move;
  return names.map((name, index) => {
    if (index === to) {
      return names[from];
    }
    if (index < Math.min(from, to)) {
      return name;
    }
    if (index > Math.max(from, to)) {
      return name;
    }
    return names[index + Math.sign(to - from)];
  });
}

oracleProperty({
  id: "同じ親のレイヤーを続けて並べ替えても、毎回移動した一つを除く兄弟の相対順が保たれる",
  owns: ["src/domains/dcmp/design-document/index.ts"],
  law: {
    statement: "移動したレイヤーは指定位置に入り、他の兄弟は元の相対順を保つ。",
    authority: "docs/06-ui.md「編集操作の一覧」並べ替え",
    limits: "同じアートボード直下の Text を有効な位置に一つずつ移動する。",
  },
  histories: Cases.map(({ count, moves }, index) => ({
    names: Array.from({ length: count }, (_, i) => `label-${i}`),
    moves,
    index,
  })),
  label: ({ index }) => `操作列 ${index + 1}`,
  model: ({ names, moves }) => {
    // 各段階の予測に必要な直前の並びだけを引き継ぎ、操作列の先頭から計算し直さずに済ませる。
    let order: readonly string[] = names;
    return moves.map((move) => {
      order = expectedOrder(order, move);
      return order;
    });
  },
  driver: ({ names, moves }, observe) => {
    const labels = names.map((name) => ({ name, content: name }));
    moves.reduce((document, { from, to }, index) => {
      const next = Result.unwrap(
        DesignDocument.reorderNode(
          document,
          { parentName: "home", index: from },
          to,
        ),
      );
      observe(
        `操作 ${index + 1}（${from} → ${to}）`,
        next.artboards[0].children.map((child) => child.name),
      );
      return next;
    }, documentWithSiblings(labels));
  },
  check: (_, trace, expected) =>
    differs(
      "各操作後の並び",
      "兄弟レイヤーの移動",
      trace.map(({ value }) => value),
      expected,
    ) ?? pass,
});

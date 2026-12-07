import type { ReactElement } from "react";
import { Button, ButtonKinds, ButtonSizes } from "@/components/button";
import type { PropEdit } from "@/domains/dcmp/node";
import { DocumentSelection } from "@/domains/session/document-selection";
import type { EditContinuity } from "@/domains/session/edit-continuity";
import { SelectionControls } from "@/domains/session/prop-control";
import { Option } from "@/utils/Option";
import { GroupsBody } from "./groups-body";
import { type InstanceActions, InstanceBody } from "./instance-body";
import { SelectionTitle } from "./selection-title";

/*
 * 中身は部品ごとにサブフォルダへ分けてあり、ここに残すのは帯と本文の組み立てだけ。
 *
 * サブフォルダに `__tests__/` は置かない。テストは `PropertyPanel` を通した振る舞いを見
 * ており、部品ごとに割ると公開 API ではなく内部構造に対するテストになる。
 */

/** インスタンスの節から呼ぶ操作。呼び出し側が組み立てて渡す（定義側の doc を参照）。 */
export type { InstanceActions } from "./instance-body";

/** 束ねた行の綴りを、テストとストーリーが写さずに引けるようにする（定義側の doc を参照）。 */
export { ShorthandLabels } from "./shorthand-row";

/**
 * 帯に出す綴り。
 */
const SelectionLabels = {
  /**
   * 複数選んでいるときに帯へ出す綴り。UI 案に該当の画面が無いので最小の 1 行にする。
   *
   * @param count 選んでいるものの数
   * @returns 帯に出す 1 行
   */
  multiple: (count: number) => `${count} selected`,
} as const;

/**
 * 選択の種類ごとの本文。
 *
 * @returns 選択の種類に応じた本文
 */
function SelectionBody({
  controls,
  onEdit,
  instance,
}: Readonly<{
  controls: SelectionControls;
  onEdit: (edit: PropEdit, continuity: EditContinuity) => void;
  instance: InstanceActions;
}>): ReactElement | null {
  switch (controls.kind) {
    case "instance":
      return (
        <InstanceBody controls={controls} onEdit={onEdit} actions={instance} />
      );
    case "groups":
      return <GroupsBody sections={controls.sections} onEdit={onEdit} />;
    /*
     * 複数選んでいる間は編集欄を 1 つも出さない（docs/06-ui.md「選択」）。
     * 件数は帯が出すので、ここは本文を空にして「選択を解除」だけを残す。
     */
    case "multiple":
      return null;
  }
}

/**
 * 右ペインの帯に出す、いま選んでいるもの（UI 案 docs/Design Composer.html のインスペク
 * タの 44px の帯）。
 *
 * 帯そのもの（`PaneHeading`）は呼び出し側が置く（どのペインへ着せるかは 3 ペインの組み
 * 立ての判断で、この feature は持たない）。選んでいないときに中身だけを空にするのはその
 * ためで、帯ごと消すと選択のたびに本文の位置が帯のぶん動く。
 *
 * 複数選んでいるときに件数を出すのは、1 つの名前も種別も決まらないため（docs/06-ui.md「選
 * 択」。本文は編集欄を出さないので、ここが唯一の手がかりになる）。
 *
 * @returns 複数選択なら件数、1 つ選んでいれば名前と種別、何も選んでいなければ空
 */
function PropertyPanelTitle({
  selection,
}: Readonly<{ selection: DocumentSelection }>): ReactElement | null {
  const multipleCount = DocumentSelection.multipleCount(selection);

  if (Option.isSome(multipleCount)) {
    return (
      <h2 className="min-w-0 flex-1 truncate font-semibold text-gray-900 text-sm">
        {SelectionLabels.multiple(multipleCount.value)}
      </h2>
    );
  }

  const single = DocumentSelection.singleSelection(selection);
  return Option.isSome(single) ? (
    <SelectionTitle selection={single.value} />
  ) : null;
}

/**
 * 帯の下の本文。出すものは「凍結中」「選択あり」「選択なし」の 3 つ。
 *
 * 器（`PaneBody`）は帯と同じく呼び出し側が着せる。
 *
 * 見出しの選択名は残すので、何を選んでいたかは分かる。
 *
 * @returns 凍結中はその旨、選択があれば入力欄、無ければ選択を促す 1 行
 */
function PropertyPanelBody({
  selection,
  isFrozen,
  onEditProp,
  onClearSelection,
  instance,
}: Readonly<{
  selection: DocumentSelection;
  isFrozen: boolean;
  onEditProp: (edit: PropEdit, continuity: EditContinuity) => void;
  onClearSelection: () => void;
  instance: InstanceActions;
}>): ReactElement {
  if (isFrozen) {
    return <p className="text-[11px] text-gray-400">選択は凍結中</p>;
  }

  const controls = SelectionControls.forSelection(selection);
  if (!Option.isSome(controls)) {
    return <p className="text-gray-500 text-sm">選択されていません</p>;
  }

  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <SelectionBody
        controls={controls.value}
        onEdit={onEditProp}
        instance={instance}
      />
      <Button
        kind={ButtonKinds.Primary}
        size={ButtonSizes.Regular}
        onClick={onClearSelection}
      >
        選択を解除
      </Button>
    </div>
  );
}

/**
 * プロパティパネル（docs/06-ui.md「画面構成」。UI 案 docs/Design Composer.html のインスペ
 * クタ）。右ペインの帯に出す見出しと、その下の本文の 2 つに分かれる。
 *
 * 呼び出し側が帯と本文それぞれの器に入れる。
 *
 * 帯と本文は**呼び出し側が同じ 1 つの `selection` を両方へ渡す前提**で、帯は
 * `DocumentSelection.multipleCount`、本文は `SelectionControls.forSelection` を通す。どちらも
 * 「複数か」を `SelectionState.multipleCount` で決めるので、同じ選択なら食い違わない（別々の
 * 選択を渡せば「帯は件数なのに本文はインスタンスの編集欄」が作れるので、器を着せる側で 1 つ
 * の値を作って配る）。入力欄はスキーマ定数の走査だけで決まるため、ここには prop 名で分岐
 * するコードを置かない。
 */
export const PropertyPanel = {
  Title: PropertyPanelTitle,
  Body: PropertyPanelBody,
} as const;

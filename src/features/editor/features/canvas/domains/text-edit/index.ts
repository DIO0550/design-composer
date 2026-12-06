import { DesignDocument } from "@/domains/dcmp/design-document";
import { Node, type PrimitiveNode, PropEdit } from "@/domains/dcmp/node";
import type {
  PrimitiveType,
  TextSchema,
} from "@/domains/dcmp/primitive-schema";
import { ResolvedProps } from "@/domains/dcmp/resolved-props";
import { DocumentSelection } from "@/domains/session/document-selection";
import type { CanvasBounds } from "@/features/editor/features/canvas/domains/canvas-bounds";
import { Option } from "@/utils/Option";

/** その場で編集できる文言を持つのは Text だけ（docs/02-data-model.md の表）。 */
const TextType = "Text" satisfies PrimitiveType;

/** 書き換える prop。Text のスキーマが宣言している名前に限る。 */
const ContentProp = "content" satisfies keyof typeof TextSchema.props;

/**
 * キャンバス上でその場で編集できる文言（docs/06-ui.md「キャンバス直接操作」の
 * 「Text のインライン編集」）。
 */
export type EditableText = Readonly<{
  name: string;
  content: string;
}>;

/**
 * 設定されていない `content` にはスキーマの既定値が効いているため、
 * 既定を解決した後の文言を編集の初期値にする（空欄から書き始めることにならない）。
 *
 * @param node 文言を読む対象の Text ノード
 * @returns 既定を解決した後の文言
 */
function contentOf(node: PrimitiveNode): string {
  return String(ResolvedProps.resolve(TextType, node.props ?? {}).content);
}

/**
 * 選択中のものがインライン編集できる Text なら、その名前と今の文言。
 *
 * @param selection 選択とドキュメントの出どころになる対
 * @returns 名前と今の文言。未選択と、選択が Text でないときは `none`
 */
function forSelection(selection: DocumentSelection): Option<EditableText> {
  return Option.flatMap(DocumentSelection.singleName(selection), (name) => {
    const found = DesignDocument.findNode(selection.document, name);
    if (!Option.isSome(found)) {
      return Option.none;
    }
    const node = found.value;
    const isNotEditableText = !Node.isPrimitive(node) || node.type !== TextType;
    if (isNotEditableText) {
      return Option.none;
    }
    return Option.some({ name, content: contentOf(node) });
  });
}

export const EditableText = {
  /**
   * ダブルクリックされた位置にある、インライン編集できる Text。`names` は押された位置か
   * ら外へ辿ったノード名（キャンバスの選択と同じ読み方）。
   *
   * ダブルクリックは 1 階層ずつ内側へ掘る操作なので、選択が Text になるのは**掘りきったとき
   * **で、その次のダブルクリックがここで編集の開始になる（docs/06-ui.md「選択」）。
   *
   * artboard と部品インスタンスは対象にならない（文言を持つのは Text だけ）。インスタン
   * スの中身に見えている Text も、ドキュメントの木には無いため対象にならない。
   *
   * @param selection 選択とドキュメントの出どころになる対
   * @param names 押された位置から外へ辿ったノード名
   * @returns 編集できる Text。選択が Text でないとき、押された位置が選択中の
   *   Text から外れているときは `none`
   */
  at(
    selection: DocumentSelection,
    names: readonly string[],
  ): Option<EditableText> {
    return Option.flatMap(forSelection(selection), (text) =>
      names.includes(text.name) ? Option.some(text) : Option.none,
    );
  },
} as const;

/**
 * 編集中の Text（docs/06-ui.md「キャンバス直接操作」の「Text のインライン編集」）。
 *
 * 下書きは確定するまでドキュメントへ書かない。書きながら反映すると、
 * 取り消し（Escape）で戻すために編集前の文言を別に覚えておくことになる。
 *
 * 「どう見せるか」（入力欄なのか吹き出しなのか）は持たない。矩形を持つのは、
 * どこを編集しているかがブラウザの実測でしか決まらないためで、`NodeResize` が
 * 掴んだ位置を、`DropZone` が実測した矩形を持つのと同じ扱いにしている。
 */
export type TextEdit = Readonly<{
  draft: string;
  /** 編集している文言が描かれている矩形。 */
  bounds: CanvasBounds;
}>;

export const TextEdit = {
  /**
   * 今の文言を下書きの初期値にして編集を始める。
   *
   * @param text 編集する Text
   * @param bounds その文言が描かれている矩形
   * @returns 下書きが今の文言と同じ編集
   */
  create(text: EditableText, bounds: CanvasBounds): TextEdit {
    return { draft: text.content, bounds };
  },

  /**
   * 入力された文言で下書きを差し替える。矩形は編集の間変わらない。
   *
   * @param edit 今の編集
   * @param draft 入力欄に今ある文言
   * @returns 下書きだけを差し替えた編集
   */
  withDraft(edit: TextEdit, draft: string): TextEdit {
    return { ...edit, draft };
  },

  /**
   * 下書きを `content` への編集にする。
   *
   * 空の下書きを「未設定へ戻す」とは読まない（プロパティパネルの入力欄は `valueFrom` でそ
   * う読む）。パネルは既定値を別に見せる欄なので空欄に「未設定」の意味を持たせられるが、
   * キャンバスに映っているものはそのまま `content` で、空にする操作は「文言を空にした」。
   *
   * @param edit 確定する編集
   * @returns `content` を下書きへ設定する編集
   */
  toPropEdit(edit: TextEdit): PropEdit {
    return PropEdit.set([ContentProp], edit.draft);
  },
} as const;

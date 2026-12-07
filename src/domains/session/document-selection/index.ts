import type { Artboard } from "@/domains/dcmp/artboard";
import { DesignDocument } from "@/domains/dcmp/design-document";
import { Node } from "@/domains/dcmp/node";
import { Selection } from "@/domains/session/selection";
import { SelectionDig } from "@/domains/session/selection-dig";
import { SelectionState } from "@/domains/session/selection-state";
import type { UnderPointer } from "@/domains/session/under-pointer";
import type { TwoOrMoreArray } from "@/types/TwoOrMoreArray";
import { ArrayEx } from "@/utils/ArrayEx";
import { Option } from "@/utils/Option";

/**
 * ドキュメントと、その中で選ばれているものの対（docs/06-ui.md「選択」）。
 *
 * 選ばれているのは名前だけで、それが artboard なのかノードなのかは、どのドキュメントの中の
 * 名前かが決まって初めて引ける（選ばれうるのは artboard とその配下のノードだけ）。
 *
 * `Selection`（選んだ 1 つの正体）はドキュメントも件数も持たない別物で、トークン側の対は
 * `TokenSelection`。
 *
 * 名前がドキュメントに在ることは**検証しない**。生成時に弾くと編集画面の選択と対の答え
 * が食い違いうるので、不変条件は選択を書き換える側に 1 つだけ置く（ここは名前を引き直す
 * ので、在らない名前は行の強調にも `currentArtboard` にも出ない）。
 */
export type DocumentSelection = Readonly<{
  document: DesignDocument;
  selected: SelectionState;
}>;

export const DocumentSelection = {
  /**
   * ドキュメントと、その中で選ばれているものを対にする。
   *
   * @param document 選ばれている名前を引くドキュメント
   * @param selected 選ばれているもの。何も選んでいなければ `SelectionState.None`
   * @returns 2 つを対にした選択
   */
  create(
    document: DesignDocument,
    selected: SelectionState,
  ): DocumentSelection {
    return { document, selected };
  },

  /**
   * ドキュメントと、選ばれている名前の並びから対を作る。
   *
   * 並びから選択を組み立てる `SelectionState.create` を挟む手間をここで引き受ける。
   * 「未選択・単一・複数」の作り分けは `SelectionState.create` が決めるので、呼び出し側が
   * 状態を選ぶ必要はない。
   *
   * @param document 選ばれている名前を引くドキュメント
   * @param names 選ばれているものの名前（重複の扱いは `SelectionState.create`）。空なら未選択
   * @returns 2 つを対にした選択
   */
  fromNames(
    document: DesignDocument,
    names: readonly string[],
  ): DocumentSelection {
    return DocumentSelection.create(document, SelectionState.create(names));
  },

  /**
   * その名前が選ばれているか。
   *
   * 答えは選択だけで決まる（`SelectionState.includes`）が、対しか持っていない
   * 消費側（ツリーの行）がここから読めるように置く。
   *
   * @param selection 選択の出どころ
   * @param name 選ばれているかを知りたいものの名前
   * @returns 選択に含まれていれば真
   */
  isSelected(selection: DocumentSelection, name: string): boolean {
    return SelectionState.includes(selection.selected, name);
  },

  /**
   * 選ばれているものすべての名前。
   *
   * 答えは選択だけで決まる（`SelectionState.names`）が、対しか持っていない消費側
   * （キャンバスの枠。ツリーと違い選択は artboard をまたげる / docs/06-ui.md「選択」）
   * のために置く。
   *
   * @param selection 名前の出どころになる選択
   * @returns 選ばれている名前の並び。未選択なら空
   */
  names(selection: DocumentSelection): readonly string[] {
    return SelectionState.names(selection.selected);
  },

  /**
   * 2 つ以上選んでいるときの、その件数。
   *
   * `isSelected` と同じく答えは選択だけで決まる（`SelectionState.multipleCount`）が、
   * 対しか持っていない消費側（`SelectionControls.forSelection`・右ペインの帯）のために置く。
   *
   * @param selection 件数の出どころになる選択
   * @returns 複数選択なら選ばれている件数。未選択と単一選択では `none`
   */
  multipleCount(selection: DocumentSelection): Option<number> {
    return SelectionState.multipleCount(selection.selected);
  },

  /**
   * 1 つだけ選んでいるときの、その名前。
   *
   * `isSelected` と同じく答えは選択だけで決まるが、対しか持っていない消費側
   * （部品化のフッター）のために置く。
   *
   * @param selection 名前の出どころになる選択
   * @returns 単一選択ならその名前。未選択と複数選択では `none`
   */
  singleName(selection: DocumentSelection): Option<string> {
    return SelectionState.singleName(selection.selected);
  },

  /**
   * 1 つだけ選んでいるときの、その正体（名前と種別）。
   *
   * 名前を渡して種別を引き直させると、artboard かノードかの場合分けが features 層へ出る
   * （`rules/coding.md`「features 層にドメイン知識を書かない」）。
   *
   * @param selection 選択とドキュメントの出どころ
   * @returns 単一選択ならその名前と種別。未選択・複数選択のとき、および名前が
   *   ドキュメントに無いときは `none`
   */
  singleSelection(selection: DocumentSelection): Option<Selection> {
    return Option.flatMap(DocumentSelection.singleName(selection), (name) => {
      const document = selection.document;
      const artboard = DesignDocument.findArtboard(document, name);
      if (Option.isSome(artboard)) {
        return Option.some(Selection.fromArtboard(artboard.value));
      }
      return Option.map(
        DesignDocument.findNode(document, name),
        Selection.fromNode,
      );
    });
  },

  /**
   * キャンバスで押された位置から、掘る量ぶんだけ内側へ入ったノードの名前（docs/06-ui.md
   * 「キャンバスのクリックが選ぶ階層」「キャンバス直接操作」の移動）。ドラッグで掴むものは
   * これで決まる。クリックで選ぶもの・Alt / Option の距離の相手は、artboard へ倒すことを
   * 足した `nameToSelectAt` で決まる。
   *
   * 候補はドキュメントの木にあるノードだけで、artboard 自身と部品定義の中のノード名は入
   * らない（掘ってもインスタンス自身で止まる）。ロック中のノードとその子孫も入らない
   * （docs/03「ロック」）ので、今の選択がロック中なら押された枝の入口から選び直す。
   *
   * @param selection 候補を引くドキュメントと、掘る起点になる今の選択（複数選択ならその一員）
   * @param underPointer 押された位置（どの深さで読むかを含む）
   * @returns 掘った先のノードの名前。押された位置に選べるノードが 1 つも無ければ（artboard
   *   の背景か、ロック中のノードの上を押したとき）`none`
   */
  nodeNameAt(
    selection: DocumentSelection,
    underPointer: UnderPointer,
  ): Option<string> {
    return SelectionDig.nameAt(
      underPointer.dig,
      DesignDocument.collectUnlockedNodeNames(
        selection.document,
        underPointer.names,
      ),
      DocumentSelection.names(selection),
    );
  },

  /**
   * キャンバスで押された位置から掴むと、選んでいるものをまとめて運ぶことになるときの、その
   * 兄弟の名前（docs/06-ui.md「キャンバス直接操作」の移動）。
   *
   * まとめて運ぶのは、2 つ以上選んでいて、押した位置で掴むもの（`nodeNameAt`）が選択の一員で、
   * 全員が絶対配置で同じ親の兄弟（artboard が混ざらない）で、ロック中・非表示の一員がいない
   * ときだけ。
   *
   * @param selection 選択とドキュメントの出どころ
   * @param underPointer 押された位置（どの深さで読むかを含む）
   * @returns まとめて運ぶ一員の名前（選んだ順）。上の条件を 1 つでも満たさなければ `none`
   */
  carriedSiblingsAt(
    selection: DocumentSelection,
    underPointer: UnderPointer,
  ): Option<TwoOrMoreArray<string>> {
    const selected = selection.selected;
    if (selected.kind !== "multiple") {
      return Option.none;
    }

    const document = selection.document;
    const grabbed = DocumentSelection.nodeNameAt(selection, underPointer);
    const grabsMember =
      Option.isSome(grabbed) && selected.names.includes(grabbed.value);
    if (!grabsMember) {
      return Option.none;
    }

    const isUncarriable = (name: string) =>
      DesignDocument.isLocked(document, name) ||
      DesignDocument.isHidden(document, name);
    if (selected.names.some(isUncarriable)) {
      return Option.none;
    }

    return Option.map(
      DesignDocument.findSiblingPlacements(document, selected.names),
      () => selected.names,
    );
  },

  /**
   * キャンバスで押された位置から、クリックが選ぶものの名前（docs/06-ui.md「キャンバスのク
   * リックが選ぶ階層」）。選べるノードは `nodeNameAt` で決め、無ければ押された位置を載せて
   * いる artboard へ倒す。ロック中のノードは返さない。
   *
   * @param selection 候補を引くドキュメントと、掘る起点になる今の選択
   * @param underPointer 押された位置（どの深さで読むかを含む）
   * @returns 掘った先のノード、無ければ `underPointer.names` のうち最初の artboard の名前。
   *   どちらも無ければ（部品定義の中の名前だけ・空の並び）`none`
   */
  nameToSelectAt(
    selection: DocumentSelection,
    underPointer: UnderPointer,
  ): Option<string> {
    return Option.or(
      DocumentSelection.nodeNameAt(selection, underPointer),
      DocumentSelection.artboardNameAt(selection, underPointer.names),
    );
  },

  /**
   * キャンバスで押された・指している位置を載せている artboard の名前。
   *
   * @param selection artboard を引くドキュメントの出どころ
   * @param names 押された・指している位置から外へ辿った名前（内→外）
   * @returns `names` のうち最初の artboard の名前。artboard が無ければ（部品定義の中の名前
   *   だけ・空の並び）`none`
   */
  artboardNameAt(
    selection: DocumentSelection,
    names: readonly string[],
  ): Option<string> {
    return ArrayEx.first(
      names.filter((name) =>
        Option.isSome(DesignDocument.findArtboard(selection.document, name)),
      ),
    );
  },

  /**
   * 選んでいるものがすべて同じ部品のインスタンスであるときの、その部品の名前（UI 案
   * docs/Design Composer.html の `from ◆ primary-button` と `Assets` の
   * `source of selection`）。
   *
   * 右ペインと `Assets` パネルが同じ答えを要るので、参照先を引く経路をここ 1 つにする（別
   * 々に導出すると「パネルはインスタンスなのに `Assets` はどこも光らない」が作れる）。
   *
   * @param selection 選択とドキュメントの出どころ
   * @returns 選択が空でなく、すべて同じ部品のインスタンスならその部品名。 1 つ
   *   でもインスタンスでないもの・別の部品を指すものが混ざれば `none`
   */
  sourceName(selection: DocumentSelection): Option<string> {
    const document = selection.document;
    const names = DocumentSelection.names(selection);
    const refs = names.flatMap((name) => {
      const found = DesignDocument.findNode(document, name);
      return Option.isSome(found) && Node.isRef(found.value)
        ? [found.value.ref]
        : [];
    });
    return refs.length === names.length
      ? ArrayEx.singleDistinct(refs)
      : Option.none;
  },

  /**
   * 今ツリーが中身を映している artboard（UI 案 docs/Design Composer.html の `Layers` 見
   * 出しの右に出る名前）。選んでいるのが artboard ならそれ自身、ノードならそれを載せて
   * いる artboard、何も選んでいなければ先頭の 1 枚。
   *
   * 複数選択のときは**先頭の名前**が載っている artboard を映す。まとめて選んだインスタ
   * ンスは複数の artboard に散らばりうるがツリーは 1 枚しか映せないためで、`none` にし
   * て先頭の 1 枚へ落とすと選んだ結果ツリーが無関係の artboard へ飛ぶ。
   *
   * @param selection 選択とドキュメントの出どころ
   * @returns 今見ている artboard。artboard が 1 枚も無ければ `none`
   */
  currentArtboard(selection: DocumentSelection): Option<Artboard> {
    const document = selection.document;
    const owning = Option.flatMap(
      ArrayEx.first(DocumentSelection.names(selection)),
      (name) => DesignDocument.findOwningArtboard(document, name),
    );
    if (Option.isSome(owning)) {
      return owning;
    }
    return ArrayEx.first(document.artboards);
  },

  /**
   * その名前の artboard が今見ている 1 枚か。
   *
   * @param selection 選択とドキュメントの出どころ
   * @param name 今見ている 1 枚かを知りたい artboard の名前
   * @returns 今見ている artboard の名前と一致すれば真
   */
  isCurrentArtboard(selection: DocumentSelection, name: string): boolean {
    const current = DocumentSelection.currentArtboard(selection);
    return Option.isSome(current) && current.value.name === name;
  },
} as const;

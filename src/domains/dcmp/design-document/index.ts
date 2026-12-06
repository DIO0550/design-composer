import { Artboard } from "@/domains/dcmp/artboard";
import { AxisLength, AxisResize } from "@/domains/dcmp/axis-length";
import { BoxAlign } from "@/domains/dcmp/box-align";
import { ChildPlacement } from "@/domains/dcmp/child-placement";
import { ChildPosition } from "@/domains/dcmp/child-position";
import {
  Component,
  type ComponentAsset,
  ComponentSet,
  type NamedComponent,
} from "@/domains/dcmp/component";
import { ComponentBinding } from "@/domains/dcmp/component-binding";
import { Constraint } from "@/domains/dcmp/constraint";
import { DocumentNames } from "@/domains/dcmp/document-names";
import { ExpandedNode } from "@/domains/dcmp/expanded-node";
import {
  FormatVersion,
  type FormatVersionCompatibility,
  type FormatVersionOf,
} from "@/domains/dcmp/format-version";
import { Layout } from "@/domains/dcmp/layout";
import { Locking, Lockings } from "@/domains/dcmp/locking";
import {
  Node,
  type PrimitiveNode,
  type PropEdit,
  type Props,
  type RefNode,
} from "@/domains/dcmp/node";
import { NodeTree, type NodeTreeUpdate } from "@/domains/dcmp/node-tree";
import { type AbsolutePlacement, Placement } from "@/domains/dcmp/placement";
import {
  BoxSchema,
  PrimitiveSchema,
  PrimitiveTypes,
  PropDefinitionRecord,
  RefOwnPropDefinitions,
} from "@/domains/dcmp/primitive-schema";
import { ReferenceContext } from "@/domains/dcmp/reference-context";
import type {
  NodeRepositionEdit,
  RepositionEdit,
} from "@/domains/dcmp/reposition-edit";
import type { ResizeEdit } from "@/domains/dcmp/resize-edit";
import { ResolvedProps } from "@/domains/dcmp/resolved-props";
import { Rotation } from "@/domains/dcmp/rotation";
import {
  type PlacedChild,
  SiblingPlacements,
} from "@/domains/dcmp/sibling-placements";
import { SiblingPositions } from "@/domains/dcmp/sibling-positions";
import { Size } from "@/domains/dcmp/size";
import { type Token, type TokenRef, TokenSet } from "@/domains/dcmp/token";
import { Visibilities, Visibility } from "@/domains/dcmp/visibility";
import { Angle } from "@/domains/unit/angle";
import { Axes, type Axis } from "@/domains/unit/axis";
import { Offset } from "@/domains/unit/offset";
import type { NonEmptyArray } from "@/types/NonEmptyArray";
import { ArrayEx } from "@/utils/ArrayEx";
import { Interop } from "@/utils/Interop";
import {
  Json,
  type JsonCursor,
  type JsonDecoded,
  type JsonObject,
} from "@/utils/Json";
import { Option } from "@/utils/Option";
import { Result } from "@/utils/Result";
import type { DesignDocumentEditError } from "./edit-error";
import type { DocumentTemplate } from "./template";
import { TokenReferrer } from "./token-referrer";
import { DesignDocumentV1 } from "./v1";
import { DesignDocumentValidationError } from "./validation-error";

export { DesignDocumentEditError } from "./edit-error";
export { DocumentTemplate } from "./template";
export { TokenReferrer } from "./token-referrer";
export type { DesignDocumentV1 } from "./v1";
export type {
  DesignDocumentValidationError,
  DesignDocumentValidationErrorKind,
} from "./validation-error";

/**
 * アプリが読み書きするドキュメント。今は major 1 のみ。
 *
 * 版ごとの型と JSON 表現は版のフォルダ（`v1/`）が持つ。major を上げるときは隣に `v2/`
 * を作ってここを差し替え、旧版のフォルダは残す（旧版の型が残ることで、マイグレーション
 * が「どの形からどの形へ」を型で書ける）。
 */
export type DesignDocument = DesignDocumentV1;

/**
 * Box を外した結果（`DesignDocument.ungroupBox`）。
 *
 * 外したあとのドキュメントから「どれが親へ戻ったか」は引けない（戻った子は元からの兄弟と
 * 同じ並びに混ざる）ので、対で返す。呼び出し側が同じ導出をやり直すと、戻した子と選んだ子
 * が食い違う組み合わせを作れてしまう。
 */
export type UngroupedBox = Readonly<{
  document: DesignDocument;
  /** 親へ戻った子の名前。並びは Box の中にあった順のまま。 */
  freedNames: readonly string[];
}>;

/**
 * 複数のノードの複製を、それぞれ元の直後へ挿した結果（`DesignDocument.insertCopiesAfter`）。
 *
 * 呼び出し側は付け替えた名前も挿した位置も知らないので、複製を選び直せるよう
 * `UngroupedBox` と同じく対で返す。
 */
export type InsertedCopies = Readonly<{
  document: DesignDocument;
  /** 挿した複製の根に付いた名前。並びは複製元を指した順。 */
  copyNames: readonly string[];
}>;

/**
 * 名前と、その名前のものが画面上で向いている角度（自分と包んでいるものの `rotation` の
 * 合計 / `DesignDocument.totalRotationOf`）。
 */
export type NamedRotation = Readonly<{
  name: string;
  rotation: Angle;
}>;

/*
 * 以下、検証の走査の区切りまでの関数は「どの artboard を相手にするか」を選ぶためのもの。
 * 並びの探索・編集そのものは `NodeTree` が、名前の規則は `DocumentNames` が持っており、
 * ここに残るのは「複数の artboard のどれに対して行うか」という調停だけ。
 *
 * 例外は追従（`followPropEdits` / `followedChildren` / `withFollowedChildren` /
 * `collectAxisResizes` / `fixedLengthsOfNode` / `fixedLengthsOfArtboard`）とグループ化 /
 * 解除（`groupedBox` / `groupedSiblingsBox` / `collectParentAlignStretchFillModePropEdits` /
 * `fillSourcePropsOf` / `freedChildren`）で、ここだけは `Placement` / `Constraint` /
 * `Size` / `ResolvedProps` / `Layout` / `BoxAlign` / `Offset` を組み合わせて編集を作る、
 * または写し元を選ぶ。子側のドメイン（`Node`）へ置けないのは、`Placement` / `Size` /
 * `ResolvedProps` が `Node` から型や `PropEdit` を import しており、逆向きの import が
 * 循環になるため。
 */

/**
 * 名前で指したノードを持つ artboard を、その位置とともに返す。
 *
 * @param document 探す対象のドキュメント
 * @param name 探すノードの名前
 * @returns そのノードを含む artboard の位置。どの artboard にも無ければ `none`
 */
function artboardIndexOfNode(
  document: DesignDocument,
  name: string,
): Option<number> {
  const index = document.artboards.findIndex((artboard) =>
    Option.isSome(Artboard.findNode(artboard, name)),
  );
  return index === -1 ? Option.none : Option.some(index);
}

/**
 * 名前で指した artboard の位置。artboard を名前で引く入口（`findArtboard` と、書き換え・
 * 取り除き）はすべてここを通す。
 *
 * @param document 探す対象のドキュメント
 * @param name 探す artboard の名前
 * @returns その名前の artboard のうち並びで先の 1 枚の位置。無ければ `none`
 */
function artboardIndexNamed(
  document: DesignDocument,
  name: string,
): Option<number> {
  const index = document.artboards.findIndex(
    (artboard) => artboard.name === name,
  );
  return index === -1 ? Option.none : Option.some(index);
}

/**
 * 名前で指したノードへ、並びの順に編集を重ねる。
 *
 * 大きさ（軸ごと）と座標（`x` / `y`）がどちらも「1 回の編集で複数の prop を書く」
 * 形なので 1 箇所に置く。途中で失敗したらそこで止めて失敗を返す。
 *
 * @param document 書き換える対象を含むドキュメント
 * @param name 書き換えるノードの名前
 * @param edits 重ねる編集。並びの順に適用する
 * @returns すべて適用したドキュメント。途中で失敗したらその失敗
 */
function applyPropEdits(
  document: DesignDocument,
  name: string,
  edits: readonly PropEdit[],
): Result<DesignDocument, DesignDocumentEditError> {
  return ArrayEx.reduceUntilErr(edits, document, (current, edit) =>
    DesignDocument.applyPropEdit(current, name, edit),
  );
}

/**
 * 1 つの子を、親の長さの変化へ追従させる編集
 * （docs/03「配置の指定」の追従の表）。
 *
 * @param node 追従させる子
 * @param resize 親のその軸の長さの変化
 * @returns 座標と長さの編集。フローの子・部品インスタンス・スキーマに無い type の子・
 *   追従の綴りが読めない子と、追従しても値が変わらない子では空
 */
function followPropEdits(node: Node, resize: AxisResize): readonly PropEdit[] {
  if (!Node.isPrimitive(node)) {
    return [];
  }
  const resolved = ResolvedProps.forNode(node);
  if (!Option.isSome(resolved)) {
    return [];
  }
  const props = resolved.value;
  const placement = Placement.absoluteFromProps(props);
  const constraint = Constraint.fromProps(props, resize.axis);
  const cannotFollowResize =
    !Option.isSome(placement) || !Option.isSome(constraint);
  if (cannotFollowResize) {
    return [];
  }
  const offsetEdit = Placement.followPropEdit(
    placement.value,
    constraint.value,
    resize,
  );
  const length = Size.fixedLengthFromProps(props, resize.axis);
  /*
   * 長さが変わるときだけ編集にする。変わらないのに書くと、`AxisLength.create` の
   * 丸めが**変えないはずの長さまで書き換える**（手で 40.5 と書いたファイルが、
   * 長さを変えない追従でリサイズしただけで 41 になる）。
   */
  const lengthEdit = Option.flatMap(length, (current) =>
    Option.map(
      AxisResize.create({
        axis: resize.axis,
        before: current,
        after: Constraint.lengthAfter(constraint.value, current, resize),
      }),
      (changed) =>
        AxisLength.toPropEdit(AxisLength.create(changed.axis, changed.after)),
    ),
  );
  const edits = [offsetEdit, lengthEdit];
  return edits.flatMap((edit) => (Option.isSome(edit) ? [edit.value] : []));
}

/**
 * ノードが座標で置かれているときの配置。
 *
 * @param node 見るノード
 * @returns 絶対配置ならその配置。フロー・部品インスタンス・スキーマに無い type・座標が数値で
 *   ないときは `none`
 */
function absolutePlacementOf(node: Node): Option<AbsolutePlacement> {
  if (!Node.isPrimitive(node)) {
    return Option.none;
  }
  return Option.flatMap(
    ResolvedProps.forNode(node),
    Placement.absoluteFromProps,
  );
}

/**
 * ノードへ編集を順に重ねる。
 *
 * @param node 書き換えるノード
 * @param edits 重ねる編集。並びの順に適用する
 * @returns すべて適用したノード。編集が空なら渡したノードそのもの
 */
function applyNodePropEdits(node: Node, edits: readonly PropEdit[]): Node {
  return edits.reduce<Node>(
    (current, edit) => Node.applyPropEdit(current, edit),
    node,
  );
}

/** グループ化で包むノードと、それが描かれるときのルート。 */
type GroupMember = Readonly<{
  /** 包むノード。 */
  node: Node;
  /** 包むノードが描かれるときのルート（`rootNodeOf`）。参照先の部品が無いインスタンスは `none`。 */
  root: Option<PrimitiveNode>;
}>;

/**
 * 包むノードの `fill` を Box へ写すときの写し元の props。
 *
 * 検証はインスタンスの中身（部品のルートの `fill`）を見ないのでエラーにならないが、Box へ写すと
 * Box 自身が `free` の親の子の `fill` として検証エラーになる（docs/03「サイズ指定の原則」）。
 * プリミティブはその `fill` が書いた時点で同じエラーなので、親に依らず写す。
 *
 * @param member 包むノードとそのルート
 * @param parentProps 包むノードの親に書かれている props（デフォルト解決済みでないもの）
 * @returns 包むノードのルート（`GroupMember.root`）の props。インスタンスで親が `free` のときと、
 *   参照先の部品が無いインスタンスは空（このノードの分では Box は既定の `hug` のまま）
 */
function fillSourcePropsOf(member: GroupMember, parentProps: Props): Props {
  const parentArrangesChildren = Option.isSome(
    Layout.direction(Layout.fromProps(parentProps)),
  );
  const isInstanceInFreeParent =
    !Node.isPrimitive(member.node) && !parentArrangesChildren;

  if (isInstanceInFreeParent) {
    return {};
  }

  return Option.unwrapOr(Option.map(member.root, Node.propsOf), {});
}

/**
 * 親の揃えの `stretch` に交差軸へ引き伸ばされているノードを包むときに、その軸を Box も
 * `fill` にする編集（docs/06-ui.md「編集操作の一覧」のグループ化）。
 *
 * 引き伸ばされているのは、ルートがその軸の長さのモードの prop を持たない型（いまは Text）の
 * ノード。部品インスタンスは部品のルートの型で見る。Box が既定の `hug` のままだと、包んだ
 * ノードが中身の大きさに縮む。
 *
 * @param members 包むノードとそのルート
 * @param parentProps 包むノードの親に書かれている props（デフォルト解決済みでないもの）
 * @returns 親が子を並べて揃えが `stretch` で、ルートがその交差軸の長さのモードの prop を
 *   持たないノードが包むノードにあれば、交差軸のモードを `fill` にする編集 1 件。それ以外は空
 */
function collectParentAlignStretchFillModePropEdits(
  members: readonly GroupMember[],
  parentProps: Props,
): readonly PropEdit[] {
  const types = members.flatMap(({ root }) => {
    const isSchemaPrimitive =
      Option.isSome(root) && PrimitiveSchema.isPrimitiveType(root.value.type);
    return isSchemaPrimitive ? [root.value.type] : [];
  });

  return Option.unwrapOr(
    Option.map(BoxAlign.stretchedAxis(parentProps), (axis) =>
      Size.collectAlignStretchFillModePropEdits(types, axis),
    ),
    [],
  );
}

/**
 * 1 つだけ包むときの、ノードを包む Box と、その唯一の子になったノード（docs/06-ui.md
 * 「編集操作の一覧」のグループ化）。
 *
 * 包んでも見た目が変わらないよう、Box がノードの外側の指定を引き継ぐ。絶対配置のノードなら
 * 配置の 5 prop を Box へ移してノードをフローに戻す。`fill` の軸は、配置に依らず Box も
 * `fill` にする。ノードの `fill` は残す（新しい Box は既定で子を並べるので、Box の中でも
 * そのまま書ける。消すと外したときに戻らない）。部品インスタンスは部品のルートの `fill` を
 * 見る。親が `free` なら写さない（`fillSourcePropsOf`）。
 *
 * フローのノードの配置は移さない。読み捨てられている座標が Box へ移ると、フローの Box を
 * 外しても子へ戻らず、⌘G → ⌘⇧G で元のノードに戻らなくなる。
 *
 * 親の並べ方（`layout` / `gap` / `align`）は写さない。子が 1 つなら字面は動かない。親の揃えの
 * `stretch` に引き伸ばされていた軸は `collectParentAlignStretchFillModePropEdits`。
 *
 * @param member 包むノードとそのルート
 * @param parentProps 包むノードの親に書かれている props（デフォルト解決済みでないもの）
 * @param boxName 新しく作る Box に付ける名前
 * @returns 包んだ Box。引き継ぐ指定が無ければ props を持たない
 */
function groupedBox(
  member: GroupMember,
  parentProps: Props,
  boxName: string,
): Node {
  const { node } = member;
  const props = Node.writtenPropsOf(node);
  const isAbsolute = Option.isSome(absolutePlacementOf(node));
  const placementEdits = isAbsolute
    ? Placement.collectWrittenPropEdits(props)
    : [];
  const content = isAbsolute
    ? applyNodePropEdits(node, [Placement.clearPropEdit()])
    : node;

  const box: Node = {
    name: boxName,
    type: PrimitiveTypes.Box,
    children: [content],
  };

  const alignStretchFillEdits = isAbsolute
    ? []
    : collectParentAlignStretchFillModePropEdits([member], parentProps);

  return applyNodePropEdits(box, [
    ...placementEdits,
    ...Size.collectFillPropEdits(fillSourcePropsOf(member, parentProps)),
    ...alignStretchFillEdits,
  ]);
}

/**
 * 同じ親の兄弟を 2 つ以上まとめて包む Box（docs/06-ui.md「複数選択」のグループ化）。
 *
 * 全員フローなら、親に書かれた並べ方（`layout` / `gap` / `align`）と、どれかが `fill` の軸の
 * モード（写し元は `fillSourcePropsOf`）を Box が持ち、兄弟はそのまま子になる（親の揃えの
 * `stretch` に引き伸ばされていた軸は `collectParentAlignStretchFillModePropEdits`）。全員
 * 絶対配置なら、Box は兄弟の各軸の最小の座標に絶対配置で置かれ、全員一致の追従だけを持ち、
 * 兄弟は Box の座標を引いた位置になる。
 *
 * @param members 包む兄弟とそのルート。元の並び順
 * @param parentProps 兄弟の親に書かれている props（デフォルト解決済みでないもの）
 * @param boxName 新しく作る Box に付ける名前
 * @returns 包んだ Box。絶対配置とフローの兄弟が混ざっていれば `mixed-placement`
 *   （部品インスタンスはフローとして数える）
 */
function groupedSiblingsBox(
  members: NonEmptyArray<GroupMember>,
  parentProps: Props,
  boxName: string,
): Result<Node, DesignDocumentEditError> {
  const nodes = ArrayEx.mapNonEmpty(members, ({ node }) => node);

  const placedNodes = ArrayEx.toNonEmpty(
    nodes.flatMap((node) => {
      const placement = absolutePlacementOf(node);
      return Option.isSome(placement)
        ? [{ node, placement: placement.value }]
        : [];
    }),
  );

  if (!Option.isSome(placedNodes)) {
    const layoutEdits = [
      ...Layout.collectWrittenPropEdits(parentProps),
      ...BoxAlign.collectWrittenPropEdits(parentProps),
    ];
    const fillEdits = Size.collectFillModePropEdits(
      members.map((member) => fillSourcePropsOf(member, parentProps)),
    );
    const alignStretchFillEdits = collectParentAlignStretchFillModePropEdits(
      members,
      parentProps,
    );

    const flowBox: Node = {
      name: boxName,
      type: PrimitiveTypes.Box,
      children: nodes,
    };

    return Result.ok(
      applyNodePropEdits(flowBox, [
        ...layoutEdits,
        ...fillEdits,
        ...alignStretchFillEdits,
      ]),
    );
  }

  if (placedNodes.value.length !== nodes.length) {
    return Result.err({ kind: "mixed-placement" });
  }

  const boxOffset = Offset.topLeftOf(
    ArrayEx.mapNonEmpty(placedNodes.value, ({ placement }) => placement),
  );
  const towardBox = Offset.scale(boxOffset, -1);
  const children = placedNodes.value.map(({ node, placement }) =>
    applyNodePropEdits(
      node,
      Placement.toPropEdits(Placement.moveBy(placement, towardBox)),
    ),
  );

  const placementEdits = [
    Placement.absoluteModePropEdit(),
    ...Placement.toPropEdits({ mode: "absolute", ...boxOffset }),
  ];
  const constraintEdits = Constraint.collectSharedPropEdits(
    ArrayEx.mapNonEmpty(nodes, Node.writtenPropsOf),
  );

  const absoluteBox: Node = {
    name: boxName,
    type: PrimitiveTypes.Box,
    children,
  };

  return Result.ok(
    applyNodePropEdits(absoluteBox, [...placementEdits, ...constraintEdits]),
  );
}

/** 子を持てる artboard / ノードを、書かれているとおりに読んだもの（グループ化で包む相手の親）。 */
type WrittenParent = Readonly<{
  /** 子の並び。 */
  children: readonly Node[];
  /** 書かれている props（デフォルト解決済みでないもの）。 */
  props: Props;
}>;

/**
 * 名前で指した親の、子の並びと書かれている props（Box が親の指定を写すときの写し元）。
 *
 * `Artboard.boxProps` / `boxPropsOf` を使わないのは、解決済みで既定値まで含むため。写すと
 * 書かれていない `layout` などまで Box に書く（docs/02「明示的に設定した props のみを保存する」）。
 *
 * @param document 引き先になるドキュメント
 * @param parentName 親の名前（artboard 名でもよい）
 * @returns その親の子と props。artboard は props が書かれていなければ空。親が無い・子を
 *   持てないノードなら `parent-not-found`
 */
function writtenParentOf(
  document: DesignDocument,
  parentName: string,
): Result<WrittenParent, DesignDocumentEditError> {
  const artboard = DesignDocument.findArtboard(document, parentName);
  if (Option.isSome(artboard)) {
    return Result.ok({
      children: artboard.value.children,
      props: artboard.value.props ?? {},
    });
  }

  const parent = Option.flatMap(
    DesignDocument.findNode(document, parentName),
    (node): Option<WrittenParent> =>
      NodeTree.allowsChildren(node)
        ? Option.some({
            children: Node.children(node),
            props: Node.writtenPropsOf(node),
          })
        : Option.none,
  );

  return Interop.toResult(parent, {
    kind: "parent-not-found",
    name: parentName,
  });
}

/**
 * 親の子の並びから、位置で指した子を引く。
 *
 * @param children 引き先の子の並び
 * @param indices 引く子の位置。この順に並べる
 * @returns 指した子を同じ順に並べたもの。並びに無い位置があれば、最初のその位置の
 *   `index-out-of-range`
 */
function childrenAt(
  children: readonly Node[],
  indices: NonEmptyArray<number>,
): Result<NonEmptyArray<Node>, DesignDocumentEditError> {
  return ArrayEx.mapNonEmptyUntilErr(indices, (index) =>
    Interop.toResult<Node, DesignDocumentEditError>(
      Option.fromNullable(children[index]),
      { kind: "index-out-of-range", index, length: children.length },
    ),
  );
}

/**
 * Box を外したときに、Box が居た位置へ戻る子（docs/06-ui.md「編集操作の一覧」のグループ
 * 解除。`groupedBox` の逆向き）。
 *
 * 座標を返すのは Box が絶対配置のときだけ。絶対配置の子は Box の座標を足し、追従は子の
 * ものを残す（Box が消えると Box の追従は向ける相手がいない）。フローの子（インスタンスも
 * 数える）が 1 つだけで、それがプリミティブなら、その子が Box の配置を持つ（子に残っていた
 * 配置は先に消す）。置かれるのは
 * Box の原点で、Box の padding や揃えのぶんのずれは足さない。フローの子が 2 つ以上なら全員
 * が同じ座標に重なるので返さない。インスタンスは配置の prop を持てない。
 *
 * @param box 外す Box
 * @returns Box の中にあった子を同じ順で。Box がフローなら子そのもの
 */
function freedChildren(box: PrimitiveNode): readonly Node[] {
  const children = Node.children(box);
  const boxPlacement = absolutePlacementOf(box);
  if (!Option.isSome(boxPlacement)) {
    return children;
  }
  const boxOffset = Placement.offset(boxPlacement.value);
  const flowChildren = children.filter(
    (child) => !Option.isSome(absolutePlacementOf(child)),
  );
  const soleFlowChild =
    flowChildren.length === 1 ? ArrayEx.first(flowChildren) : Option.none;
  const inheritedPlacementEdits = [
    Placement.clearPropEdit(),
    ...Placement.collectWrittenPropEdits(Node.propsOf(box)),
  ];
  return children.map((child) => {
    const placement = absolutePlacementOf(child);
    if (Option.isSome(placement)) {
      const moved = Placement.moveBy(placement.value, boxOffset);
      return applyNodePropEdits(child, Placement.toPropEdits(moved));
    }
    const inheritsBoxPlacement =
      Option.contains(soleFlowChild, child) && Node.isPrimitive(child);
    return inheritsBoxPlacement
      ? applyNodePropEdits(child, inheritedPlacementEdits)
      : child;
  });
}

/** `fixed` の軸ごとの長さ。長さが読めない軸は `none`。 */
type FixedLengths = Readonly<Record<Axis, Option<number>>>;

/**
 * 編集の前後の長さから、変わった軸の長さの変化を集める。
 *
 * @param before 編集する前の長さ
 * @param after 編集したあとの長さ
 * @returns 長さが変わった軸ぶんの変化。前後のどちらかで長さが読めない軸は含めない
 */
function collectAxisResizes({
  before,
  after,
}: Readonly<{
  before: FixedLengths;
  after: FixedLengths;
}>): readonly AxisResize[] {
  return Object.values(Axes).flatMap((axis) => {
    const resize = Option.flatMap(before[axis], (from) =>
      Option.flatMap(after[axis], (to) =>
        AxisResize.create({ axis, before: from, after: to }),
      ),
    );
    return Option.isSome(resize) ? [resize.value] : [];
  });
}

/**
 * ノードが `fixed` の軸に今持っている長さ。
 *
 * @param node 長さを知りたいノード
 * @returns 軸ごとの長さ。部品インスタンス・スキーマに無い type のノードは両軸とも `none`。
 *   それ以外でも `hug` `fill` の軸と、`fixed` なのに長さも既定も無い軸は `none`
 */
function fixedLengthsOfNode(node: Node): FixedLengths {
  const props = Node.isPrimitive(node)
    ? ResolvedProps.forNode(node)
    : Option.none;
  const along = (axis: Axis) =>
    Option.flatMap(props, (resolved) =>
      Size.fixedLengthFromProps(resolved, axis),
    );
  return { width: along(Axes.Width), height: along(Axes.Height) };
}

/**
 * artboard の軸ごとの長さ。artboard は 2 軸とも `fixed` 固定なので常に答える
 * （docs/03-schema.md）。
 *
 * @param artboard 長さを知りたい artboard
 * @returns 軸ごとの長さ。どちらの軸も `some`
 */
function fixedLengthsOfArtboard(artboard: Artboard): FixedLengths {
  return {
    width: Option.some(artboard.width),
    height: Option.some(artboard.height),
  };
}

/**
 * 編集の前後で長さが変わったノードの、直下の絶対配置の子を追従させたノード（docs/03
 * 「配置の指定」）。
 *
 * @param before 編集する前のノード
 * @param after 編集したあとのノード
 * @returns 子孫を追従させた `after`。長さが変わっていない・子が無い・部品インスタンスなら
 *   `after` のまま
 */
function withFollowedChildren({
  before,
  after,
}: Readonly<{
  before: Node;
  after: Node;
}>): Node {
  if (!Node.isPrimitive(after)) {
    return after;
  }
  const resizes = collectAxisResizes({
    before: fixedLengthsOfNode(before),
    after: fixedLengthsOfNode(after),
  });
  const children = Node.children(after);
  /*
   * 大きさと無関係な prop の編集（大半がそれ）で子の走査まで進まないための打ち切り。
   * 子が無いときも打ち切るのは、`children` を書いていない Box に空の `children` を書き足さないため。
   */
  const nothingToFollow = resizes.length === 0 || children.length === 0;
  if (nothingToFollow) {
    return after;
  }
  return Node.withChildren(after, followedChildren(children, resizes));
}

/**
 * 子の並びを、親の長さの変化へ追従させる。
 *
 * 追従させるのは並びの中のノードそのもので、名前で引き直さない（名前が重複した不正な
 * ドキュメントで、同じ名前の別のノードへ当たらないため）。長さが変わった子は
 * `withFollowedChildren` で自分の子へ追従を続ける。
 *
 * @param children 追従させる子の並び
 * @param resizes 親の長さの変化（変化した軸のぶんだけ）
 * @returns 追従させた子の並び。並びの順と件数は `children` のまま
 */
function followedChildren(
  children: readonly Node[],
  resizes: readonly AxisResize[],
): readonly Node[] {
  return children.map((child) => {
    const followed = applyNodePropEdits(
      child,
      resizes.flatMap((resize) => followPropEdits(child, resize)),
    );
    return withFollowedChildren({ before: child, after: followed });
  });
}

/**
 * 位置も書き換えるリサイズなら置き直した artboard。
 *
 * `canvasPosition` は片方の軸だけでは持てない（`x` があって `y` が無いファイルは
 * `Artboard.fromJson` が弾く）ので、artboard の経路は常に両軸を書く。
 *
 * @param artboard 大きさを変え終えた artboard
 * @param edit 書き込む長さと、置き直したあとの位置
 * @returns 位置も書くリサイズなら置き直した artboard。位置を書かないならそのまま
 */
function repositionResized(artboard: Artboard, edit: ResizeEdit): Artboard {
  return Option.isSome(edit.position)
    ? Artboard.withCanvasPosition(artboard, edit.position.value)
    : artboard;
}

/**
 * ノードの座標を置き直す編集。
 *
 * **今の座標と値が変わる軸だけ**を編集にする（理由は `followPropEdits` と同じ）。
 *
 * @param document 今の座標の出どころになるドキュメント
 * @param name 置き直すノードの名前
 * @param position 置き直したあとの位置。位置を書かないリサイズなら `none`
 * @returns 値が変わる軸ぶんの編集。位置を書かないとき・そのノードが座標を持たない
 *   とき（`childPlacementOf` が答えないとき）は空
 */
function nodePositionPropEdits(
  document: DesignDocument,
  name: string,
  position: Option<Offset>,
): readonly PropEdit[] {
  const current = DesignDocument.childPlacementOf(document, name);
  const lacksPositionComparison =
    !Option.isSome(position) || !Option.isSome(current);
  if (lacksPositionComparison) {
    return [];
  }
  const stayedAt = Placement.offset(current.value.placement);
  return Object.values(Axes).flatMap((axis) => {
    const moved = Offset.along(position.value, axis);
    const stayed = Offset.along(stayedAt, axis);
    return moved === stayed ? [] : [Placement.positionPropEdit(axis, moved)];
  });
}

/**
 * 名前で指した artboard を作り直したドキュメント。
 * その名前の artboard が無ければ `none`（呼び出し側がノードとして相手をする）。
 *
 * @param document 作り直す元のドキュメント
 * @param name 作り直す artboard の名前
 * @param update その artboard を作り直す手続き
 * @returns 差し替え後のドキュメント。名前が重複した不正なドキュメントでも作り直すのは
 *   `findArtboard` が返す 1 枚（並びで先の 1 枚）だけ。その名前の artboard が無ければ `none`
 */
function updateArtboardNamed(
  document: DesignDocument,
  name: string,
  update: (artboard: Artboard) => Artboard,
): Option<DesignDocument> {
  return Option.map(artboardIndexNamed(document, name), (index) => ({
    ...document,
    artboards: document.artboards.map((artboard, current) =>
      current === index ? update(artboard) : artboard,
    ),
  }));
}

/**
 * index 番目の artboard のツリーを差し替えたドキュメント。
 *
 * @param document 差し替える元のドキュメント
 * @param index 差し替える artboard の位置
 * @param tree 差し替え後のツリー
 * @returns その artboard だけツリーが入れ替わったドキュメント
 */
function withArtboardTree(
  document: DesignDocument,
  index: number,
  tree: NodeTree,
): DesignDocument {
  return {
    ...document,
    artboards: document.artboards.map((artboard, current) =>
      current === index ? Artboard.withTree(artboard, tree) : artboard,
    ),
  };
}

/**
 * 名前で指したノードを含む並びを差し替える。
 * 対象がどの artboard に居るかを選ぶところだけがここの責務。
 *
 * @param document 差し替える元のドキュメント
 * @param name 並びを差し替えたいノードの名前
 * @param update そのノードを含む並びを差し替える手続き
 * @returns 差し替え後のドキュメント。その名前のノードが無ければ `node-not-found`
 */
function updateSiblingsOfNode(
  document: DesignDocument,
  name: string,
  update: (siblings: NodeTree) => NodeTree,
): Result<DesignDocument, DesignDocumentEditError> {
  const found = artboardIndexOfNode(document, name);
  if (!Option.isSome(found)) {
    return Result.err({ kind: "node-not-found", name });
  }
  const updated = NodeTree.updateSiblingsOf(
    Artboard.tree(document.artboards[found.value]),
    name,
    update,
  );
  if (!Option.isSome(updated)) {
    return Result.err({ kind: "node-not-found", name });
  }
  return Result.ok(withArtboardTree(document, found.value, updated.value));
}

/**
 * 名前で指した親の子の並びを差し替える。
 * 親は artboard 自身のこともあるため、artboard 名で当ててから
 * ノードの中を探す、の順で調停する（`findChildren` と同じ相手）。
 *
 * @param document 差し替える元のドキュメント
 * @param parentName 子の並びを差し替えたい親の名前（artboard 名でもよい）
 * @param update 子の並びを差し替える手続き
 * @returns 差し替え後のドキュメント。その名前の親が無ければ `parent-not-found`、
 *   手続き自身が失敗すればその失敗
 */
function updateChildrenOfParent(
  document: DesignDocument,
  parentName: string,
  update: NodeTreeUpdate,
): Result<DesignDocument, DesignDocumentEditError> {
  const artboardIndex = artboardIndexNamed(document, parentName);
  if (Option.isSome(artboardIndex)) {
    return Result.map(
      update(Artboard.tree(document.artboards[artboardIndex.value])),
      (tree) => withArtboardTree(document, artboardIndex.value, tree),
    );
  }

  const hostIndex = document.artboards.findIndex((artboard) =>
    Option.isSome(Artboard.findNode(artboard, parentName)),
  );
  if (hostIndex === -1) {
    return Result.err({ kind: "parent-not-found", name: parentName });
  }
  /*
   * ツリーの失敗はドキュメントの失敗でもあるので、
   * ここで語彙を広げてから「親が見つからない」を足す。
   */
  const updated: Result<
    Option<NodeTree>,
    DesignDocumentEditError
  > = NodeTree.updateChildrenOf(
    Artboard.tree(document.artboards[hostIndex]),
    parentName,
    update,
  );
  return Result.flatMap(updated, (tree) =>
    Option.isSome(tree)
      ? Result.ok(withArtboardTree(document, hostIndex, tree.value))
      : Result.err({ kind: "parent-not-found", name: parentName }),
  );
}

/**
 * ドキュメントに現れる名前の集まり。
 *
 * @param document 名前を集める対象のドキュメント
 * @returns 部品・artboard・配下のノードの名前を集めた名前空間
 */
function documentNamesOf(document: DesignDocument): DocumentNames {
  return DocumentNames.create(
    DocumentNames.collectNames(document.components, document.artboards),
  );
}

/**
 * ノードの複製を、ドキュメントの名前と衝突しない名前へ付け替えたもの。
 *
 * @param document 名前の衝突を見る相手のドキュメント
 * @param node 複製元のノード
 * @returns 自分と子孫の名前を `DocumentNames.renameSubtree` で付け替えたノード
 */
function renamedCopy(document: DesignDocument, node: Node): Node {
  const [renamed] = DocumentNames.renameSubtree(documentNamesOf(document), [
    node,
  ]);
  return renamed;
}

/**
 * ノードの複製をツリー上の位置へ挿入する。
 *
 * 名前はドキュメント全体で一意でなければならない（docs/01-file-format.md「ノードの識別（name）」）
 * ので、挿す前に部分木の名前をまとめて付け替える。
 *
 * @param document 挿入先のドキュメント
 * @param at 挿入する位置（`DesignDocument.insertNode` と同じ）
 * @param node 複製元のノード。自分と子孫の名前は `renamedCopy` で付け替える
 * @returns 名前を付け替えた複製を挿入したドキュメント。位置の条件で `insertNode` と同じ
 *   `err`。付け替えてから挿すので `duplicate-name` にはならない
 */
function insertNodeCopy(
  document: DesignDocument,
  at: ChildPosition,
  node: Node,
): Result<DesignDocument, DesignDocumentEditError> {
  return DesignDocument.insertNode(document, at, renamedCopy(document, node));
}

/** 1 件の複製を元の直後へ挿した結果（`insertCopyAfter`）。 */
type InsertedCopy = Readonly<{
  document: DesignDocument;
  /** 挿した複製の根に付いた名前。子孫の名前も同じ規則で付け替わっている。 */
  copyName: string;
}>;

/**
 * 名前で指したノードの複製を、同じ親の中の直後へ挿す。
 *
 * @param document 挿入先のドキュメント
 * @param name 複製元のノードの名前。自分と子孫の名前は `renamedCopy` で付け替える
 * @returns 複製を挿したドキュメントと、複製の根に付いた名前。artboard の名前・部品定義の
 *   中のノードの名前・無い名前は `node-not-found`
 */
function insertCopyAfter(
  document: DesignDocument,
  name: string,
): Result<InsertedCopy, DesignDocumentEditError> {
  const source = Option.flatMap(
    DesignDocument.findNode(document, name),
    (node) =>
      Option.map(DesignDocument.findChildPosition(document, name), (at) => ({
        node,
        at,
      })),
  );
  if (!Option.isSome(source)) {
    return Result.err({ kind: "node-not-found", name });
  }
  const { node, at } = source.value;
  const copy = renamedCopy(document, node);
  return Result.map(
    DesignDocument.insertNode(document, ChildPosition.next(at), copy),
    (inserted) => ({ document: inserted, copyName: copy.name }),
  );
}

/**
 * 新しい名前を単一名前空間へ加えられないときの理由。
 *
 * 加える側（`createComponent`）と、加えられるかだけを知りたい側
 * （`isUsableName`）の両方がここを通る。条件を 2 箇所に書くと、片方だけ変わった
 * ときにボタンの出方と編集の結果が食い違う。
 *
 * @param document 名前空間の出どころ
 * @param name 新しく加えたい名前
 * @returns 識別子の規則を満たさないなら `invalid-name`、既に使われているなら
 *   `duplicate-name`。加えられるなら `none`
 */
function unusableNameError(
  document: DesignDocument,
  name: string,
): Option<DesignDocumentEditError> {
  if (!DocumentNames.isValidIdentifier(name)) {
    return Option.some({ kind: "invalid-name", name });
  }
  if (DocumentNames.has(documentNamesOf(document), name)) {
    return Option.some({ kind: "duplicate-name", name });
  }
  return Option.none;
}

/**
 * 編集が単一名前空間に新しい重複を作っていたら失敗にする。
 *
 * @param before 編集する前のドキュメント
 * @param edited その編集の結果
 * @returns `edited` のまま。ただし `DocumentNames.newlyDuplicatedNames` が名前を返せば、
 *   その先頭の `duplicate-name`
 */
function rejectNewlyDuplicatedNames(
  before: DesignDocument,
  edited: Result<DesignDocument, DesignDocumentEditError>,
): Result<DesignDocument, DesignDocumentEditError> {
  return Result.flatMap(edited, (after) => {
    const duplicated = ArrayEx.first(
      DocumentNames.newlyDuplicatedNames({
        before: documentNamesOf(before),
        after: documentNamesOf(after),
      }),
    );
    return Option.isSome(duplicated)
      ? Result.err({ kind: "duplicate-name", name: duplicated.value })
      : Result.ok(after);
  });
}

/**
 * ツリー上の位置へノードを挿す。名前の一意性は見ない（見るのは `insertNode`）。
 *
 * @param document 挿入先のドキュメント
 * @param at 挿入する位置
 * @param node 挿入するノード
 * @returns 挿入したドキュメント。位置の条件で `insertNode` と同じ `err`
 */
function insertIntoParent(
  document: DesignDocument,
  at: ChildPosition,
  node: Node,
): Result<DesignDocument, DesignDocumentEditError> {
  return updateChildrenOfParent(document, at.parentName, (children) =>
    NodeTree.insertAt(children, at.index, node),
  );
}

/**
 * 名前の並びのうち、祖先が同じ並びに無いもの（指したものの最上位）。
 *
 * @param document 祖先を引くドキュメント
 * @param names 絞り込む名前の並び。重複は 1 つとして扱う
 * @returns 祖先が並びに無い名前だけを、渡された順のまま残した並び
 */
function outermostNames(
  document: DesignDocument,
  names: readonly string[],
): readonly string[] {
  const distinctNames = ArrayEx.distinct(names);
  return distinctNames.filter(
    (name) =>
      !DesignDocument.collectAncestorNames(document, name).some((ancestor) =>
        distinctNames.includes(ancestor),
      ),
  );
}

/**
 * 名前で指した部品インスタンス。インスタンスを対象にする操作（解除・インスタンス自身の値の
 * 編集）の入口で、失敗の種類を揃えるためにここを通す。
 *
 * @param document 引き先になるドキュメント
 * @param name 引きたいインスタンスの名前
 * @returns 参照ノード。artboard 配下のノードに無い名前は `node-not-found`、プリミティブの
 *   ノードは `ref-node-required`
 */
function findRefNode(
  document: DesignDocument,
  name: string,
): Result<RefNode, DesignDocumentEditError> {
  const found = DesignDocument.findNode(document, name);
  if (!Option.isSome(found)) {
    return Result.err({ kind: "node-not-found", name });
  }
  const node = found.value;
  if (!Node.isRef(node)) {
    return Result.err({ kind: "ref-node-required", name });
  }
  return Result.ok(node);
}

/**
 * 解除の対象になる参照ノードを、部品を辿って展開したもの。
 *
 * 解除できるか（`isDetachable`）と解除そのもの（`detach`）の両方がここを通る。
 * 失敗の条件を 2 箇所に書くと、片方だけ変わったときにボタンの出方と結果が食い違う。
 *
 * @param document 解除元のドキュメント
 * @param name 解除したいノードの名前
 * @returns 展開後のノード。ノードが無い・参照ノードでない・参照先の部品が無い・
 *   参照が循環しているときは失敗
 */
function expandInstance(
  document: DesignDocument,
  name: string,
): Result<ExpandedNode, DesignDocumentEditError> {
  return Result.flatMap(
    findRefNode(document, name),
    (node): Result<ExpandedNode, DesignDocumentEditError> =>
      ExpandedNode.fromNode(node, document.components),
  );
}

/**
 * 祖先から継ぐ性質を、自身について答える判定。artboard とノードでは性質の持ち方が違うので
 * 別々に受け取る。
 */
type InheritedTest = Readonly<{
  artboard: (artboard: Artboard) => boolean;
  node: (node: Node) => boolean;
}>;

/**
 * 名前で指したものか、それを包んでいるノード・artboard のどれかが判定を満たすか。
 *
 * artboard に着いた時点で辿るのをやめる。`collectAncestorNames` で並べてから見ると、
 * 最後の artboard で木の全体を 2 度走り、範囲選択ではそれがポインタの移動ごとに重なる。
 *
 * @param document 引き先になるドキュメント
 * @param name 起点にする artboard / ノードの名前
 * @param test 自身について答える判定
 * @returns 起点か祖先のどれかが判定を満たせば真。ドキュメントに無い名前は偽
 */
function holdsForSelfOrAncestor(
  document: DesignDocument,
  name: string,
  test: InheritedTest,
): boolean {
  const artboard = DesignDocument.findArtboard(document, name);
  if (Option.isSome(artboard)) {
    return test.artboard(artboard.value);
  }
  const node = DesignDocument.findNode(document, name);
  if (!Option.isSome(node)) {
    return false;
  }
  if (test.node(node.value)) {
    return true;
  }
  const position = DesignDocument.findChildPosition(document, name);
  return (
    Option.isSome(position) &&
    holdsForSelfOrAncestor(document, position.value.parentName, test)
  );
}

/**
 * 自身にロックと書かれているか（docs/03-schema.md「ロック」）。artboard はロックを持たない。
 * 祖先から継ぐぶんは、これを `holdsForSelfOrAncestor` に渡して見る。
 */
const LockedItself: InheritedTest = {
  /** artboard はロックを持たないので常に偽。 */
  artboard: () => false,
  /**
   * ノード自身にロックと書かれているか。
   *
   * @param node 判定するノード
   * @returns `Locking.fromNode` が `locked` なら真
   */
  node: (node) => Locking.fromNode(node) === Lockings.Locked,
};

/**
 * 名前で指したもの自身が判定を満たすか（祖先は見ない）。
 *
 * @param document 引き先になるドキュメント
 * @param name 判定する artboard / ノードの名前
 * @param test 自身について答える判定
 * @returns 判定を満たせば真。ドキュメントに無い名前は偽
 */
function holdsForSelf(
  document: DesignDocument,
  name: string,
  test: InheritedTest,
): boolean {
  const artboard = DesignDocument.findArtboard(document, name);
  if (Option.isSome(artboard)) {
    return test.artboard(artboard.value);
  }
  return Option.contains(
    Option.map(DesignDocument.findNode(document, name), test.node),
    true,
  );
}

/**
 * 名前で指したものと、それを包んでいるもののうち、自身にロックと書かれた最も外側のもの
 * の名前（docs/03-schema.md「ロック」）。
 *
 * @param document 引き先になるドキュメント
 * @param name 起点にするノードの名前
 * @returns 自身と祖先のどれもロックと書かれていなければ `none`。ドキュメントに無い名前も
 *   `none`
 */
function outermostLockedName(
  document: DesignDocument,
  name: string,
): Option<string> {
  const selfAndAncestors = [
    name,
    ...DesignDocument.collectAncestorNames(document, name),
  ];
  const lockedItself = selfAndAncestors.filter((candidate) =>
    holdsForSelf(document, candidate, LockedItself),
  );

  return ArrayEx.last(lockedItself);
}

/**
 * 名前で指したものと、それを包んでいるノード・artboard の角度を、自分から外側へ並べたもの。
 * artboard で止める。
 *
 * @param document 引き先になるドキュメント
 * @param name 起点にする artboard / ノードの名前
 * @returns 自分から外側への角度の並び。自分か包んでいるもののどれかの角度が引けないとき
 *   （`rotationOf` が `none`）は `none`
 */
function collectSelfAndAncestorRotations(
  document: DesignDocument,
  name: string,
): Option<readonly Angle[]> {
  const own = DesignDocument.rotationOf(document, name);
  // artboard は誰の子でもないので、親を探す前に止める（探すと木の全体を走る）
  const isArtboard = Option.isSome(DesignDocument.findArtboard(document, name));
  const position = isArtboard
    ? Option.none
    : DesignDocument.findChildPosition(document, name);
  if (!Option.isSome(position)) {
    return Option.map(own, (rotation) => [rotation]);
  }
  return Option.flatMap(own, (rotation) =>
    Option.map(
      collectSelfAndAncestorRotations(document, position.value.parentName),
      (outer) => [rotation, ...outer],
    ),
  );
}

/**
 * ノードの描き方を決める props（`rootNodeOf` のルートの props）。
 *
 * @param document 参照先の部品を引くドキュメント
 * @param node props を読むノード
 * @returns そのノードの props。参照先の部品が無いインスタンスは `none`
 */
function rootPropsOf(document: DesignDocument, node: Node): Option<Props> {
  return Option.map(rootNodeOf(document, node), Node.propsOf);
}

/**
 * ノードが描かれるときのルート。プリミティブは自身、部品インスタンスは上書きを当てた部品の根
 * （参照ノード直下のインスタンス自身の値は含まない）。
 *
 * @param document 参照先の部品を引くドキュメント
 * @param node ルートを読むノード
 * @returns プリミティブならそのノード。インスタンスなら、上書きを当ててインスタンスの名前を
 *   付けた部品の根。参照先の部品が無いインスタンスは `none`
 */
function rootNodeOf(
  document: DesignDocument,
  node: Node,
): Option<PrimitiveNode> {
  if (Node.isPrimitive(node)) {
    return Option.some(node);
  }
  return Option.map(
    ComponentSet.get(document.components, node.ref),
    (component) =>
      Component.toNode(
        Component.applyOverrides(component, node.ref, node.overrides ?? {}),
        node.name,
      ),
  );
}

// ここから下の `collect*Errors` は、`collectErrors` がどの部品・artboard・名前を検証するかを辿る走査。

/**
 * 1 ノード分の props のエラーを、未知の型・スキーマ照合・最小 / 最大の逆転の順で集める。
 *
 * @param nodeName エラーの位置に使うノード名
 * @param typed 照らす対象の型名と props（props が未設定なら空として扱う）
 * @param tokens トークン参照の解決に使うトークン一式
 * @returns 型が未知なら unknown-type の 1 件だけ。それ以外は宣言違反・値域違反と、軸ごとの
 *   最小 / 最大の逆転のエラーの並び
 */
function collectTypedPropErrors(
  nodeName: string,
  typed: Readonly<{ type: string; props?: Props }>,
  tokens: TokenSet,
): readonly DesignDocumentValidationError[] {
  if (!PrimitiveSchema.isPrimitiveType(typed.type)) {
    return [
      DesignDocumentValidationError.fromUnknownType({
        nodeName,
        type: typed.type,
      }),
    ];
  }
  const props = typed.props ?? {};
  const schema: PrimitiveSchema = PrimitiveSchema.forType(typed.type);
  const schemaErrors = PropDefinitionRecord.collectErrors(
    schema.props,
    props,
    tokens,
  ).map((error) =>
    DesignDocumentValidationError.fromPropError(error, nodeName),
  );
  const invertedLimitErrors = Size.collectInvertedLimitAxes(
    ResolvedProps.resolve(typed.type, props),
  ).map((axis) =>
    DesignDocumentValidationError.fromInvertedLimitAxis(axis, nodeName),
  );
  return [...schemaErrors, ...invertedLimitErrors];
}

/**
 * ノードとその子孫のプリミティブについて、スキーマ照合・最小 / 最大の逆転・子を並べない
 * 親の下の `fill` のエラーをノードごとにこの順で集める（走査は `Node` が持つ）。
 *
 * 部品インスタンスの中身は対象外で、検証が見るのは**定義時点の props** だけ（中身は部品の
 * 定義として照らされる）。
 *
 * @param node 起点のノード
 * @param tokens トークン参照の解決に使うトークン一式
 * @param parentProps このノードを収めている親の props。親を引数で要求するので、親が決まらない
 *   位置（部品のルート）はそもそも呼ばれない
 * @returns 自身と子孫のプリミティブについて、スキーマ照合・最小 / 最大の逆転・子を並べない
 *   親の下の `fill` のエラーの並び（部品インスタンスは空）
 */
function collectNodeErrors(
  node: Node,
  tokens: TokenSet,
  parentProps: Props,
): readonly DesignDocumentValidationError[] {
  return Node.collectNestedPrimitives(node, parentProps).flatMap((nested) => {
    const nodeName = nested.node.name;
    const typedPropErrors = collectTypedPropErrors(
      nodeName,
      nested.node,
      tokens,
    );
    const fillErrors = Size.collectFillAxesInFreeParent(
      nested.node.props ?? {},
      Layout.fromProps(nested.parentProps),
    ).map((axis) =>
      DesignDocumentValidationError.fromFillAxisInFreeParent(axis, nodeName),
    );
    return [...typedPropErrors, ...fillErrors];
  });
}

/**
 * 部品インスタンス 1 件の、部品参照の違反と、参照ノード直下のインスタンス自身の値を
 * `RefOwnPropDefinitions` に照らしたエラーを、位置を付けて集める。
 *
 * @param context 部品とトークンの一式
 * @param refNode 検証するインスタンス
 * @returns 参照の違反、続いてインスタンス自身の値のエラーの並び
 */
function collectRefNodeErrors(
  context: ReferenceContext,
  refNode: RefNode,
): readonly DesignDocumentValidationError[] {
  const violationErrors = ReferenceContext.collectInstanceViolations(
    context,
    refNode,
  ).map((violation) =>
    DesignDocumentValidationError.fromInstanceViolation(violation, refNode),
  );
  const refOwnPropErrors = PropDefinitionRecord.collectErrors(
    RefOwnPropDefinitions,
    Node.refOwnPropsOf(refNode),
    context.tokens,
  ).map((error) =>
    DesignDocumentValidationError.fromPropError(error, refNode.name),
  );
  return [...violationErrors, ...refOwnPropErrors];
}

/**
 * ノードとその子孫に含まれる部品インスタンスのエラーを、位置を付けて集める（走査は `Node`
 * が持つ）。
 *
 * @param context 部品とトークンの一式
 * @param node 起点のノード
 * @returns 自身と子孫のインスタンスについて、位置の付いたエラーの並び
 */
function collectNodeRefErrors(
  context: ReferenceContext,
  node: Node,
): readonly DesignDocumentValidationError[] {
  return Node.collectRefNodes(node).flatMap((refNode) =>
    collectRefNodeErrors(context, refNode),
  );
}

/**
 * 部品の publicProps が宣言している binding をすべて照らす（判定は `ComponentBinding` が持つ）。
 *
 * @param components 部品一式
 * @param named 検証する部品と、エラーの位置に使うその名前
 * @returns 公開 prop ごとの、位置の付いたエラーの並び
 */
function collectBindingErrors(
  components: ComponentSet,
  named: NamedComponent,
): readonly DesignDocumentValidationError[] {
  return Component.publicPropNames(named.component).flatMap(
    (publicPropName) => {
      const binding = Component.binding(named.component, publicPropName);
      if (!Option.isSome(binding)) {
        return [];
      }
      const violation = ComponentBinding.violation(
        components,
        ComponentBinding.create(named.name, binding.value),
      );
      if (!Option.isSome(violation)) {
        return [];
      }
      return [
        DesignDocumentValidationError.fromBindingViolation(
          violation.value,
          { component: named.name, prop: publicPropName },
          binding.value,
        ),
      ];
    },
  );
}

/**
 * 部品1件の props（スキーマ照合と、ルート自身の最小 / 最大の逆転）・子ノード・公開 prop の
 * 宣言名・binding・参照・中のインスタンス自身の値のエラーを集める。
 *
 * @param context 部品とトークンの一式
 * @param named 検証する部品と、エラーの位置に使うその名前
 * @returns 位置の付いたエラーの並び
 */
function collectComponentErrors(
  context: ReferenceContext,
  named: NamedComponent,
): readonly DesignDocumentValidationError[] {
  const { name, component } = named;
  const children = component.children ?? [];
  const propErrors = collectTypedPropErrors(name, component, context.tokens);
  const childErrors = children.flatMap((child) =>
    collectNodeErrors(child, context.tokens, component.props ?? {}),
  );
  const publicPropNameErrors = Component.collectInvalidPublicPropNames(
    component,
  ).map((publicPropName) =>
    DesignDocumentValidationError.fromInvalidPublicPropName({
      component: name,
      prop: publicPropName,
    }),
  );
  const bindingErrors = collectBindingErrors(context.components, named);
  const refErrors = children.flatMap((child) =>
    collectNodeRefErrors(context, child),
  );
  return [
    ...propErrors,
    ...childErrors,
    ...publicPropNameErrors,
    ...bindingErrors,
    ...refErrors,
  ];
}

/**
 * artboard 1件の props・子ノード・参照・中のインスタンス自身の値のエラーを集める。
 *
 * artboard 自身の最小 / 最大の逆転は見ない。サイズは `Artboard.boxProps` で `fixed` に固定され
 * 描画に効かず、Box として解決すると既定の `hug` 扱いになって誤検出するため。
 *
 * @param context 部品とトークンの一式
 * @param artboard 検証する artboard
 * @returns 位置の付いたエラーの並び
 */
function collectArtboardErrors(
  context: ReferenceContext,
  artboard: Artboard,
): readonly DesignDocumentValidationError[] {
  // 照らす先が `Artboard.propDefinitions()` ではなく Box スキーマなので、デフォルト解決も
  // Box の既定（`overflow: visible`）で行う。Box の既定はすべて enum で artboard の
  // 上書き（`clip`）も値域内なので今は差が出ないが、artboard 固有の既定がトークンを
  // 指した時点で食い違う（`Artboard.propDefinitions()` を使うと、読み捨てると決めた
  // `widthMode` などが unknown-prop になる。docs/03「前提」）
  const propErrors = PropDefinitionRecord.collectErrors(
    BoxSchema.props,
    artboard.props ?? {},
    context.tokens,
  ).map((error) =>
    DesignDocumentValidationError.fromPropError(error, artboard.name),
  );
  const childErrors = artboard.children.flatMap((child) =>
    collectNodeErrors(
      child,
      context.tokens,
      // artboard 固有の既定を被せた props から読む。`Artboard.propDefinitions()` が
      // `layout` の既定を差し替えたときに、描画とここで違う親を見ないようにするため
      Artboard.boxProps(artboard),
    ),
  );
  const refErrors = artboard.children.flatMap((child) =>
    collectNodeRefErrors(context, child),
  );
  return [...propErrors, ...childErrors, ...refErrors];
}

/**
 * ドキュメント全体の名前（部品・artboard・ノード・トークン）のエラーを集める。
 *
 * @param document 検証するドキュメント
 * @returns 欠落・識別子違反・重複・トークン名の規則違反・塗り用の 2 種別での名前の衝突の順に
 *   連ねた、名前のエラーの並び
 */
function collectNameErrors(
  document: DesignDocument,
): readonly DesignDocumentValidationError[] {
  const nameViolationErrors = DocumentNames.collectNameViolations(
    document.components,
    document.artboards,
  ).map(DesignDocumentValidationError.fromNameViolation);
  const duplicateNameErrors = DocumentNames.duplicatedNames(
    documentNamesOf(document),
  ).map(DesignDocumentValidationError.fromDuplicatedName);
  const tokenNameErrors = TokenSet.collectInvalidNameRefs(document.tokens).map(
    DesignDocumentValidationError.fromInvalidNameRef,
  );
  const paintNameConflictErrors = TokenSet.collectPaintNameConflicts(
    document.tokens,
  ).map(DesignDocumentValidationError.fromPaintNameConflict);
  return [
    ...nameViolationErrors,
    ...duplicateNameErrors,
    ...tokenNameErrors,
    ...paintNameConflictErrors,
  ];
}

/**
 * ドキュメントのコンパニオンオブジェクト。ツリーの探索・編集は `NodeTree`、名前の規則は
 * `DocumentNames`、部品への変換は `Component`、版ごとの JSON 表現は `v1/` が持ち、ここは
 * 「どの artboard・どの部品を相手にするか」を決める。ドキュメントの違反を集めるのは `collectErrors`。
 */
export const DesignDocument = {
  /**
   * 材料からドキュメントを組み立てる。仕様に適合するかは見ない（`collectErrors` の担当）。
   *
   * @param params ドキュメントの材料。`formatVersion` は名乗る形式版で、省くと現在の版
   *   （`FormatVersion.Current`）。`tokens` はトークン一式で、省くと空の `TokenSet`。
   *   `components` は部品名をキーにした部品定義で、省くと空。`artboards` は並べる順の
   *   artboard で、省くと空
   * @returns 省いたフィールドを既定値で埋めたドキュメント
   */
  create(params: {
    formatVersion?: FormatVersionOf<1>;
    tokens?: TokenSet;
    components?: ComponentSet;
    artboards?: readonly Artboard[];
  }): DesignDocument {
    return {
      formatVersion: params.formatVersion ?? FormatVersion.Current,
      tokens: params.tokens ?? TokenSet.empty(),
      components: params.components ?? {},
      artboards: params.artboards ?? [],
    };
  },

  /**
   * 雛形から新規ドキュメントを作る（docs/04-tokens.md「新規ドキュメントテンプレート」）。
   * artboards は空で始まる（描く対象はユーザーが足す）。
   *
   * @param template 新規ドキュメントの雛形
   * @returns 雛形のトークンと部品を持ち、現在の版を名乗る、artboard が 0 枚のドキュメント
   */
  createFromTemplate(template: DocumentTemplate): DesignDocument {
    return DesignDocument.create({
      tokens: template.tokens,
      components: template.components,
    });
  },

  /**
   * ドキュメントが名乗る形式版が、アプリにとってどういう関係にあるか。
   *
   * @param document 形式版を見るドキュメント
   * @returns 現在の版と比べた `FormatVersion.compatibility` の答え。型が major を 1 に
   *   固定しているので `needs-migration` にはならない
   */
  compatibility(document: DesignDocument): FormatVersionCompatibility {
    return FormatVersion.compatibility(document.formatVersion);
  },

  /**
   * 現在の形式を名乗るドキュメントにする。
   * 書き出しは常に現在の形式で行う（旧形式へのダウングレード書き出しは持たない・
   * マイグレーションは一方向）ため、書き出す値はこれを通したものになる。
   *
   * @param document 書き出す前のドキュメント
   * @returns 中身はそのままで、`formatVersion` だけを現在の版にしたドキュメント
   */
  withCurrentFormatVersion(document: DesignDocument): DesignDocument {
    return { ...document, formatVersion: FormatVersion.Current };
  },

  /**
   * JSON のデータモデルからドキュメントを組み立てる。
   * どのフィールドをどう読むかは版ごとの知識なので、現在の版のモジュールが持つ。
   *
   * @param cursor ファイルから読んだ JSON の値と、その位置
   * @returns `DesignDocumentV1.fromJson` の結果そのまま（失敗の条件もそちら）
   */
  fromJson(cursor: JsonCursor): JsonDecoded<DesignDocument> {
    return DesignDocumentV1.fromJson(cursor);
  },

  /**
   * ドキュメントを JSON のデータモデルへ落とす。表現は現在の版のモジュールが持つ。
   *
   * @param document 書き出すドキュメント
   * @returns `DesignDocumentV1.toJson` の結果そのまま。`formatVersion` はドキュメントが
   *   名乗る版のまま書く
   */
  toJson(document: DesignDocument): JsonObject {
    return DesignDocumentV1.toJson(document);
  },

  /**
   * 2 つのドキュメントが同じ中身か。ファイルに書き出す形（`toJson`）どうしで比べる。
   *
   * 参照ではなく中身を見るのは、編集の関数が中身を変えなくても新しい参照を返すことがあるため。
   *
   * @param document 比べるドキュメント
   * @param other 比べるドキュメント
   * @returns 同じ参照か、`toJson` の結果がキーの並びを除いて等しければ true
   */
  isSameContent(document: DesignDocument, other: DesignDocument): boolean {
    if (document === other) {
      return true;
    }
    return Json.equals(
      DesignDocument.toJson(document),
      DesignDocument.toJson(other),
    );
  },

  /**
   * ツリー上の位置へノードを挿入する。
   * 位置は「どの親の何番目か」で指すので、親が子を持てない・親が居ない・
   * index が範囲外、のいずれでも失敗しうる。
   *
   * @param document 挿入先のドキュメント
   * @param at 挿入する位置。親は artboard でもノードでもよく、`index` は挿入する前の子の
   *   並びで見た位置（子の数と同じなら末尾）
   * @param node 挿入するノード。自分と子孫の名前は付け替えない（既にある名前と衝突しうる
   *   複製を挿すなら `insertNodeCopies`）
   * @returns 挿入したドキュメント。親の名前が artboard にも artboard 配下のノードにも無い
   *   （部品定義の中のノードも含む）なら `parent-not-found`、親が参照ノードか、スキーマが
   *   子を認めていないプリミティブなら `children-not-allowed`、`index` が 0 以上子の数以下の整数でなければ
   *   `index-out-of-range`。位置の条件を満たしたうえで、単一名前空間に新しい重複ができるなら
   *   その名前の `duplicate-name`（`DocumentNames.newlyDuplicatedNames` の先頭）。名前が
   *   重複した不正なドキュメントでは `findChildren` が返す並びへ挿す（artboard の名前を
   *   先に当て、ノードは `findNode` が返すもの）
   */
  insertNode(
    document: DesignDocument,
    at: ChildPosition,
    node: Node,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return rejectNewlyDuplicatedNames(
      document,
      insertIntoParent(document, at, node),
    );
  },

  /**
   * 複数のノードの複製を、ツリー上の位置から並べて挿入する（docs/06-ui.md「編集操作の一覧」と
   * 「複数選択」のコピー & ペースト）。
   *
   * @param document 挿入先のドキュメント
   * @param at 1 件目を挿す位置（`insertNode` と同じ）。2 件目以降はその後ろへ続ける
   * @param nodes 複製元のノード。渡した順に並ぶ。自分と子孫の名前は 1 件ずつ、そのときの
   *   ドキュメントと衝突しない名前へ付け替える（docs/01-file-format.md「ノードの識別（name）」）
   *   ので、複製どうしでも衝突しない
   * @returns すべての複製を挿入したドキュメント。位置の条件で `insertNode` と同じ `err` に
   *   なり、そのときは何も挿さない。付け替えてから挿すので `duplicate-name` にはならない
   */
  insertNodeCopies(
    document: DesignDocument,
    at: ChildPosition,
    nodes: NonEmptyArray<Node>,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const positionedNodes = nodes.map((node, shift) => ({
      node,
      at: { ...at, index: at.index + shift },
    }));
    return ArrayEx.reduceUntilErr(
      positionedNodes,
      document,
      (current, positioned) =>
        insertNodeCopy(current, positioned.at, positioned.node),
    );
  },

  /**
   * 名前で指したノードそれぞれの複製を、それぞれ同じ親の中の直後へ挿す（docs/06-ui.md
   * 「編集操作の一覧」と「複数選択」の複製）。複製するのは指したものの最上位
   * （`findOutermostNodes`）で、自分と子孫の名前はドキュメントと衝突しない名前へ付け替える。
   *
   * `Result` にはしない。`none` は失敗ではなく写す相手（`findOutermostNodes`）の在否なので、
   * そこへ当てる失敗の種類を足すことになる。
   *
   * @param document 挿入先のドキュメント
   * @param names 複製元のノードの名前。祖先が同じ並びにある名前は祖先と一緒に複製されるので
   *   落とし、重複は 1 つとして扱う
   * @returns 複製を挿したドキュメントと、複製の根に付いた名前（最上位を指した順）。
   *   `findOutermostNodes` が `none` のときは `none` で、何も複製しない
   */
  insertCopiesAfter(
    document: DesignDocument,
    names: readonly string[],
  ): Option<InsertedCopies> {
    const nodes = DesignDocument.findOutermostNodes(document, names);
    if (!Option.isSome(nodes)) {
      return Option.none;
    }
    const initial: InsertedCopies = { document, copyNames: [] };
    // 見つかったノードだけを指すので `insertCopyAfter` は err にならない
    const inserted = ArrayEx.reduceUntilErr(
      nodes.value,
      initial,
      (current, node) =>
        Result.map(insertCopyAfter(current.document, node.name), (copy) => ({
          document: copy.document,
          copyNames: [...current.copyNames, copy.copyName],
        })),
    );
    return Interop.toOption(inserted);
  },

  /**
   * 名前で指したノードをツリーから取り除く。
   *
   * @param document 取り除く先のドキュメント
   * @param name 取り除くノードの名前。配下ごと取り除く
   * @returns 取り除いたドキュメント。`replaceNode` と同じ条件で `node-not-found` になり、
   *   名前が重複した不正なドキュメントでも `replaceNode` と同じ相手（`findNode` が返す
   *   ノード）だけを取り除く
   */
  removeNode(
    document: DesignDocument,
    name: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return updateSiblingsOfNode(document, name, (siblings) =>
      NodeTree.spliceByName(siblings, name, []),
    );
  },

  /**
   * パレットに並べる部品の一覧。組み立ての規則は `ComponentSet` が持ち、ここは
   * 「部品の外側にある木はどれか」を渡す調停だけを行う（`documentNamesOf` と同じ形）。
   *
   * @param document 部品と、部品の外側にある木の出どころになるドキュメント
   * @returns 部品 1 つにつき 1 件のパレット項目。外側の木として渡すのは artboard の直下の
   *   子（とその子孫）で、並びと数え方は `ComponentSet.assets`
   */
  componentAssets(document: DesignDocument): readonly ComponentAsset[] {
    return ComponentSet.assets(
      document.components,
      document.artboards.flatMap((artboard) => artboard.children),
    );
  },

  /**
   * その部品を指しているインスタンスの名前（UI 案 docs/Design Composer.html の
   * `Select all N instances`）。走査は `Node` が持ち、ここは artboard を跨ぐ調停だけを行う。
   *
   * 見るのは artboard の配下だけ。部品定義の中にある参照ノードはキャンバスには描かれるが
   * ドキュメントの木には無いので選択の対象にならない（`EditorState.select` と同じ線引き）。
   *
   * `componentAssets` の使用数が部品定義の中の参照も数えるのに対し、こちらが数えないのは
   * このため（同じ部品でも 2 つの数が食い違いうる / docs/06-ui.md「選択」）。
   *
   * @param document 走査するドキュメント
   * @param componentName 参照先として探す部品の名前
   * @returns その部品を指すインスタンスの名前。1 つも無ければ空
   */
  collectInstanceNames(
    document: DesignDocument,
    componentName: string,
  ): readonly string[] {
    return document.artboards.flatMap((artboard) =>
      artboard.children.flatMap((node) =>
        Node.collectInstanceNames(node, componentName),
      ),
    );
  },

  /**
   * 並んでいる artboard すべての名前。
   *
   * キャンバスに描かれているものを名前で引く側（文書全体を画面へ収めるズーム）が、
   * artboard の中身に立ち入らずに「全体とはどれか」を受け取れるようにする。
   *
   * @param document 名前の出どころになるドキュメント
   * @returns 配列順そのままの artboard 名。1 枚も無ければ空
   */
  collectArtboardNames(document: DesignDocument): readonly string[] {
    return document.artboards.map((artboard) => artboard.name);
  },

  /**
   * すべての artboard の**直下の子**の名前と、画面上の向き（範囲選択が選びうる相手と、
   * その当たり判定に使う向き）。
   *
   * 直下だけで止めるのは、キャンバスから選べる階層がそこだから（掘るのはダブルクリック
   * の担当 / docs/06-ui.md「キャンバスのクリックが選ぶ階層」）。孫まで集めると、範囲で払
   * ったときにクリックとは違う階層が選ばれる。
   *
   * 参照先の部品が無いインスタンスは向きが決まらないので外す。そのドキュメントはコンパイル
   * 全体が失敗してキャンバスに名前の付いた要素が描かれないので、外しても選ばれる相手は変わらない。
   *
   * @param document 走査するドキュメント
   * @returns artboard の並び順・子の並び順のままの名前と、artboard と子の角度の合計
   *   （`totalRotationOf` と同じ値）。1 つも無ければ空
   */
  collectArtboardChildRotations(
    document: DesignDocument,
  ): readonly NamedRotation[] {
    return document.artboards.flatMap((artboard) => {
      const outer = Rotation.fromProps(Artboard.boxProps(artboard));
      return artboard.children.flatMap((child) => {
        const own = rootPropsOf(document, child);
        return Option.isSome(own)
          ? [
              {
                name: child.name,
                rotation: Angle.sum([Rotation.fromProps(own.value), outer]),
              },
            ]
          : [];
      });
    });
  },

  /**
   * 名前で artboard を引く。名前は単一名前空間なので artboard 名も一意に決まる。
   *
   * @param document 引き先になるドキュメント
   * @param name 引きたい artboard の名前
   * @returns その名前の artboard。無ければ（ノードの名前も含む）`none`。名前が重複した
   *   不正なドキュメントでは並びで先にある 1 枚
   */
  findArtboard(document: DesignDocument, name: string): Option<Artboard> {
    return Option.map(
      artboardIndexNamed(document, name),
      (index) => document.artboards[index],
    );
  },

  /**
   * その名前のものが載っている artboard。artboard 自身の名前ならその artboard、ノードの
   * 名前ならそれを含む artboard（子孫まで辿る）で、どちらでもなければ `none`。
   *
   * 名前は単一名前空間なので答えは一意に決まる。
   *
   * @param document 引き先になるドキュメント
   * @param name artboard かノードの名前
   * @returns その名前のものが載っている artboard。部品定義の中のノードの名前は `none`。
   *   名前が重複した不正なドキュメントでは artboard 自身の名前を先に当て、次に並びで先に
   *   あるノードを含む artboard を返す
   */
  findOwningArtboard(document: DesignDocument, name: string): Option<Artboard> {
    const named = DesignDocument.findArtboard(document, name);
    if (Option.isSome(named)) {
      return named;
    }
    // 走査そのものは `artboardIndexOfNode` が持つ（同じ探索を 2 つ書かない）
    return Option.map(
      artboardIndexOfNode(document, name),
      (index) => document.artboards[index],
    );
  },

  /**
   * 名前で指したもの（artboard またはノード）の子の並び。
   *
   * artboard は常に子を持てるので必ず並びを持つ。子を持てないノード（参照ノードと、スキーマが子を認めていないプリミティブ）と
   * ドキュメントに無い名前は「子の並びが無い」ので `none`。
   * 「子を持てない」（`none`）と「子が 0 件」（`some([])`）は別のことなので区別する。
   *
   * @param document 引き先になるドキュメント
   * @param name 子の並びを知りたい artboard / ノードの名前
   * @returns 子の並び。名前が重複した不正なドキュメントでは artboard を優先し、ノードは
   *   `findNode` が見つけたものの子
   */
  findChildren(
    document: DesignDocument,
    name: string,
  ): Option<readonly Node[]> {
    const artboard = DesignDocument.findArtboard(document, name);
    if (Option.isSome(artboard)) {
      return Option.some(artboard.value.children);
    }
    return Option.flatMap(DesignDocument.findNode(document, name), (node) =>
      NodeTree.allowsChildren(node)
        ? Option.some(Node.children(node))
        : Option.none,
    );
  },

  /**
   * その名前が指す artboard / ノードを、子を持てるものとして Box の props で読む。
   *
   * artboard は常に子を持てる。ノードで子を持てるのは Box だけで、並ぶ向きもその
   * `layout` prop で決まる（docs/03-schema.md）。
   *
   * @param document 名前の引き先になるドキュメント
   * @param name 読みたい artboard / ノードの名前
   * @returns 解決した Box の props。ドキュメントに無い名前と、子を持てないノード
   *   （参照ノードと、スキーマが子を認めていないプリミティブ）なら `none`
   */
  boxPropsOf(
    document: DesignDocument,
    name: string,
  ): Option<ResolvedProps<"Box">> {
    const artboard = DesignDocument.findArtboard(document, name);
    if (Option.isSome(artboard)) {
      return Option.some(Artboard.boxProps(artboard.value));
    }
    return Option.flatMap(DesignDocument.findNode(document, name), (node) => {
      const holdsChildren =
        Node.isPrimitive(node) && NodeTree.allowsChildren(node);
      return holdsChildren
        ? Option.some(ResolvedProps.resolve("Box", node.props ?? {}))
        : Option.none;
    });
  },

  /**
   * その名前のものの子として足すときの位置（並びの末尾）。
   *
   * 足せるかどうかは子の並びを持つかどうかと同じなので `findChildren` に乗せる。挿入の可否は
   * 木の形で決まるためここが答え、UI が `allowsChildren` を見に行かない。
   *
   * @param document 引き先になるドキュメント
   * @param parentName 子を足したい artboard / ノードの名前
   * @returns その名前と、今の子の数を `index` にした位置。`findChildren` が `none` になる
   *   名前は `none`
   */
  appendPositionOf(
    document: DesignDocument,
    parentName: string,
  ): Option<ChildPosition> {
    return Option.map(
      DesignDocument.findChildren(document, parentName),
      (children) => ({ parentName, index: children.length }),
    );
  },

  /**
   * 選んでいるものを起点にノードを足すときの位置（docs/06-ui.md「編集操作の一覧」の挿入・
   * ペースト、docs/03-schema.md「ロック」）。
   *
   * @param document 引き先になるドキュメント
   * @param name 選んでいる artboard / ノードの名前
   * @returns 自身も祖先もロックしていない Box と artboard は子の末尾。自身か祖先がロック
   *   している Box は、自身と祖先のうちロックしている最も外側のノードの直後。子を持てない
   *   もの（部品インスタンス・子を認めないプリミティブ）はロックに依らず `none`、無い名前も
   *   `none`
   */
  insertPositionOf(
    document: DesignDocument,
    name: string,
  ): Option<ChildPosition> {
    const append = DesignDocument.appendPositionOf(document, name);
    if (!Option.isSome(append)) {
      return Option.none;
    }
    const locked = outermostLockedName(document, name);
    if (!Option.isSome(locked)) {
      return append;
    }
    return Option.map(
      DesignDocument.findChildPosition(document, locked.value),
      ChildPosition.next,
    );
  },

  /**
   * 名前で指したノードが今いる位置を「どの親の何番目か」で引く。
   * artboard 自身は誰の子でもないため位置を持たない（`none`）。
   *
   * @param document 引き先になるドキュメント
   * @param name 位置を知りたいノードの名前
   * @returns 親の名前（artboard の直下なら artboard 名）と、その親の子の並びの中の位置。
   *   部品定義の中のノードと無い名前も `none`。名前が重複した不正なドキュメントでは
   *   `findNode` が返すノードの位置
   */
  findChildPosition(
    document: DesignDocument,
    name: string,
  ): Option<ChildPosition> {
    for (const artboard of document.artboards) {
      const found = NodeTree.childPositionOf(
        Artboard.tree(artboard),
        artboard.name,
        name,
      );
      if (Option.isSome(found)) {
        return found;
      }
    }
    return Option.none;
  },

  /**
   * 名前で指したノードがすべて同じ親の兄弟であるときの、それぞれの位置
   * （docs/06-ui.md「複数選択」の並べ替え・グループ化）。
   *
   * @param document 引き先になるドキュメント
   * @param names 位置を知りたいノードの名前。重複は 1 つとして扱う
   * @returns 親と、小さい順に並べた位置。位置を持たない名前（artboard 自身・部品定義の中の
   *   ノード・無い名前）があれば渡された順で最初のものの `node-not-found`、それが無く親が
   *   2 つ以上あれば `different-parents`
   */
  findSiblingPositions(
    document: DesignDocument,
    names: NonEmptyArray<string>,
  ): Result<SiblingPositions, DesignDocumentEditError> {
    const positionOf = (
      name: string,
    ): Result<ChildPosition, DesignDocumentEditError> =>
      Interop.toResult(DesignDocument.findChildPosition(document, name), {
        kind: "node-not-found",
        name,
      });

    const positions = ArrayEx.mapNonEmptyUntilErr(names, positionOf);

    return Result.flatMap(positions, (collected) =>
      Interop.toResult(SiblingPositions.fromChildPositions(collected), {
        kind: "different-parents",
      }),
    );
  },

  /**
   * 名前で指したノードがすべて同じ親の、絶対配置の兄弟であるときの、それぞれの座標
   * （docs/06-ui.md「キャンバス直接操作」の、複数選択をまとめて運ぶ移動）。
   *
   * @param document 引き先になるドキュメント
   * @param names 座標を知りたいノードの名前。順は問わず、重複は 1 つとして扱う
   * @returns 親と、ツリー順に並べた一員の座標。座標で動かせない名前（`childPlacementOf` が
   *   答えないもの: artboard 自身・部品インスタンス・フロー・無い名前など）が 1 つでもあるか、
   *   親が 2 つ以上あれば `none`
   */
  findSiblingPlacements(
    document: DesignDocument,
    names: NonEmptyArray<string>,
  ): Option<SiblingPlacements> {
    const placedChildOf = (name: string): Option<PlacedChild> =>
      Option.flatMap(DesignDocument.childPlacementOf(document, name), (at) =>
        Option.map(
          DesignDocument.findChildPosition(document, name),
          (position) => ({ name, at, index: position.index }),
        ),
      );

    return Option.flatMap(
      ArrayEx.mapNonEmptyUntilNone(
        ArrayEx.distinctNonEmpty(names),
        placedChildOf,
      ),
      SiblingPlacements.fromPlacedChildren,
    );
  },

  /**
   * 名前で指したノードを包んでいるものの名前を、内側から外側へ並べたもの。
   * 末尾は必ずその artboard になる。
   *
   * artboard は誰の子でもない（`findChildPosition` が `none` を返す）ので、そこで辿るのが止
   * まる。
   *
   * @param document 引き先になるドキュメント
   * @param name 包んでいるものを知りたいノードの名前
   * @returns 親から artboard までの名前。artboard 自身と、ドキュメントに無い名前は空
   */
  collectAncestorNames(
    document: DesignDocument,
    name: string,
  ): readonly string[] {
    const position = DesignDocument.findChildPosition(document, name);
    if (!Option.isSome(position)) {
      return [];
    }
    const parentName = position.value.parentName;
    return [
      parentName,
      ...DesignDocument.collectAncestorNames(document, parentName),
    ];
  },

  /**
   * 名前で指したノードが今どの親の中のどこに置かれているか。**座標で動かせるものだけ**
   * が答えを持つ。
   *
   * @param document 引き先になるドキュメント
   * @param name 置かれている場所を知りたいノードの名前
   * @returns 今いる親と、その親から見た座標。木に無い名前 / 部品インスタンス（props
   *   を持たない）/ スキーマに無い type（props を解決できない）/ フロー / 座標が数値で
   *   ないとき / 親を持たない artboard 自身は `none`
   */
  childPlacementOf(
    document: DesignDocument,
    name: string,
  ): Option<ChildPlacement> {
    const placement = Option.flatMap(
      DesignDocument.findNode(document, name),
      absolutePlacementOf,
    );
    if (!Option.isSome(placement)) {
      return Option.none;
    }
    return Option.map(
      DesignDocument.findChildPosition(document, name),
      (position) => ChildPlacement.create(position.parentName, placement.value),
    );
  },

  /**
   * 名前でノードを引く。artboard 直下だけでなく子孫も辿る。
   *
   * @param document 引き先になるドキュメント
   * @param name 引きたいノードの名前
   * @returns その名前のノード。artboard 自身の名前・部品定義の中のノードの名前・無い名前
   *   は `none`。名前が重複した不正なドキュメントでは、並びで先にある artboard の中で、
   *   深さ優先（自分 → 子 → 次の兄弟）で先に当たったもの
   */
  findNode(document: DesignDocument, name: string): Option<Node> {
    for (const artboard of document.artboards) {
      const found = Artboard.findNode(artboard, name);
      if (Option.isSome(found)) {
        return found;
      }
    }
    return Option.none;
  },

  /**
   * 名前で指したものの最上位のノード（docs/06-ui.md「複数選択」のコピーと複製の対象）。
   *
   * artboard が 1 つでも混ざったら全体を `none` にする。一部だけ写すと貼るまで足りないことに
   * 気づけないので、複数選択の削除と同じく全部か無かにする。
   *
   * @param document 引き先になるドキュメント
   * @param names 指したものの名前。祖先が同じ並びにある名前は落とし、重複は 1 つとして扱う
   * @returns 最上位に残った名前のノードを、渡された順のまま並べたもの。空の並び・最上位に
   *   artboard の名前・部品定義の中のノードの名前・無い名前が入るときは `none`
   */
  findOutermostNodes(
    document: DesignDocument,
    names: readonly string[],
  ): Option<NonEmptyArray<Node>> {
    const outermost = outermostNames(document, names);
    const nodes = outermost.flatMap((name) => {
      const node = DesignDocument.findNode(document, name);
      return Option.isSome(node) ? [node.value] : [];
    });
    return nodes.length === outermost.length
      ? ArrayEx.toNonEmpty(nodes)
      : Option.none;
  },

  /**
   * 並びのうち、artboard 配下のノードとして在る名前だけ（ツリーから選びうる相手）。
   *
   * @param document 名前を引くドキュメント
   * @param names 絞り込む名前の並び
   * @returns `findNode` で引ける名前だけを、渡された順のまま残した並び。artboard 自身の名
   *   前・部品定義の中のノードの名前・無い名前は落ちる
   */
  collectFoundNodeNames(
    document: DesignDocument,
    names: readonly string[],
  ): readonly string[] {
    return names.filter((name) =>
      Option.isSome(DesignDocument.findNode(document, name)),
    );
  },

  /**
   * 名前で指したノードが、自身か包んでいるノードのどれかでロックされているか
   * （docs/03「ロック」。子孫へは書き写さず、祖先を辿って決める）。
   *
   * `isHidden` と違い部品インスタンスは部品の根の値を読まない。読むと、根に書かれた
   * `locking` で同じ部品の全インスタンスが連動してロックされる。
   *
   * @param document 引き先になるドキュメント
   * @param name ロックされているかを知りたいノードの名前
   * @returns 自身か祖先が `locked` なら真。部品インスタンスはインスタンス自身の値（参照
   *   ノード直下の `locking`）で決める。artboard 自身・ドキュメントに無い名前は偽
   */
  isLocked(document: DesignDocument, name: string): boolean {
    return holdsForSelfOrAncestor(document, name, LockedItself);
  },

  /**
   * 名前で指したものが、自身か包んでいるノード・artboard のどれかで非表示になっているか
   * （docs/03「表示 / 非表示」。親を非表示にすれば子孫もまとめて描かれなくなる）。
   *
   * @param document 引き先になるドキュメント
   * @param name 非表示かを知りたい artboard / ノードの名前
   * @returns 自身か祖先が `hidden` なら真。artboard の名前ならその artboard 自身の表示 /
   *   非表示を、部品インスタンスなら上書きを当てた部品の根の値の表示 / 非表示を見る。
   *   ドキュメントに無い名前・参照先の部品が無いインスタンス自身は偽
   */
  isHidden(document: DesignDocument, name: string): boolean {
    return holdsForSelfOrAncestor(document, name, {
      artboard: (artboard) =>
        Visibility.fromProps(Artboard.boxProps(artboard)) ===
        Visibilities.Hidden,
      node: (node) =>
        Option.contains(
          Option.map(rootPropsOf(document, node), Visibility.fromProps),
          Visibilities.Hidden,
        ),
    });
  },

  /**
   * 名前で指した artboard / ノードが、`fixed` の軸に今持っている長さ。artboard は 2 軸とも
   * `fixed` 固定なので常に答える（docs/03-schema.md）。
   *
   * @param document 引き先になるドキュメント
   * @param name 長さを知りたい artboard / ノードの名前
   * @param axis どちらの軸の長さか
   * @returns その軸の長さ。名前が無い / 部品インスタンス / スキーマに無い type /
   *   `hug` `fill` / `fixed` なのに長さも既定も無いときは `none`
   */
  fixedLengthOf(
    document: DesignDocument,
    name: string,
    axis: Axis,
  ): Option<number> {
    const artboard = DesignDocument.findArtboard(document, name);
    if (Option.isSome(artboard)) {
      return Option.some(artboard.value[axis]);
    }
    return Option.flatMap(
      DesignDocument.findNode(document, name),
      (node) => fixedLengthsOfNode(node)[axis],
    );
  },

  /**
   * 名前で指したものの向き（docs/03「回転」）。
   *
   * @param document 引き先になるドキュメント
   * @param name 向きを知りたい artboard / ノードの名前
   * @returns その名前のもの自身の角度。部品インスタンスは上書きを当てた部品の根の角度
   *   （`isHidden` と同じ）。ドキュメントに無い名前・参照先の部品が無いインスタンスは `none`
   */
  rotationOf(document: DesignDocument, name: string): Option<Angle> {
    const artboard = DesignDocument.findArtboard(document, name);
    if (Option.isSome(artboard)) {
      return Option.some(Rotation.fromProps(Artboard.boxProps(artboard.value)));
    }
    return Option.map(
      Option.flatMap(DesignDocument.findNode(document, name), (node) =>
        rootPropsOf(document, node),
      ),
      Rotation.fromProps,
    );
  },

  /**
   * 名前で指したものが画面上で向いている角度。回った Box の中の子は、親と一緒に回ったうえで
   * 自分の分だけさらに回る（`rotate()` は子孫にも効く）。
   *
   * @param document 引き先になるドキュメント
   * @param name 向きを知りたい artboard / ノードの名前
   * @returns 自分と包んでいるノード・artboard の角度の合計を小数点以下 6 桁へ丸めたもの
   *   （`Angle.sum`）。自分か包んでいるもののどれかの角度が引けないとき（`rotationOf` が
   *   `none`）は `none`
   */
  totalRotationOf(document: DesignDocument, name: string): Option<Angle> {
    return Option.map(
      collectSelfAndAncestorRotations(document, name),
      Angle.sum,
    );
  },

  /**
   * 並びのうち、キャンバスで選び・掴みうるノードの名前だけ。`collectFoundNodeNames` で
   * 残る名前から、ロックされているもの（`isLocked`）を落とす。
   *
   * キャンバスから届く名前は、押された位置から辿ったもの（クリック・ドラッグ・右クリック）
   * と範囲に重なったもの（範囲選択）の 2 通りあり、どちらも同じ絞り込みを通す。**綴りを揃
   * えるだけでは定義が 2 箇所に散る**ので、絞り込み自体をここへ 1 つ置く。
   *
   * @param document 名前を引くドキュメント
   * @param names 絞り込む名前の並び
   * @returns 選び・掴みうる名前だけを、渡された順のまま残した並び
   */
  collectUnlockedNodeNames(
    document: DesignDocument,
    names: readonly string[],
  ): readonly string[] {
    return DesignDocument.collectFoundNodeNames(document, names).filter(
      (name) => !DesignDocument.isLocked(document, name),
    );
  },

  /**
   * 名前で指した artboard またはノードの prop を書き換える（docs/06-ui.md「編集操作の一
   * 覧」の props 編集）。名前は単一名前空間なので、artboard とノードのどちらを相手にす
   * るかは名前で決まる。
   *
   * 大きさが変わったときは、直下の絶対配置の子をここで追従させる（`withFollowedChildren`）。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param name 書き換える artboard / ノードの名前
   * @param edit 書き込む prop と値（未設定へ戻す編集も含む）。参照ノードには上書きとして
   *   書く
   * @returns 書き換えたドキュメント。artboard にも artboard 配下のノードにも無い名前
   *   （部品定義の中のノードも含む）は `node-not-found`。名前が重複した不正なドキュメント
   *   では artboard を優先して `findArtboard` が返す 1 枚を、ノードは `findNode` が返す
   *   ものを書き換える。追従させるのは書き換えたノードの子孫そのもので、同じ名前の別の
   *   ノードではない
   */
  applyPropEdit(
    document: DesignDocument,
    name: string,
    edit: PropEdit,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const editedArtboard = updateArtboardNamed(document, name, (artboard) =>
      Artboard.applyPropEdit(artboard, edit),
    );
    if (Option.isSome(editedArtboard)) {
      return Result.ok(editedArtboard.value);
    }
    const found = DesignDocument.findNode(document, name);
    if (!Option.isSome(found)) {
      return Result.err({ kind: "node-not-found", name });
    }
    return DesignDocument.replaceNode(
      document,
      name,
      withFollowedChildren({
        before: found.value,
        after: Node.applyPropEdit(found.value, edit),
      }),
    );
  },

  /**
   * 名前で指した部品インスタンス自身の値（参照ノード直下の値）を書き換える。公開 prop への
   * 上書きは変えない（そちらは `applyPropEdit`）。
   *
   * インスタンス自身の値は大きさに関わらないので、絶対配置の子の追従は通さない。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param name 書き換えるインスタンスの名前
   * @param edit 書き込む prop と値（未設定へ戻す編集も含む）
   * @returns 書き換えたドキュメント。artboard 配下のノードに無い名前（artboard 自身・部品
   *   定義の中のノードも含む）は `node-not-found`、プリミティブのノードは
   *   `ref-node-required`、インスタンス自身の値として持てない prop を指す編集は
   *   `ref-own-prop-not-allowed`
   */
  applyRefOwnPropEdit(
    document: DesignDocument,
    name: string,
    edit: PropEdit,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const edited = Result.flatMap(
      findRefNode(document, name),
      (node): Result<RefNode, DesignDocumentEditError> =>
        Result.mapErr(Node.applyRefOwnPropEdit(node, edit), (props) => ({
          kind: "ref-own-prop-not-allowed",
          name,
          props,
        })),
    );
    return Result.flatMap(edited, (node) =>
      DesignDocument.replaceNode(document, name, node),
    );
  },

  /**
   * 名前で指した artboard またはノードの大きさと位置を変える（docs/06-ui.md「キャンバス
   * 直接操作」のリサイズハンドル）。長さと位置の持ち主が artboard とノードで違うため、
   * 名前で相手を決めてから書き込み先を分ける。
   *
   * ノード側でモードが `fixed` かどうか・座標を持つかどうかは見ない（ハンドルを出す箇所
   * を決めるのはキャンバス側の役目）。絶対配置の子の追従は artboard の経路だけここで起こ
   * す。ノードの経路は `applyPropEdit` を通る。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param name 大きさを変える artboard / ノードの名前
   * @param edit 書き込む長さと、置き直したあとの位置
   * @returns 書き換えたドキュメント。その名前のものが無ければ失敗。位置が書かれるのは
   *   artboard と座標を持つノード（`childPlacementOf` が答えるもの）だけで、フロー配置・
   *   スキーマに無い type のノードには長さだけが書かれる
   */
  resize(
    document: DesignDocument,
    name: string,
    edit: ResizeEdit,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const resizedArtboard = updateArtboardNamed(document, name, (artboard) => {
      const resized = repositionResized(
        edit.lengths.reduce(Artboard.resize, artboard),
        edit,
      );
      const resizes = collectAxisResizes({
        before: fixedLengthsOfArtboard(artboard),
        after: fixedLengthsOfArtboard(resized),
      });
      return Artboard.withTree(
        resized,
        NodeTree.create(followedChildren(resized.children, resizes)),
      );
    });
    if (Option.isSome(resizedArtboard)) {
      return Result.ok(resizedArtboard.value);
    }
    const sizeEdits = edit.lengths.map(AxisLength.toPropEdit);
    const positionEdits = nodePositionPropEdits(document, name, edit.position);
    return applyPropEdits(document, name, [...sizeEdits, ...positionEdits]);
  },

  /**
   * 名前で指した artboard を、キャンバス上の別の位置へ置き直す
   * （docs/06-ui.md「キャンバス直接操作」の移動のうち、artboard の分）。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param name 置き直す artboard の名前
   * @param canvasPosition 置き直したあとの位置。枠の左上を指す
   * @returns 位置を書き換えたドキュメント。その名前の artboard が無ければ失敗
   *   （ノードの名前を渡した場合も artboard ではないので失敗する）
   */
  repositionArtboard(
    document: DesignDocument,
    name: string,
    canvasPosition: Offset,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const repositioned = updateArtboardNamed(document, name, (artboard) =>
      Artboard.withCanvasPosition(artboard, canvasPosition),
    );
    return Option.isSome(repositioned)
      ? Result.ok(repositioned.value)
      : Result.err({ kind: "node-not-found", name });
  },

  /**
   * 名前で指したノードを、親の中の別の座標へ置き直す（docs/06-ui.md「キャンバス直接操作」の
   * 移動のうち、絶対配置のノードの分）。
   *
   * 今いる位置で相手を確かめるので、どの親の子でもない artboard はここで弾かれる（素通しする
   * と artboard の props に効かない `x` / `y` が黙って書かれる）。
   *
   * 指した親が今の親と違えば、**その親の末尾の子へ移してから**座標を書く。絶対配置の兄弟に並
   * び順の意味が薄いためで、移す先が今の親と必ず違うので `ChildPosition.afterRemoving` は要
   * らない。
   *
   * 向きは編集が `some` を持つときだけ書く（親が今と同じでも書く）。書かないかどうかを決めるのは
   * 編集を作る側で、ここは今の向きと比べない。座標と向きは 1 回の編集として書くので、Undo 1 回で
   * 両方が戻る。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param name 置き直すノードの名前
   * @param edit 置き直したあとの親と、その親から見た座標。向きを書き換えるなら、その向き
   * @returns 親と座標（指していれば向きも）を書き換えたドキュメント。その名前のノードが無い（artboard
   *   の名前もノードではない）なら失敗。指した親が子を受け入れられない（無い名前
   *   ・参照ノード・スキーマが子を認めていないプリミティブ）ときと、指した親が自分自身か自分の子孫のときも失敗
   */
  reposition(
    document: DesignDocument,
    name: string,
    edit: RepositionEdit,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const current = DesignDocument.findChildPosition(document, name);
    if (!Option.isSome(current)) {
      return Result.err({ kind: "node-not-found", name });
    }
    const to = edit.to;
    const placementEdits = Placement.toPropEdits(to.placement);
    const rotationEdits = Option.isSome(edit.rotation)
      ? [Rotation.toPropEdit(edit.rotation.value)]
      : [];
    const write = (moved: DesignDocument) =>
      applyPropEdits(moved, name, [...placementEdits, ...rotationEdits]);
    if (ChildPlacement.hasParent(to, current.value.parentName)) {
      return write(document);
    }
    const appended = DesignDocument.appendPositionOf(document, to.parentName);
    if (!Option.isSome(appended)) {
      return Result.err({ kind: "parent-not-found", name: to.parentName });
    }
    return Result.flatMap(
      DesignDocument.moveNode(document, name, appended.value),
      write,
    );
  },

  /**
   * 名前で指したノードをまとめて置き直す（docs/06-ui.md「キャンバス直接操作」の、複数選択を
   * まとめて運ぶ移動）。1 つずつの置き直し方は `reposition` と同じ。
   *
   * 全部通るか何も変えないか。1 つでも受け入れられなければ、それより前の置き直しも書かない。
   * 親を付け替える一員は、渡した順に付け替え先の末尾へ並ぶ。親は一員ごとに違ってよい
   * （同じ親であることは呼び出し側の型が守る）。
   *
   * @param document 書き換える対象を含むドキュメント
   * @param edits 置き直すノードの名前と、書き込む内容。渡した順に当てる
   * @returns すべて置き直したドキュメント。どれか 1 つでも `reposition` が `err` になれば
   *   その `err` で、何も書き換えない
   */
  repositionAll(
    document: DesignDocument,
    edits: NonEmptyArray<NodeRepositionEdit>,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return ArrayEx.reduceUntilErr(edits, document, (current, edit) =>
      DesignDocument.reposition(current, edit.name, edit.edit),
    );
  },

  /**
   * 名前で指したノードを別のノードに差し替える。
   *
   * @param document 差し替える対象を含むドキュメント
   * @param name 差し替えるノードの名前
   * @param node 差し替え後のノード。`name` と違う名前でもよい
   * @returns 差し替えたドキュメント。単一名前空間に新しい重複ができるなら（同じ名前のまま
   *   差し替えるなど出現が増えない編集は、既に重複している名前でも通す）その名前の
   *   `duplicate-name`。artboard 自身の名前・部品定義の中のノードの名前・
   *   無い名前は `node-not-found`。名前が重複した不正なドキュメントでは `findNode` が返す
   *   ノードだけを差し替える
   */
  replaceNode(
    document: DesignDocument,
    name: string,
    node: Node,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return rejectNewlyDuplicatedNames(
      document,
      updateSiblingsOfNode(document, name, (siblings) =>
        NodeTree.spliceByName(siblings, name, [node]),
      ),
    );
  },

  /**
   * 同一の親の中で子を動かす。移動元は「どの親の何番目か」で指す位置なので
   * 移動先は同じ親の中の index だけで決まる（親をまたぐ移動は `moveNode`）。
   *
   * @param document 動かす子を含むドキュメント
   * @param from 動かす子の親と、動かす前の位置
   * @param toIndex 動かしたあとにその子が来る位置（抜いたあとの並びで見た位置と同じ）
   * @returns 動かしたドキュメント。親の条件で `insertNode` と同じ `parent-not-found` /
   *   `children-not-allowed`、`from.index` か `toIndex` が既にある子を指していなければ
   *   `index-out-of-range`（どちらを報告するかは `ArrayEx.moveWithin`）
   */
  reorderNode(
    document: DesignDocument,
    from: ChildPosition,
    toIndex: number,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return updateChildrenOfParent(document, from.parentName, (children) =>
      NodeTree.moveWithin(children, from.index, toIndex),
    );
  },

  /**
   * ノードを取り除き、指した親の子の並びの指した位置へ挿す。
   * 自分自身や自分の子孫を移動先に指定するとツリーが壊れるため、
   * `move-into-descendant` として失敗させる。
   *
   * @param document 移すノードを含むドキュメント
   * @param name 移すノードの名前
   * @param to 移したあとの親と位置。今と同じ親も指せる。`index` は自分を取り除いたあとの
   *   並びで読むので、同じ親の中で取り除く前の子の数（末尾の後ろ）を渡すと
   *   `index-out-of-range` になる（取り除く前の並びで見た位置は
   *   `ChildPosition.afterRemoving` で読み替える）
   * @returns 移したドキュメント。ノードが無い（artboard 自身の名前も含む）なら
   *   `node-not-found`、`to` の親がそのノード自身か子孫なら `move-into-descendant`、挿す
   *   ところで失敗すれば位置の条件で `insertNode` と同じ `err`（名前の検査は通さないので
   *   `duplicate-name` にはならない）
   */
  moveNode(
    document: DesignDocument,
    name: string,
    to: ChildPosition,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const found = DesignDocument.findNode(document, name);
    if (!Option.isSome(found)) {
      return Result.err({ kind: "node-not-found", name });
    }
    const node = found.value;
    if (Node.collectNames(node).includes(to.parentName)) {
      return Result.err({
        kind: "move-into-descendant",
        name,
        parentName: to.parentName,
      });
    }
    // `insertNode` は通さない。取り除いた後と比べるので、既に重複している名前のノードを
    // 移すと出現が増えたように見えて弾かれる
    return Result.flatMap(
      DesignDocument.removeNode(document, name),
      (without) => insertIntoParent(without, to, node),
    );
  },

  /**
   * ノードを部品として切り出し、元の位置をその部品への参照に置き換える。
   * 部品名はドキュメントの単一名前空間に加わるため、規則と衝突の両方をここで見る。
   *
   * 元のノードに書かれたインスタンス自身の値（`locking`）は、値に依らず参照ノードへ移して
   * 部品の根には残さない（`Node.splitRefOwnProps`。docs/03-schema.md「ロック」）。
   *
   * @param document 切り出し元のドキュメント
   * @param name 部品にするノードの名前
   * @param componentName 新しく作る部品に付ける名前
   * @returns 部品が増え、元の位置が参照ノードに変わったドキュメント。
   *   ノードが無い・部品名が識別子の規則を満たさない・部品名が既に使われている・
   *   参照ノードを指しているときは失敗
   */
  createComponent(
    document: DesignDocument,
    name: string,
    componentName: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const found = DesignDocument.findNode(document, name);
    if (!Option.isSome(found)) {
      return Result.err({ kind: "node-not-found", name });
    }
    const unavailable = unusableNameError(document, componentName);
    if (Option.isSome(unavailable)) {
      return Result.err(unavailable.value);
    }
    const node = found.value;
    if (!Node.isPrimitive(node)) {
      return Result.err({ kind: "ref-node-not-supported", name });
    }
    const { root, refOwnProps } = Node.splitRefOwnProps(node);
    const component = Component.fromNode(root);
    const refNode: RefNode = { name, ref: componentName, ...refOwnProps };
    return Result.map(
      DesignDocument.replaceNode(document, name, refNode),
      (replaced) => ({
        ...replaced,
        components: {
          ...replaced.components,
          [componentName]: component,
        },
      }),
    );
  },

  /**
   * 部品インスタンスを定義の中身へ置き換える
   * （docs/06-ui.md「部品化・解除」。`createComponent` の逆向き）。
   *
   * 内側のノード名は既存の名前と衝突しないよう付け替える。
   *
   * @param document 解除元のドキュメント
   * @param name 解除したいインスタンスの名前
   * @returns 参照ノードが実体の木に変わったドキュメント。
   *   ノードが無い・参照ノードでない・参照先の部品が無い・
   *   参照が循環しているときは失敗
   */
  detach(
    document: DesignDocument,
    name: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.flatMap(expandInstance(document, name), (expanded) => {
      /*
       * ここに来る `expanded` は参照ノードを展開したものだけで、その `children` は
       * 必ず配列（部品に子が無ければ空）。`ExpandedNode` の `children?` が省略可能
       * なのは、木の途中に居る子無しのプリミティブのため。
       */
      const children = DocumentNames.renameSubtree(
        documentNamesOf(document),
        expanded.children ?? [],
      );
      const replacement: Node = {
        name: expanded.name,
        type: expanded.type,
        ...(expanded.props !== undefined ? { props: expanded.props } : {}),
        children,
      };
      return DesignDocument.replaceNode(document, name, replacement);
    });
  },

  /**
   * その名前のノードを解除できるか（参照ノードで、参照先を辿りきれる）。
   *
   * `DesignDocument.replaceNode` も `Result` を返すが、探索（`findNode`）と置き換えは同じ
   * `Node.children` の走査を通り、`detach` は自分の名前を変えず子を `renameSubtree` で
   * 付け替えて新しい重複を作らないので、探索できたノードの置き換えは必ず成功する。
   *
   * @param document 解除元のドキュメント
   * @param name 解除したいノードの名前
   * @returns 解除できるなら true
   */
  isDetachable(document: DesignDocument, name: string): boolean {
    return Result.isOk(expandInstance(document, name));
  },

  /**
   * ノードを新しい Box の中へ入れる（docs/06-ui.md「編集操作の一覧」のグループ化・
   * 「複数選択」）。
   *
   * Box は包むノードのうちいちばん前面（並びで後ろ）にいたものの位置へ入り、包むノードを
   * 元の並び順で子にする。1 つなら元のノードが居た位置そのままで、引き継ぐ指定は
   * `groupedBox`。同じ親の兄弟が 2 つ以上なら `groupedSiblingsBox`。それ以外の props は
   * 持たせない（スキーマ既定の `hug` が包んだ中身に合う。親の揃えの `stretch` に引き伸ばされて
   * いた軸だけは `fill`）。`fill` と `stretch` の判定は、部品インスタンスなら参照先の部品の
   * ルート（上書きを当てたもの）で行う。
   *
   * @param document 包む先のドキュメント
   * @param names 包むノードの名前。重複は 1 つとして扱う
   * @param boxName 新しく作る Box に付ける名前
   * @returns 包んだドキュメント。この順で判定し、位置を持たない名前（無い名前・artboard・
   *   部品定義の中のノード）があれば渡された順で最初のものの `node-not-found`、親が違えば
   *   `different-parents`、2 つ以上で絶対配置とフローが混ざれば `mixed-placement`、Box 名が
   *   識別子の規則を満たさなければ `invalid-name`、既に使われていれば `duplicate-name`
   */
  groupIntoBox(
    document: DesignDocument,
    names: NonEmptyArray<string>,
    boxName: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const siblings = DesignDocument.findSiblingPositions(document, names);
    if (!Result.isOk(siblings)) {
      return siblings;
    }

    const { parentName, indices } = siblings.value;
    const parent = writtenParentOf(document, parentName);
    if (!Result.isOk(parent)) {
      return parent;
    }

    const nodes = childrenAt(parent.value.children, indices);
    if (!Result.isOk(nodes)) {
      return nodes;
    }

    const members = ArrayEx.mapNonEmpty(nodes.value, (node) => ({
      node,
      root: rootNodeOf(document, node),
    }));
    const [sole, ...rest] = members;
    const box =
      rest.length === 0
        ? Result.ok(groupedBox(sole, parent.value.props, boxName))
        : groupedSiblingsBox(members, parent.value.props, boxName);
    if (!Result.isOk(box)) {
      return box;
    }

    const unusable = unusableNameError(document, boxName);
    if (Option.isSome(unusable)) {
      return Result.err(unusable.value);
    }

    const at = SiblingPositions.lastAfterRemoving(siblings.value);

    return updateChildrenOfParent(document, parentName, (tree) => {
      const remaining = nodes.value.reduce(
        (current, node) => NodeTree.spliceByName(current, node.name, []),
        tree,
      );

      return NodeTree.insertAt(remaining, at.index, box.value);
    });
  },

  /**
   * Box を外して、その子を Box が居た位置へ戻す（docs/06-ui.md「編集操作の一覧」のグルー
   * プ解除。`groupIntoBox` の逆向き）。
   *
   * 子の名前は単一名前空間で既に一意なので付け替えない。子が 0 件なら Box だけが消える。
   * 子へ返す座標は `freedChildren` のとおり。
   *
   * @param document 外す先のドキュメント
   * @param name 外したい Box の名前
   * @returns Box が居た位置へその子が同じ順で並んだドキュメントと、親へ戻った子の名前。
   *   ノードが無い・artboard を指しているときは `node-not-found`、子を持てないノード
   *   （部品インスタンスと、スキーマが子を認めていないプリミティブ）は
   *   `children-not-allowed`
   */
  ungroupBox(
    document: DesignDocument,
    name: string,
  ): Result<UngroupedBox, DesignDocumentEditError> {
    const found = DesignDocument.findNode(document, name);
    if (!Option.isSome(found)) {
      return Result.err({ kind: "node-not-found", name });
    }
    const box = found.value;
    const holdsChildren = Node.isPrimitive(box) && NodeTree.allowsChildren(box);
    if (!holdsChildren) {
      return Result.err({ kind: "children-not-allowed", name });
    }
    const freed = freedChildren(box);
    return Result.map(
      updateSiblingsOfNode(document, name, (siblings) =>
        NodeTree.spliceByName(siblings, name, freed),
      ),
      (ungrouped) => ({
        document: ungrouped,
        freedNames: freed.map((child) => child.name),
      }),
    );
  },

  /**
   * artboard をドキュメントの指定位置へ挿入する。
   *
   * @param document 挿入先のドキュメント
   * @param index 挿入する位置。artboard の数と同じなら末尾
   * @param artboard 挿入する artboard
   * @returns 挿入したドキュメント。`index` が 0 以上 artboard の数以下の整数でなければ
   *   `index-out-of-range`。位置の条件を満たしたうえで、artboard 名か配下のノードの名前で
   *   単一名前空間に新しい重複ができるならその名前の `duplicate-name`
   *   （`DocumentNames.newlyDuplicatedNames` の先頭）
   */
  insertArtboard(
    document: DesignDocument,
    index: number,
    artboard: Artboard,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const inserted = Result.map(
      Result.mapErr(
        ArrayEx.insertAt(document.artboards, index, artboard),
        (range): DesignDocumentEditError => ({
          kind: "index-out-of-range",
          ...range,
        }),
      ),
      (artboards) => ({ ...document, artboards }),
    );
    return rejectNewlyDuplicatedNames(document, inserted);
  },

  /**
   * 名前で指した artboard をドキュメントから取り除く。
   *
   * @param document 取り除く先のドキュメント
   * @param name 取り除く artboard の名前。配下ごと取り除く
   * @returns 取り除いたドキュメント。その名前の artboard が無ければ（ノードの名前も含む）
   *   `artboard-not-found`。名前が重複した不正なドキュメントでは並びで先にある 1 枚だけを
   *   取り除く
   */
  removeArtboard(
    document: DesignDocument,
    name: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const index = artboardIndexNamed(document, name);
    if (!Option.isSome(index)) {
      return Result.err({ kind: "artboard-not-found", name });
    }
    return Result.ok({
      ...document,
      artboards: [
        ...document.artboards.slice(0, index.value),
        ...document.artboards.slice(index.value + 1),
      ],
    });
  },

  /**
   * 単一名前空間の名前で指したものを取り除く（docs/06-ui.md「編集操作の一覧」の削除と
   * artboard 操作）。artboard ならその 1 枚を配下ごと、そうでなければノードをサブツリー
   * ごと取り除く。
   *
   * 呼び出し側で分けると「選んでいるものが artboard か」の判定が features 層へ出る。
   *
   * @param document 取り除く先のドキュメント
   * @param name 取り除きたい artboard / ノードの名前
   * @returns 取り除いたドキュメント。どちらにも無い名前は `node-not-found`（artboard
   *   でなければノードとして扱うため）
   */
  remove(
    document: DesignDocument,
    name: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Option.isSome(DesignDocument.findArtboard(document, name))
      ? DesignDocument.removeArtboard(document, name)
      : DesignDocument.removeNode(document, name);
  },

  /**
   * 名前で指したものをまとめて取り除く（docs/06-ui.md「複数選択」の削除）。1 つずつの
   * 取り除き方は `remove` と同じ。
   *
   * 祖先が同じ並びにある名前は、祖先と一緒に消えるので取り除く対象から落とす。落とさずに
   * 順に `remove` を当てると、祖先が先に並んだとき子が `node-not-found` になる。
   *
   * @param document 取り除く先のドキュメント
   * @param names 取り除きたい artboard / ノードの名前。重複は 1 つとして扱う
   * @returns すべて取り除いたドキュメント。空の並びならそのまま。どれか 1 つでも取り除け
   *   なければ（`remove` が `err` になる名前があれば）その `err` で、何も取り除かない
   */
  removeAll(
    document: DesignDocument,
    names: readonly string[],
  ): Result<DesignDocument, DesignDocumentEditError> {
    return ArrayEx.reduceUntilErr(
      outermostNames(document, names),
      document,
      (current, name) => DesignDocument.remove(current, name),
    );
  },

  /**
   * 単一名前空間の名前で指したものに別の名前を付ける（docs/06-ui.md「編集操作の一覧」の
   * 名前を変更）。artboard ならその 1 枚、そうでなければノードの名前を付け替える。
   *
   * 参照（`ref` と部品の `publicProps` の binding）は書き換えない。`ref` が指すのは
   * `components` のキー、binding が指すのは部品**内部**のノード名で、どちらもここで指せる
   * 名前（artboard と その配下のノード）にはならないため。
   *
   * 呼び出し側で分けると「選んでいるものが artboard か」の判定が features 層へ出る
   * （`remove` と同じ）。
   *
   * @param document 名前を変える先のドキュメント
   * @param names 今の名前と、新しい名前
   * @returns 名前を変えたドキュメント。新しい名前が識別子の規則を満たさなければ
   *   `invalid-name`、単一名前空間で既に使われていれば `duplicate-name`、今の名前が
   *   artboard にもノードにも無ければ `node-not-found`。名前が重複した不正なドキュメント
   *   では artboard を優先して `findArtboard` が返す 1 枚を、ノードは `findNode` が返す
   *   もの（子孫に同じ名前があってもそれ自身）だけを変える
   */
  rename(
    document: DesignDocument,
    { from, to }: Readonly<{ from: string; to: string }>,
  ): Result<DesignDocument, DesignDocumentEditError> {
    const unusable = unusableNameError(document, to);
    if (Option.isSome(unusable)) {
      return Result.err(unusable.value);
    }
    const renamedArtboard = updateArtboardNamed(document, from, (artboard) => ({
      ...artboard,
      name: to,
    }));
    if (Option.isSome(renamedArtboard)) {
      return Result.ok(renamedArtboard.value);
    }
    const node = DesignDocument.findNode(document, from);
    if (!Option.isSome(node)) {
      return Result.err({ kind: "node-not-found", name: from });
    }
    return DesignDocument.replaceNode(document, from, {
      ...node.value,
      name: to,
    });
  },

  /**
   * artboard を 1 枚抜いて、並びの別の位置へ差し込む。
   *
   * @param document 動かす artboard を含むドキュメント
   * @param fromIndex 動かす artboard の、動かす前の位置
   * @param toIndex 動かしたあとにその artboard が来る位置（抜いたあとの並びで見た位置と
   *   同じ）
   * @returns 動かしたドキュメント。どちらかの位置が既にある artboard を指していなければ
   *   `index-out-of-range`（どちらを報告するかは `ArrayEx.moveWithin`）
   */
  reorderArtboard(
    document: DesignDocument,
    fromIndex: number,
    toIndex: number,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.map(
      Result.mapErr(
        ArrayEx.moveWithin(document.artboards, fromIndex, toIndex),
        (range): DesignDocumentEditError => ({
          kind: "index-out-of-range",
          ...range,
        }),
      ),
      (artboards) => ({ ...document, artboards }),
    );
  },

  /**
   * トークンを追加する（docs/06-ui.md「編集操作の一覧」の tokens 編集）。
   * 名前の規則と一意性（種別の中と塗り用の 2 種別の間）は `TokenSet` が見るので、ここは
   * 「ドキュメントのどこを差し替えるか」だけを担う。
   *
   * @param document 追加先のドキュメント
   * @param token 追加するトークン
   * @returns トークンを足したドキュメント。`TokenSet.add` と同じ条件で `err`
   */
  addToken(
    document: DesignDocument,
    token: Token,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.map(TokenSet.add(document.tokens, token), (tokens) => ({
      ...document,
      tokens,
    }));
  },

  /**
   * トークンの値を差し替える。
   *
   * @param document 差し替える対象を含むドキュメント
   * @param token 差し替え後のトークン。種別と名前で差し替える相手を指す
   * @returns 差し替えたドキュメント。`TokenSet.replace` と同じ条件で `err`
   */
  replaceToken(
    document: DesignDocument,
    token: Token,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.map(TokenSet.replace(document.tokens, token), (tokens) => ({
      ...document,
      tokens,
    }));
  },

  /**
   * トークンの名前を変える。そのトークンを指している prop は書き換えない。
   *
   * @param document 名前を変える対象を含むドキュメント
   * @param ref 名前を変えるトークン
   * @param newName 新しい名前
   * @returns 名前を変えたドキュメント。`TokenSet.rename` と同じ条件で `err`
   */
  renameToken(
    document: DesignDocument,
    ref: TokenRef,
    newName: string,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.map(
      TokenSet.rename(document.tokens, ref, newName),
      (tokens) => ({ ...document, tokens }),
    );
  },

  /**
   * トークンを削除する。そのトークンを指している prop は書き換えない。
   *
   * @param document 削除する対象を含むドキュメント
   * @param ref 削除するトークン
   * @returns 削除したドキュメント。`TokenSet.remove` と同じ条件で `err`
   */
  removeToken(
    document: DesignDocument,
    ref: TokenRef,
  ): Result<DesignDocument, DesignDocumentEditError> {
    return Result.map(TokenSet.remove(document.tokens, ref), (tokens) => ({
      ...document,
      tokens,
    }));
  },

  /**
   * そのトークンを参照している箇所をすべて集める（UI 案 docs/Design Composer.html の
   * `Used by`）。
   *
   * artboard の中を先に、部品定義の中を後に並べる。一覧は先頭の数件しか出さないので、選
   * 択やキャンバスから指し示せるものを先に見せる（UI 案は両者を交互に並べているが、それ
   * を再現できる大域順序が無い）。
   *
   * トークンが実在するかは見ないので、宙に浮いた参照（dangling）も同じ関数で数えられる。
   *
   * @param document 参照元を探すドキュメント
   * @param ref 参照されているかを知りたいトークン
   * @returns `collectCanvasTokenReferrers` の並びの後に
   *   `TokenReferrer.collectInComponents` の並びを続けたもの。1 件も無ければ空
   */
  collectTokenReferrers(
    document: DesignDocument,
    ref: TokenRef,
  ): readonly TokenReferrer[] {
    const canvasReferrers = DesignDocument.collectCanvasTokenReferrers(
      document,
      ref,
    );
    const componentReferrers = TokenReferrer.collectInComponents(
      document.components,
      ref,
    );
    return [...canvasReferrers, ...componentReferrers];
  },

  /**
   * キャンバスに描かれているものの中から、そのトークンを参照している箇所を集める。走るのは
   * artboard とその配下だけで、インスタンスの先の部品定義へは降りない。
   *
   * @param document 参照元を探すドキュメント
   * @param ref 参照されているかを知りたいトークン
   * @returns キャンバス上の参照元の並び。artboard 自身の props も含む
   */
  collectCanvasTokenReferrers(
    document: DesignDocument,
    ref: TokenRef,
  ): readonly TokenReferrer[] {
    return document.artboards.flatMap((artboard) =>
      TokenReferrer.collectInArtboard(document.components, artboard, ref),
    );
  },

  /**
   * ドキュメントの単一名前空間で使われている名前。
   *
   * @param document 名前を集めるドキュメント
   * @returns 部品名・部品定義の中のノード名・artboard 名・artboard 配下のノード名の集合。
   *   同じ名前が何度現れても 1 つに畳まれる
   */
  usedNames(document: DesignDocument): ReadonlySet<string> {
    return DocumentNames.toSet(documentNamesOf(document));
  },

  /**
   * その名前を新しい名前としてこのドキュメントへ加えられるか
   * （識別子の規則を満たし、単一名前空間でまだ使われていない）。
   *
   * 部品化のボタンの可否がこれを見る。`createComponent` を空撃ちして `ok` を
   * 見る形だと、押せるかを知るためだけにドキュメントを 1 つ組み立てることになる。
   *
   * @param document 名前空間の出どころ
   * @param name 新しく加えたい名前
   * @returns 加えられるなら true
   */
  isUsableName(document: DesignDocument, name: string): boolean {
    return !Option.isSome(unusableNameError(document, name));
  },

  /**
   * このドキュメントの単一名前空間と衝突しない名前。衝突する場合は連番を付ける。
   *
   * @param document 名前空間の出どころ
   * @param baseName 付けたい名前。識別子の規則を満たすかは見ない
   * @returns 衝突しなければ `baseName` そのまま、衝突すれば `DocumentNames.uniqueName` が
   *   連番を付けた名前
   */
  uniqueName(document: DesignDocument, baseName: string): string {
    return DocumentNames.uniqueName(documentNamesOf(document), baseName);
  },

  /**
   * ドキュメントが仕様に適合しない箇所をすべて集める。
   *
   * 適合の判定は各ドメイン（`PropDefinitionRecord` / `ReferenceContext` / `ComponentBinding` /
   * `DocumentNames` / `TokenSet` など）が持ち、違反 1 件をエラーにする詰め替えは
   * `DesignDocumentValidationError` が持つ。ここは「どの部品・どの artboard・どの名前を検証対象に
   * するか」の走査を行う。
   *
   * @param document 検証するドキュメント
   * @returns 部品ごとのエラー・artboard ごとのエラー・部品の循環参照・名前のエラー・色トークン
   *   のエラーの順に連ねた並び。適合していれば空
   */
  collectErrors(
    document: DesignDocument,
  ): readonly DesignDocumentValidationError[] {
    const context = ReferenceContext.create(
      document.components,
      document.tokens,
    );

    const componentErrors = ComponentSet.toNamedComponents(
      document.components,
    ).flatMap((named) => collectComponentErrors(context, named));
    const artboardErrors = document.artboards.flatMap((artboard) =>
      collectArtboardErrors(context, artboard),
    );
    const circularErrors = ComponentSet.circularNames(document.components).map(
      DesignDocumentValidationError.fromCircularName,
    );
    const nameErrors = collectNameErrors(document);
    const colorErrors = TokenSet.collectInvalidColorPositions(
      document.tokens,
    ).map(DesignDocumentValidationError.fromInvalidColorPosition);

    return [
      ...componentErrors,
      ...artboardErrors,
      ...circularErrors,
      ...nameErrors,
      ...colorErrors,
    ];
  },
} as const;

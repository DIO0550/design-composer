import type { NonEmptyArray } from "@/types/NonEmptyArray";
import { ArrayEx } from "@/utils/ArrayEx";
import {
  Json,
  type JsonCursor,
  type JsonDecoded,
  type JsonObject,
  type JsonRecordCursor,
} from "@/utils/Json";
import { Option } from "@/utils/Option";
import { RecordEx } from "@/utils/RecordEx";
import { Result } from "@/utils/Result";

/** prop が取りうる値。構造を持つ値は prop にしない（docs/01-file-format.md）。 */
export type PropValue = string | number | boolean;
/** 1 つのノードに設定された props。未設定の prop はキーごと持たない。 */
export type Props = Readonly<Record<string, PropValue>>;

/**
 * props の1件分の設定。prop 名と値は片方だけでは意味を持たない
 * （値が妥当かは prop 名で決まり、報告にも prop 名が要る）ため1つの型にまとめる。
 */
export type PropAssignment = Readonly<{
  name: string;
  value: PropValue;
}>;

/**
 * props への編集1件。値を消す編集(`none`)も同じ操作なので、
 * 設定と消去で別の型に分けない(どちらも「その prop を今どうするか」を表す)。
 *
 * 編集を分けて 2 回適用すると履歴も 2 段になり、1 回の undo で片側しか戻らない。
 */
export type PropEdit = Readonly<{
  names: NonEmptyArray<string>;
  value: Option<PropValue>;
}>;

export const PropEdit = {
  /**
   * 指した prop すべてに同じ値を設定する編集。
   *
   * @param names 設定する prop の名前
   * @param value それらの prop に設定する値
   * @returns `names` のすべてへ `value` を書く編集
   */
  set(names: NonEmptyArray<string>, value: PropValue): PropEdit {
    return { names, value: Option.some(value) };
  },

  /**
   * 指した prop すべてを未設定へ戻す編集。
   * 「未設定」は値が無いことではなくデフォルトが効く状態なので、
   * 空文字や 0 を入れて表さない(`Props.apply` がキーごと落とす)。
   *
   * @param names 未設定へ戻す prop の名前
   * @returns `names` のすべてを未設定へ戻す編集
   */
  clear(names: NonEmptyArray<string>): PropEdit {
    return { names, value: Option.none };
  },

  /**
   * 指した prop のうち書かれているものを、別のノードへ同じ値で書く編集
   * （グループ化で、包むノードの指定を Box へ引き継ぐときなど）。
   *
   * @param props 写し元の props（デフォルト解決済みでないもの。書かれている prop だけを
   *   写すため）
   * @param names 写す prop の名前
   * @returns `names` のうち `props` に書かれているものを 1 件ずつ、同じ値で設定する編集。
   *   1 件も書かれていなければ空
   */
  collectWritten(props: Props, names: readonly string[]): readonly PropEdit[] {
    return names
      .filter((name) => RecordEx.has(props, name))
      .map((name) => PropEdit.set([name], props[name]));
  },
} as const;

/**
 * その値が prop の値（`PropValue`）になれるか。
 *
 * @param value 判定する値
 * @returns 文字列・数値・真偽値なら `true`。それ以外（`null`・配列・オブジェクト等）なら `false`
 */
function isPropValue(value: unknown): value is PropValue {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

/** prop の値の JSON 表現との相互変換。 */
export const PropValue = {
  /**
   * カーソルの位置の値を prop の値として読む。prop の値になれるのはスカラーだけ(構造を持つ値
   * は prop にしない)。
   *
   * @param cursor 読む値と、その位置
   * @returns 文字列・数値・真偽値ならその値。`null`・配列・オブジェクトなら `cursor` の位置を
   *   持つ `invalid-type` の `err`
   */
  fromJson(cursor: JsonCursor): JsonDecoded<PropValue> {
    const value = cursor.value;
    if (isPropValue(value)) {
      return Result.ok(value);
    }
    const actual = value === null ? "null" : typeof value;
    return Json.error(
      "invalid-type",
      cursor.path,
      `expected string, number or boolean but got ${Array.isArray(value) ? "array" : actual}`,
    );
  },
} as const;

/** props の JSON 表現との相互変換と、1 件分の編集の適用。 */
export const Props = {
  /**
   * prop 名をキーとする辞書を props として読む。prop 名がスキーマにあるかは見ない。
   *
   * @param cursor 読む値と、その位置
   * @returns すべての値を読めたら props。失敗の条件は `Json.mapOf` と同じで、値の失敗は
   *   `PropValue.fromJson` の `err`
   */
  fromJson(cursor: JsonCursor): JsonDecoded<Props> {
    return Json.mapOf(cursor, PropValue.fromJson);
  },

  /**
   * prop 名の昇順で書き出す(編集した順に依存させない)。
   *
   * @param props 書き出す props
   * @returns `Json.sortedMap` の並びで、値をそのまま持つオブジェクト
   */
  toJson(props: Props): JsonObject {
    return Json.sortedMap(props, (value) => value);
  },

  /**
   * 1件ずつ扱う消費側のために、設定されている prop を並びへ展開する。
   *
   * @param props 展開する props
   * @returns 設定されている prop ごとの名前と値。並びは `Object.entries` の列挙順
   */
  toAssignments(props: Props): readonly PropAssignment[] {
    return Object.entries(props).map(([name, value]) => ({ name, value }));
  },

  /**
   * 編集を適用した props。値の消去は「未設定に戻す」ことなのでキーごと落とす(デフォルト解
   * 決は未設定かどうかを見るため、`undefined` を値として残せない)。
   *
   * 指した prop はすべて同じ値になる。
   *
   * @param props 編集する前の props
   * @param edit 適用する編集。指す prop 名がスキーマにあるかは見ない
   * @returns 値を設定する編集なら `edit.names` のすべてをその値にした props、消去する編集なら
   *   `edit.names` のキーを落とした props。指されていない prop はそのまま
   */
  apply(props: Props, edit: PropEdit): Props {
    if (Option.isSome(edit.value)) {
      const value = edit.value.value;
      const written = edit.names.map((name) => [name, value] as const);
      return { ...props, ...Object.fromEntries(written) };
    }
    return Object.fromEntries(
      Object.entries(props).filter(([name]) => !edit.names.includes(name)),
    );
  },
} as const;

/**
 * プリミティブのノード。型と props を持ち、スキーマが子を認めている型（`allowsChildren`）
 * なら子を持てる。
 */
export type PrimitiveNode = Readonly<{
  name: string;
  type: string;
  props?: Props;
  children?: readonly Node[];
}>;

/**
 * 参照ノードがインスタンス自身の値として直下に持てる prop の名前（docs/02-data-model.md
 * 「部品参照ノード」）。読み・書き・分割はこの並びの走査で行い、名前を直接書かない。
 */
const RefOwnPropNames = ["locking"] as const;

/** 参照ノードがインスタンス自身の値として直下に持てる prop の名前。 */
export type RefOwnPropName = (typeof RefOwnPropNames)[number];

/** 参照ノード直下に書かれたインスタンス自身の値。未設定の prop はキーごと持たない。 */
export type RefOwnProps = Readonly<Partial<Record<RefOwnPropName, PropValue>>>;

/**
 * 部品のインスタンス。参照先の名前と、公開 prop への上書き（`overrides`）と、それとは別に
 * インスタンス自身の値（`RefOwnProps`）を持つ。
 */
export type RefNode = Readonly<{
  name: string;
  ref: string;
  overrides?: Props;
}> &
  RefOwnProps;

/** ツリーに並ぶノード。プリミティブか部品インスタンスのどちらか。 */
export type Node = PrimitiveNode | RefNode;

/**
 * 部品化するプリミティブを、部品の根になる側と、参照ノードへ移すインスタンス自身の値に
 * 分けたもの。
 */
export type RefOwnPropsSplit = Readonly<{
  root: PrimitiveNode;
  refOwnProps: RefOwnProps;
}>;

/**
 * プリミティブのノードと、それを直下に収めている親の props。
 *
 * 親の配置モード（`Layout`）ではなく props を持つのは、`layout` が `node` を import して
 * いてここから `Layout` を import できないため。
 */
export type NestedPrimitive = Readonly<{
  node: PrimitiveNode;
  parentProps: Props;
}>;

/** ノードが JSON 上で持ちうるフィールド(docs/01-file-format.md)。 */
const PrimitiveNodeFields = ["name", "type", "props", "children"] as const;
const RefNodeFields = ["name", "ref", ...RefOwnPropNames, "overrides"] as const;

/**
 * 名前を 1 ノードずつ決め直すときの決め方。
 *
 * @param name 今の名前
 * @param taken 使われている名前(最初に渡した名前と、それまでに決めた名前)
 * @returns そのノードの新しい名前
 */
type NameAssigner = (name: string, taken: ReadonlySet<string>) => string;

/**
 * 子の並びを持つノードか。子を持たないプリミティブと参照ノードは付け替えで子へ降りない。
 *
 * @param node 見るノード
 * @returns プリミティブで `children` を持てば true
 */
function holdsChildren(
  node: Node,
): node is PrimitiveNode & Readonly<{ children: readonly Node[] }> {
  return !Node.isRef(node) && node.children !== undefined;
}

/**
 * 参照ノードがインスタンス自身の値として持てる prop の名前か。
 *
 * @param name 見る prop の名前
 * @returns `RefOwnPropNames` のどれかなら true
 */
function isRefOwnPropName(name: string): boolean {
  return Option.isSome(ArrayEx.findEqual(RefOwnPropNames, name));
}

/**
 * 値の並びから、インスタンス自身の値として持てる prop だけを拾う。
 *
 * @param source 拾う元の値
 * @returns `RefOwnPropNames` の順に、`source` に書かれている値だけを持つもの
 */
function pickRefOwnProps(source: RefOwnProps): RefOwnProps {
  return Object.fromEntries(
    RefOwnPropNames.flatMap((name) => {
      const value = source[name];
      return value === undefined ? [] : [[name, value] as const];
    }),
  );
}

/**
 * 参照ノードのインスタンス自身の値を差し替えたもの。
 *
 * @param node 差し替える参照ノード
 * @param refOwnProps 差し替えたあとの値。持てない prop 名のキーは拾わない
 * @returns `name` / `ref` / `overrides` はそのままで、インスタンス自身の値を `refOwnProps`
 *   にした参照ノード。`refOwnProps` に無い値はキーごと持たない
 */
function withRefOwnProps(node: RefNode, refOwnProps: RefOwnProps): RefNode {
  return {
    name: node.name,
    ref: node.ref,
    ...pickRefOwnProps(refOwnProps),
    ...(node.overrides !== undefined ? { overrides: node.overrides } : {}),
  };
}

/**
 * インスタンス自身の値を 1 つも持たないか。未設定の prop はキーごと持たない（`RefOwnProps`）
 * ので、キーの有無で決まる。
 *
 * @param refOwnProps インスタンス自身の値
 * @returns キーが 1 つも無ければ `true`
 */
function hasNoRefOwnProps(refOwnProps: RefOwnProps): boolean {
  return Object.keys(refOwnProps).length === 0;
}

/**
 * 解除の焼き込みで、部品の根へ `props` を書かなくてよいか。根が `props` を持たず、当てる
 * インスタンス自身の値も無いときで、焼き込んでも空の `props: {}` が書き足されるだけになる。
 *
 * @param root 部品の根を展開したもの
 * @param refOwnProps インスタンス自身の値
 * @returns 根が `props` を持たず、インスタンス自身の値も無ければ `true`。根が `props` を
 *   持つなら、インスタンス自身の値として持てる prop を消す必要があるので `false`
 */
function hasNoPropsToWrite(
  root: Readonly<{ props?: Props }>,
  refOwnProps: RefOwnProps,
): boolean {
  return root.props === undefined && hasNoRefOwnProps(refOwnProps);
}

/** 名前を付け替えた兄弟の並びと、付け替え終えた時点で使われている名前。 */
type RenamedSiblings = Readonly<{
  nodes: readonly Node[];
  taken: ReadonlySet<string>;
}>;

/**
 * `Node.renameEach` の本体。決めた名前を次のノード（子、続いて次の兄弟）へ持ち越すため、
 * 使われている名前も一緒に返す。
 *
 * @param nodes 付け替える兄弟の並び
 * @param taken 先頭のノードの名前を決めるときに使われている名前
 * @param assign 今の名前と使われている名前から新しい名前を決める
 * @returns 付け替えた並びと、並びの最後の子孫まで決め終えた時点で使われている名前
 */
function renameSiblings(
  nodes: readonly Node[],
  taken: ReadonlySet<string>,
  assign: NameAssigner,
): RenamedSiblings {
  return nodes.reduce<RenamedSiblings>(
    (renamed, node) => {
      const name = assign(node.name, renamed.taken);
      const takenWithName = new Set([...renamed.taken, name]);
      if (!holdsChildren(node)) {
        return {
          nodes: [...renamed.nodes, { ...node, name }],
          taken: takenWithName,
        };
      }
      const children = renameSiblings(node.children, takenWithName, assign);
      return {
        nodes: [...renamed.nodes, { ...node, name, children: children.nodes }],
        taken: children.taken,
      };
    },
    { nodes: [], taken },
  );
}

/** ノードの判定・子の取り出し・JSON 表現との相互変換。 */
export const Node = {
  /**
   * 部品を参照するインスタンスのノードか。
   *
   * @param node 見るノード
   * @returns 部品の参照ノードなら `true`
   */
  isRef(node: Node): node is RefNode {
    return "ref" in node;
  },

  /**
   * 型と props を持つプリミティブのノードか。
   *
   * @param node 見るノード
   * @returns プリミティブのノードなら `true`
   */
  isPrimitive(node: Node): node is PrimitiveNode {
    return "type" in node;
  },

  /**
   * ノード直下の子。
   *
   * @param node 子を取り出すノード
   * @returns プリミティブなら直下の子の並び。子を持たないプリミティブと参照ノードは空
   *   (参照ノードの中身は部品の側にあり、このノードの子ではない)
   */
  children(node: Node): readonly Node[] {
    return Node.isPrimitive(node) ? (node.children ?? []) : [];
  },

  /**
   * 子の並びを差し替えたノード。
   *
   * @param node 子を差し替えるプリミティブ
   * @param children 差し替え後の子の並び
   * @returns 名前・type・props はそのままで、子だけが `children` になったノード
   */
  withChildren(node: PrimitiveNode, children: readonly Node[]): PrimitiveNode {
    return { ...node, children };
  },

  /**
   * 自分と子孫の名前を集める。
   *
   * @param node 走査の起点になるノード
   * @returns 自分の名前を先頭に、子孫の名前を深さ優先の行きがけ順で並べたもの。同じ名前は
   *   現れた回数だけ入る
   */
  collectNames(node: Node): readonly string[] {
    return [node.name, ...Node.children(node).flatMap(Node.collectNames)];
  },

  /**
   * 自分か子孫のどれかの名前が条件に合うか（docs/06-ui.md「絞り込み」）。
   *
   * 条件を述語で受け取るのは、絞り込みの語彙が編集中の状態の側（`session`）にあり、
   * ここからは import できないため（rules/architecture.md「依存方向のルール」）。
   *
   * @param node 走査の起点になるノード
   * @param matches 名前を判定する条件
   * @returns 自分か子孫に 1 つでも合う名前があれば true
   */
  hasMatchingName(node: Node, matches: (name: string) => boolean): boolean {
    return Node.collectNames(node).some(matches);
  },

  /**
   * 自分と子孫の参照ノードそのものを集める（指している部品の名前だけなら `collectRefs`）。
   *
   * @param node 走査の起点になるノード
   * @returns 参照ノードを深さ優先の行きがけ順で並べたもの。起点が参照ノードならそれ 1 つ。
   *   参照ノードが無ければ空
   */
  collectRefNodes(node: Node): readonly RefNode[] {
    if (Node.isRef(node)) {
      return [node];
    }
    return Node.children(node).flatMap(Node.collectRefNodes);
  },

  /**
   * 自分と子孫のプリミティブを、直下に収めている親の props と対にして集める。参照ノードは
   * 含めない。
   *
   * @param node 走査の起点になるノード
   * @param parentProps 起点のノードを直下に収めている親の props
   * @returns プリミティブを深さ優先の行きがけ順で並べたもの。起点の親の props は
   *   `parentProps`、それより下は直下の親のノードの props（持たなければ空）。型が未知の
   *   プリミティブも含む
   */
  collectNestedPrimitives(
    node: Node,
    parentProps: Props,
  ): readonly NestedPrimitive[] {
    if (!Node.isPrimitive(node)) {
      return [];
    }
    const ownProps = node.props ?? {};
    const descendants = Node.children(node).flatMap((child) =>
      Node.collectNestedPrimitives(child, ownProps),
    );
    return [{ node, parentProps }, ...descendants];
  },

  /**
   * 自分と子孫の参照ノードが指している部品の名前を集める。
   *
   * @param node 走査の起点になるノード
   * @returns 参照先の部品の名前を深さ優先の行きがけ順で並べたもの。同じ部品を指す参照ノード
   *   が複数あれば、その回数だけ入る。参照ノードが無ければ空
   */
  collectRefs(node: Node): readonly string[] {
    return Node.collectRefNodes(node).map((refNode) => refNode.ref);
  },

  /**
   * その部品を指しているインスタンス自身の名前を、自分と子孫から集める。
   *
   * @param node 走査の起点になるノード
   * @param componentName 参照先として探す部品の名前
   * @returns その部品を指す参照ノードの名前。1 つも無ければ空
   */
  collectInstanceNames(node: Node, componentName: string): readonly string[] {
    return Node.collectRefNodes(node)
      .filter((refNode) => refNode.ref === componentName)
      .map((refNode) => refNode.name);
  },

  /**
   * 名前でノードを探す。自分から始めて、子孫を深さ優先の行きがけ順で辿る。
   *
   * @param node 走査の起点になるノード
   * @param name 探すノードの名前
   * @returns その名前を持つノード。名前が重複した不正なドキュメントでは行きがけ順で先に見つ
   *   かったもの。自分にも子孫にも無ければ `none`
   */
  find(node: Node, name: string): Option<Node> {
    if (node.name === name) {
      return Option.some(node);
    }
    for (const child of Node.children(node)) {
      const found = Node.find(child, name);
      if (Option.isSome(found)) {
        return found;
      }
    }
    return Option.none;
  },

  /**
   * プリミティブのノードに書かれている props そのもの。参照ノード直下のインスタンス自身の
   * 値は `refOwnPropsOf` で読む。
   *
   * @param node 見るノード
   * @returns 書かれている props。`props` を持たなければ空
   */
  propsOf(node: PrimitiveNode): Props {
    return node.props ?? {};
  },

  /**
   * ノードの種類を問わず、そのノードに書かれている props。
   *
   * @param node 見るノード
   * @returns プリミティブなら `propsOf` と同じ。部品インスタンスは空（インスタンス自身の値は
   *   `refOwnPropsOf` で読む）
   */
  writtenPropsOf(node: Node): Props {
    return Node.isPrimitive(node) ? Node.propsOf(node) : {};
  },

  /**
   * 参照ノード直下に書かれたインスタンス自身の値。公開 prop への上書き（`overrides`）は
   * 含まない。
   *
   * @param node 見る参照ノード
   * @returns 直下に書かれている値だけ。1 つも書かれていなければ空
   */
  refOwnPropsOf(node: RefNode): RefOwnProps {
    return pickRefOwnProps(node);
  },

  /**
   * `applyPropEdit` が prop の編集を書き込む先の値。`writtenPropsOf` と違い、参照ノードでは
   * 公開 prop への上書きを返す。
   *
   * @param node 見るノード
   * @returns 参照ノードなら `overrides`、プリミティブなら `props`。書かれていなければ空
   */
  propEditedValuesOf(node: Node): Props {
    return Node.isRef(node) ? (node.overrides ?? {}) : Node.propsOf(node);
  },

  /**
   * ノードの prop を書き換える。参照ノードへの prop の編集は公開 prop への上書き
   * （`overrides`）へ書く。直下のインスタンス自身の値は `applyRefOwnPropEdit` で書く。
   *
   * @param node 書き換えるノード
   * @param edit 適用する編集
   * @returns `propEditedValuesOf` の値（参照ノードなら `overrides`、プリミティブなら
   *   `props`）に `Props.apply` で編集を適用したノード
   */
  applyPropEdit(node: Node, edit: PropEdit): Node {
    const edited = Props.apply(Node.propEditedValuesOf(node), edit);
    return Node.isRef(node)
      ? { ...node, overrides: edited }
      : { ...node, props: edited };
  },

  /**
   * 参照ノード直下のインスタンス自身の値を書き換える。公開 prop への上書きは変えない。
   *
   * `overrides` へ書かないのは、そちらが部品の公開 prop の宣言に従う値で、宣言名には
   * `locking` も付けられるため。インスタンス自身の値は宣言に依らず参照ノードが持つ。
   *
   * @param node 書き換える参照ノード
   * @param edit 適用する編集
   * @returns インスタンス自身の値に `Props.apply` で編集を適用した参照ノード。`edit.names` に
   *   インスタンス自身の値として持てない prop があれば、その名前を `edit.names` の順に
   *   並べた `err`
   */
  applyRefOwnPropEdit(
    node: RefNode,
    edit: PropEdit,
  ): Result<RefNode, NonEmptyArray<string>> {
    const [notAllowed, ...moreNotAllowed] = edit.names.filter(
      (name) => !isRefOwnPropName(name),
    );
    if (notAllowed !== undefined) {
      return Result.err([notAllowed, ...moreNotAllowed]);
    }
    return Result.ok(
      withRefOwnProps(node, Props.apply(Node.refOwnPropsOf(node), edit)),
    );
  },

  /**
   * 部品の根を展開したものに、インスタンス自身の値を当てる（解除の焼き込み）。
   *
   * @param node 展開したインスタンス
   * @param root 部品の根を展開したもの
   * @returns インスタンス自身の値として持てる prop について、部品の根の値をインスタンス自身の
   *   値で置き換えた（インスタンスが持たなければ根からも消した）もの。根が `props` を持たず
   *   インスタンス自身の値も無ければ `root` そのもの
   */
  applyRefOwnPropsToRoot<T extends Readonly<{ props?: Props }>>(
    node: RefNode,
    root: T,
  ): T {
    const refOwnProps = Node.refOwnPropsOf(node);
    if (hasNoPropsToWrite(root, refOwnProps)) {
      return root;
    }
    const cleared = Props.apply(
      root.props ?? {},
      PropEdit.clear(RefOwnPropNames),
    );
    return { ...root, props: { ...cleared, ...refOwnProps } };
  },

  /**
   * 部品化するプリミティブを、部品の根と参照ノードへ移す値に分ける。
   *
   * 根にも残すと同じ値をファイルに二重に持ち、根の側はどこからも読まれない（`isLocked`
   * は根を読まず、解除では参照ノードの値で置き換える）。移さないと、部品化しただけで
   * キャンバス上のロックが黙って外れる。`unlocked` も移すのは、値で振り分けると根に
   * 読まれない値が残るため。
   *
   * @param node 部品化するプリミティブ
   * @returns ノードの props のうちインスタンス自身の値として持てる prop を、値に依らず
   *   参照ノード側へ移したもの。残りの props と型・子は根に残る。持てる prop が 1 つも
   *   書かれていなければ根は渡したノードそのもので、参照ノード側は空
   */
  splitRefOwnProps(node: PrimitiveNode): RefOwnPropsSplit {
    const props = Node.propsOf(node);
    const refOwnProps = pickRefOwnProps(props);
    if (hasNoRefOwnProps(refOwnProps)) {
      return { root: node, refOwnProps };
    }
    const rootProps = Props.apply(props, PropEdit.clear(RefOwnPropNames));
    const root: PrimitiveNode = {
      name: node.name,
      type: node.type,
      ...(Object.keys(rootProps).length > 0 ? { props: rootProps } : {}),
      ...(node.children !== undefined ? { children: node.children } : {}),
    };
    return { root, refOwnProps };
  },

  /**
   * 自分と子孫の名前を対応表に従って付け替える。参照ノードが指す部品の名前(`ref`)は書き
   * 換えない。
   *
   * 同じ名前のノードは同じ名前へ付け替わるので、部分木を名前空間へ入れるときの付け替えには
   * 使わない（`renameEach` を使う）。
   *
   * @param node 走査の起点になるノード
   * @param renameMap 今の名前から新しい名前への対応。載っていない名前はそのまま
   * @returns 名前を付け替えたノード。`children` を持たず名前も変わらないノードは渡したもの
   *   そのもの
   */
  rename(node: Node, renameMap: Readonly<Record<string, string>>): Node {
    const newName = Option.unwrapOr(
      RecordEx.get(renameMap, node.name),
      node.name,
    );
    if (!holdsChildren(node)) {
      return newName === node.name ? node : { ...node, name: newName };
    }
    return {
      ...node,
      name: newName,
      children: node.children.map((child) => Node.rename(child, renameMap)),
    };
  },

  /**
   * 兄弟の並びと、その子孫の名前を 1 ノードずつ決め直す。深さ優先の行きがけ順に辿り、参照
   * ノードが指す部品の名前(`ref`)は書き換えない。
   *
   * `rename` をこの上に乗せて畳まない。`rename` は名前の変わらない葉を渡したものそのまま
   * 返すが、ここは常に新しいノードを組む。
   *
   * @param nodes 付け替える部分木の根の並び
   * @param taken 最初のノードの名前を決めるときに既に使われている名前
   * @param assign 今の名前と、使われている名前(`taken` とそれまでに決めた名前)から新しい
   *   名前を決める
   * @returns 名前を付け替えたノードの並び
   */
  renameEach(
    nodes: readonly Node[],
    taken: ReadonlySet<string>,
    assign: NameAssigner,
  ): readonly Node[] {
    return renameSiblings(nodes, taken, assign).nodes;
  },

  /**
   * `ref` を持てば参照ノード、`type` を持てばプリミティブノード(docs/01-file-format.md)。
   *
   * @param cursor 読む値と、その位置
   * @returns 読めたノード。オブジェクトでなければ `invalid-type`、`ref` と `type` のどちらも
   *   無ければ `cursor` の位置の `missing-field`。どちらかがあれば、必須フィールドの欠落は
   *   `missing-field`、型違いは `invalid-type`、そのノードの形に無いフィールドは
   *   `unknown-field` を 1 件で打ち切らずすべて集めた `err`(両方あれば参照ノードとして読み、
   *   `type` が `unknown-field` になる)
   */
  fromJson(cursor: JsonCursor): JsonDecoded<Node> {
    return Result.flatMap(Json.record(cursor), (record) => {
      const keys = Object.keys(record.record);
      if (keys.includes("ref")) {
        return refNodeFromJson(record);
      }
      if (keys.includes("type")) {
        return primitiveNodeFromJson(record);
      }
      return Json.error(
        "missing-field",
        cursor.path,
        'node must have either "type" or "ref"',
      );
    });
  },

  /**
   * ノードの配列を読む。
   *
   * @param cursor 読む値と、その位置
   * @returns すべての要素を読めたらノードの並び。失敗の条件は `Json.arrayOf` と同じで、要素の
   *   失敗は `Node.fromJson` の `err`
   */
  fromJsonArray(cursor: JsonCursor): JsonDecoded<readonly Node[]> {
    return Json.arrayOf(cursor, Node.fromJson);
  },

  /**
   * 設定されていない props / children は書き出さない。
   *
   * @param node 書き出すノード(子孫も含めて書き出す)
   * @returns ノードの JSON 表現。`props` / `overrides` / `children` は未設定か空なら現れない。
   *   `props` / `overrides` のキーは `Props.toJson` のとおり昇順。参照ノードのインスタンス
   *   自身の値は `ref` と `overrides` の間に、書かれているものだけが現れる
   */
  toJson(node: Node): JsonObject {
    if (Node.isRef(node)) {
      return {
        name: node.name,
        ref: node.ref,
        ...Node.refOwnPropsOf(node),
        ...Json.nonEmptyField(
          "overrides",
          node.overrides === undefined
            ? undefined
            : Props.toJson(node.overrides),
        ),
      };
    }
    return {
      name: node.name,
      type: node.type,
      ...Json.nonEmptyField(
        "props",
        node.props === undefined ? undefined : Props.toJson(node.props),
      ),
      ...Json.nonEmptyField("children", node.children?.map(Node.toJson)),
    };
  },
} as const;

/**
 * プリミティブのノードとして読む。未知のフィールドはエラーにする。
 *
 * @param record 読み出し元のオブジェクトを指しているカーソル
 * @returns 読めたノード。必須フィールドの欠落・型違い・未知のフィールドは
 *   位置つきのエラーの並び
 */
function primitiveNodeFromJson(record: JsonRecordCursor): JsonDecoded<Node> {
  return Json.knownFields(
    Json.combine4(
      [
        Json.required(record, "name", Json.string),
        Json.required(record, "type", Json.string),
        Json.optional(record, "props", Props.fromJson),
        Json.optional(record, "children", Node.fromJsonArray),
      ],
      ([name, type, props, children]) => ({
        name,
        type,
        ...(Option.isSome(props) ? { props: props.value } : {}),
        ...(Option.isSome(children) ? { children: children.value } : {}),
      }),
    ),
    record,
    PrimitiveNodeFields,
  );
}

/**
 * 参照ノード直下のインスタンス自身の値を読む。値が語彙にあるかは見ない
 * （`DesignDocument.collectErrors` がスキーマに照らす）。
 *
 * @param record 読み出し元のオブジェクトを指しているカーソル
 * @returns 書かれている値だけを持つもの。値が prop の値として読めなければ
 *   `PropValue.fromJson` の `err` をすべて集めたもの
 */
function refOwnPropsFromJson(
  record: JsonRecordCursor,
): JsonDecoded<RefOwnProps> {
  const decoded = RefOwnPropNames.map((name) =>
    Result.map(
      Json.optional(record, name, PropValue.fromJson),
      (value): readonly (readonly [RefOwnPropName, PropValue])[] =>
        Option.isSome(value) ? [[name, value.value]] : [],
    ),
  );
  return Result.map(Json.collect(decoded), (entries) =>
    Object.fromEntries(entries.flat()),
  );
}

/**
 * 部品インスタンスとして読む。未知のフィールドはエラーにする。
 *
 * @param record 読み出し元のオブジェクトを指しているカーソル
 * @returns 読めたノード。必須フィールドの欠落・型違い・未知のフィールドは
 *   位置つきのエラーの並び
 */
function refNodeFromJson(record: JsonRecordCursor): JsonDecoded<Node> {
  return Json.knownFields(
    Json.combine4(
      [
        Json.required(record, "name", Json.string),
        Json.required(record, "ref", Json.string),
        refOwnPropsFromJson(record),
        Json.optional(record, "overrides", Props.fromJson),
      ],
      ([name, ref, refOwnProps, overrides]) => ({
        name,
        ref,
        ...refOwnProps,
        ...(Option.isSome(overrides) ? { overrides: overrides.value } : {}),
      }),
    ),
    record,
    RefNodeFields,
  );
}

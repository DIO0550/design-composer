import {
  Node,
  type PrimitiveNode,
  PropEdit,
  Props,
  type PropValue,
} from "@/domains/dcmp/node";
import { NodeTree } from "@/domains/dcmp/node-tree";
import {
  Json,
  type JsonCursor,
  type JsonDecoded,
  type JsonObject,
} from "@/utils/Json";
import { Option } from "@/utils/Option";
import { RecordEx } from "@/utils/RecordEx";
import { Result } from "@/utils/Result";
import { StringEx } from "@/utils/StringEx";

/** 公開 prop が、部品の内側のどのノードのどの prop に繋がっているか。 */
export type PublicPropBinding = Readonly<{
  node: string;
  prop: string;
}>;

const BindingFields = ["node", "prop"] as const;

/** 部品が JSON 上で持ちうるフィールド(docs/04-tokens.md「初期部品セット」の並び)。 */
const ComponentFields = ["publicProps", "type", "props", "children"] as const;

/** binding の JSON 表現との相互変換。 */
export const PublicPropBinding = {
  /**
   * JSON 上の binding を読む。
   *
   * @param cursor 読む値と、その位置
   * @returns 読めたら binding。オブジェクトでなければ `invalid-type`、`node` / `prop` が無ければ
   *   `missing-field`、文字列でなければ `invalid-type`、ほかのフィールドがあれば
   *   `unknown-field` の `err`（フィールドの失敗は 1 件で打ち切らずすべて集める）
   */
  fromJson(cursor: JsonCursor): JsonDecoded<PublicPropBinding> {
    return Result.flatMap(Json.record(cursor), (record) =>
      Json.knownFields(
        Json.combine2(
          Json.required(record, "node", Json.string),
          Json.required(record, "prop", Json.string),
          (node, prop) => ({ node, prop }),
        ),
        record,
        BindingFields,
      ),
    );
  },

  /**
   * binding を JSON の値にする。
   *
   * @param binding 書き出す binding
   * @returns `node` と `prop` をこの順に持つオブジェクト
   */
  toJson(binding: PublicPropBinding): JsonObject {
    return { node: binding.node, prop: binding.prop };
  },
} as const;

/** 部品が外へ公開する prop 名と、その繋ぎ先。 */
export type PublicProps = Readonly<Record<string, PublicPropBinding>>;

/** 部品定義。インスタンスから参照され、展開されてキャンバスに描かれる。 */
export type Component = Readonly<{
  type: string;
  props?: Props;
  children?: readonly Node[];
  publicProps?: PublicProps;
}>;

/** ドキュメントが持つ部品定義の一覧。キーが部品名。 */
export type ComponentSet = Readonly<Record<string, Component>>;

/**
 * 部品一式の 1 件。部品定義は自分の名前を持たない（名前は一式のキー）ため、1 件ずつ扱う
 * 消費側のために名前と対にする。
 */
export type NamedComponent = Readonly<{
  name: string;
  component: Component;
}>;

/**
 * パレットに 1 件として並ぶ部品（UI 案 docs/Design Composer.html の `Assets`。ここでの
 * `Assets` はバイナリ資産ではなく**部品のパレット**を指す）。
 *
 * 1 件が答えるのは「どの部品を・何を差し替えられて・どれだけ使われているか」。
 * 名前だけでも、公開 prop だけでも、回数だけでも答えにならないため 3 つで 1 つの値にする。
 */
export type ComponentAsset = Readonly<{
  name: string;
  publicPropNames: readonly string[];
  refCount: number;
}>;

export const ComponentAsset = {
  /**
   * どこからも参照されていない部品か。
   *
   * @param asset パレットの 1 件
   * @returns 参照回数が 0 なら `true`（数え方は `ComponentSet.assets`）
   */
  isUnused(asset: ComponentAsset): boolean {
    return asset.refCount === 0;
  },
} as const;

type ResolvedOverride = readonly [PublicPropBinding, PropValue];

/**
 * 上書きを binding と値の対に読み替える。公開されていない prop の上書きは捨てる。
 *
 * @param publicProps 参照先の部品が公開している prop の宣言
 * @param overrides インスタンスが設定している上書き
 * @returns 公開されている prop の分だけの、binding と値の対の並び
 */
function resolveOverrides(
  publicProps: PublicProps,
  overrides: Props,
): readonly ResolvedOverride[] {
  return Object.entries(overrides).flatMap(([propName, value]) => {
    const binding = RecordEx.get(publicProps, propName);
    return Option.isSome(binding)
      ? [[binding.value, value] as ResolvedOverride]
      : [];
  });
}

/**
 * 上書き 1 件を、binding 先の内部ノードの prop へ書き込む。
 *
 * @param tree 部品の内部ノードの並び
 * @param override 書き込む binding と値の対
 * @returns binding 先を書き換えた並び。書き込む相手は `NodeTree.find` と同じ深さ優先の
 *   行きがけ順で先に当たる 1 ノード（`Component.findNode` と同じ相手）。binding 先が無ければ
 *   `tree` のまま
 */
function applyOverrideTo(
  tree: NodeTree,
  [binding, value]: ResolvedOverride,
): NodeTree {
  const replaced = Option.flatMap(NodeTree.find(tree, binding.node), (target) =>
    NodeTree.replaceByName(
      tree,
      binding.node,
      Node.applyPropEdit(target, PropEdit.set([binding.prop], value)),
    ),
  );
  return Option.unwrapOr(replaced, tree);
}

/** 部品定義の判定・展開・binding の解決と、JSON 表現との相互変換。 */
export const Component = {
  /**
   * その名前の prop を部品が外へ公開しているか。
   *
   * @param component 見る部品定義
   * @param name インスタンスから見た公開 prop 名
   * @returns `publicProps` にその名前が宣言されていれば `true`
   */
  isPublicProp(component: Component, name: string): boolean {
    return RecordEx.has(component.publicProps ?? {}, name);
  },

  /**
   * 部品が外へ公開している prop 名の一覧。
   *
   * @param component 見る部品定義
   * @returns `publicProps` の `Object.keys` の列挙順の並び。宣言名が
   *   `Component.isValidPublicPropName` を満たす限りファイルに書かれた順になる(配列の添字
   *   として読める名前(`1` / `20`)は列挙で先頭へ並び替わる)。`publicProps` が無ければ空
   */
  publicPropNames(component: Component): readonly string[] {
    return Object.keys(component.publicProps ?? {});
  },

  /**
   * その名前が公開 prop の宣言名の規則を満たすか(docs/02-data-model.md「部品のインターフェース」)。
   * 識別子の規則(`DocumentNames.isValidIdentifier`)とは違い、kebab-case は求めない。
   *
   * @param name 判定する宣言名
   * @returns 数字だけの綴りではなければ `true`
   */
  isValidPublicPropName(name: string): boolean {
    return !StringEx.isAllDigits(name);
  },

  /**
   * 部品が宣言している公開 prop 名のうち、宣言名の規則を満たさないもの。
   *
   * @param component 見る部品定義
   * @returns `isValidPublicPropName` を満たさない宣言名を `publicPropNames` の順で並べたもの。
   *   すべて満たせば空
   */
  collectInvalidPublicPropNames(component: Component): readonly string[] {
    return Component.publicPropNames(component).filter(
      (name) => !Component.isValidPublicPropName(name),
    );
  },

  /**
   * 公開 prop の繋ぎ先を引く。
   *
   * @param component 見る部品定義
   * @param name インスタンスから見た公開 prop 名
   * @returns その名前の binding。`publicProps` に宣言されていなければ `none`
   */
  binding(component: Component, name: string): Option<PublicPropBinding> {
    return RecordEx.get(component.publicProps ?? {}, name);
  },

  /**
   * 定義の中に直接置かれている参照ノードの参照先。
   * `Node.collectRefs` は参照ノードで止まるため、参照先の定義までは辿らない。
   *
   * @param component 見る部品定義
   * @returns 定義の中の参照ノードが指す部品名を、木の出現順に並べたもの。同じ部品を何度指して
   *   いればその回数だけ並ぶ。参照ノードが無ければ空
   */
  collectRefs(component: Component): readonly string[] {
    return (component.children ?? []).flatMap(Node.collectRefs);
  },

  /**
   * 部品のルートをノードとして表現する。
   * ルートの `name` は components の辞書キーが兼ねるため、外から名前を受け取る。
   *
   * @param component ノードにする部品定義
   * @param name その部品の名前（`components` のキー）。ルートノードの名前になる
   * @returns `name` を持ち、部品の `type` / `props` / `children` をそのまま持つプリミティブノード
   */
  toNode(component: Component, name: string): PrimitiveNode {
    return {
      name,
      type: component.type,
      ...(component.props !== undefined ? { props: component.props } : {}),
      ...(component.children !== undefined
        ? { children: component.children }
        : {}),
    };
  },

  /**
   * プリミティブのノードを部品の中身にする（`toNode` の逆向き）。参照ノードは自身の実体を
   * 持たない（既に他の部品を指している）ので受け取らない。
   *
   * @param node 部品の中身にするプリミティブのノード
   * @returns ノードの `type` / `props` / `children` を持つ部品定義（ノードの名前は捨てる）
   */
  fromNode(node: PrimitiveNode): Component {
    return {
      type: node.type,
      ...(node.props !== undefined ? { props: node.props } : {}),
      ...(node.children !== undefined ? { children: node.children } : {}),
    };
  },

  /**
   * ルートを含む部品内部のノードを名前で探す。
   *
   * @param component 探す先の部品定義
   * @param componentName その部品の名前（`components` のキー）。ルートの名前として扱う
   * @param nodeName 探すノードの名前
   * @returns `nodeName` が `componentName` と同じならルート、それ以外は深さ優先の行きがけ順で
   *   最初に見つかった内部ノード（名前が重複した不正なドキュメントでも先に見つかった方）。
   *   見つからなければ `none`
   */
  findNode(
    component: Component,
    componentName: string,
    nodeName: string,
  ): Option<Node> {
    return Node.find(Component.toNode(component, componentName), nodeName);
  },

  /**
   * publicProps の binding に従って overrides を部品へ適用する。binding 先は部品のルート
   * （`name`）と内部ノードの両方を取り得る。
   *
   * 宣言されていない overrides のキーは無視する（検証側で報告される）。
   *
   * @param component 上書きを適用する部品定義
   * @param name その部品の名前（`components` のキー）。binding の `node` がこれならルートを指す
   * @param overrides インスタンスが設定している上書き。キーは公開 prop 名
   * @returns binding 先の prop を上書きの値に差し替えた部品定義。binding 先が参照ノードなら
   *   その `overrides` に書き込む。binding 先のノードが無ければその上書きは捨て、名前が重複した
   *   不正なドキュメントでは `findNode` と同じ 1 ノード（部品名と同じならルート、それ以外は
   *   深さ優先の行きがけ順で先に当たる内部ノード）にだけ書き込む。`publicProps` が無ければ
   *   `component` そのもの
   */
  applyOverrides(
    component: Component,
    name: string,
    overrides: Props,
  ): Component {
    if (component.publicProps === undefined) {
      return component;
    }
    const resolved = resolveOverrides(component.publicProps, overrides);
    const toRoot = resolved.filter(([binding]) => binding.node === name);
    const toChildren = resolved.filter(([binding]) => binding.node !== name);
    return {
      ...component,
      props:
        toRoot.length === 0
          ? component.props
          : {
              ...component.props,
              ...Object.fromEntries(
                toRoot.map(([binding, value]) => [binding.prop, value]),
              ),
            },
      children:
        toChildren.length === 0
          ? component.children
          : NodeTree.nodes(
              toChildren.reduce(
                applyOverrideTo,
                NodeTree.create(component.children ?? []),
              ),
            ),
    };
  },

  /**
   * JSON 上の部品定義を読む。
   *
   * ルートの `name` は辞書キーが兼ねるため、値側は `name` を持たない(docs/01-file-format.md)。
   *
   * @param cursor 読む値と、その位置
   * @returns 読めたら部品定義。オブジェクトでなければ `invalid-type`、`type` が無ければ
   *   `missing-field`、フィールドの型が違えば `invalid-type`、`name` を含むほかのフィールドが
   *   あれば `unknown-field` の `err`（1 件で打ち切らずすべて集める）
   */
  fromJson(cursor: JsonCursor): JsonDecoded<Component> {
    return Result.flatMap(Json.record(cursor), (record) =>
      Json.knownFields(
        Json.combine4(
          [
            Json.optional(record, "publicProps", (publicProps) =>
              Json.mapOf(publicProps, PublicPropBinding.fromJson),
            ),
            Json.required(record, "type", Json.string),
            Json.optional(record, "props", Props.fromJson),
            Json.optional(record, "children", Node.fromJsonArray),
          ],
          ([publicProps, type, props, children]) => ({
            type,
            ...(Option.isSome(props) ? { props: props.value } : {}),
            ...(Option.isSome(children) ? { children: children.value } : {}),
            ...(Option.isSome(publicProps)
              ? { publicProps: publicProps.value }
              : {}),
          }),
        ),
        record,
        ComponentFields,
      ),
    );
  },

  /**
   * 部品定義を JSON の値にする。
   *
   * 公開インターフェース(publicProps)を先に書く(docs/04-tokens.md の並び)。
   *
   * @param component 書き出す部品定義
   * @returns `publicProps`（`Json.sortedMap` の並び。配列の添字として読める宣言名（`1` /
   *   `20`）は、書き出したオブジェクトの列挙で先頭へ数値順に並ぶ）・`type`・`props`・
   *   `children` の順に持つオブジェクト。未設定か空の `publicProps` / `props` / `children` は
   *   書き出さない
   */
  toJson(component: Component): JsonObject {
    return {
      ...Json.nonEmptyField(
        "publicProps",
        component.publicProps === undefined
          ? undefined
          : Json.sortedMap(component.publicProps, PublicPropBinding.toJson),
      ),
      type: component.type,
      ...Json.nonEmptyField(
        "props",
        component.props === undefined
          ? undefined
          : Props.toJson(component.props),
      ),
      ...Json.nonEmptyField("children", component.children?.map(Node.toJson)),
    };
  },
} as const;

/**
 * 名前で引いた部品が直接持っている参照先。
 * 定義の無い名前（dangling）を辿ることがあるので、ここは不在がありうる
 * （不正な参照は検証エラーとして別に出る / docs/03「不正ファイル時の挙動」）。
 *
 * @param components 引き先の部品一式
 * @param name 参照先を知りたい部品名
 * @returns その部品が直接参照している部品名の並び。定義が無ければ空
 */
function directRefs(components: ComponentSet, name: string): readonly string[] {
  const component = RecordEx.get(components, name);
  return Option.isSome(component) ? Component.collectRefs(component.value) : [];
}

/**
 * その部品から参照をたどって到達できる部品名すべて（循環参照の判定に使う）。
 *
 * @param components 引き先の部品一式
 * @param start たどり始める部品名
 * @returns 到達できる部品名の集合（`start` 自身は輪になっているときだけ含む）
 */
function reachableRefs(
  components: ComponentSet,
  start: string,
): ReadonlySet<string> {
  const reached = new Set<string>();
  const pending = [...directRefs(components, start)];
  while (pending.length > 0) {
    const current = pending.pop();
    const isUnvisitedRef = current !== undefined && !reached.has(current);
    if (isUnvisitedRef) {
      reached.add(current);
      pending.push(...directRefs(components, current));
    }
  }
  return reached;
}

/** 部品定義の一覧に対する引き当て・部品をまたぐ解決と、JSON 表現との相互変換。 */
export const ComponentSet = {
  /**
   * 定義されている部品名の一覧。
   *
   * @param components 見る部品一式
   * @returns 部品名を `Object.keys` の列挙順で並べたもの。部品名が
   *   `DocumentNames.isValidIdentifier` を満たす限り定義順になる(数字だけの名前は列挙で
   *   先頭へ並び替わる)
   */
  names(components: ComponentSet): readonly string[] {
    return Object.keys(components);
  },

  /**
   * 部品一式を名前と部品定義の組の並びへ展開する。
   *
   * @param components 展開する部品一式
   * @returns 部品 1 つにつき 1 件。並びは `names` と同じ
   */
  toNamedComponents(components: ComponentSet): readonly NamedComponent[] {
    return Object.entries(components).map(([name, component]) => ({
      name,
      component,
    }));
  },

  /**
   * 部品定義を名前で引く。
   *
   * @param components 引き先の部品一式
   * @param name 部品名（`components` のキー）
   * @returns その名前の部品定義。`components` 自身がその名前を持たなければ `none`
   *   （`constructor` のような `Object.prototype` 上の名前も `none`）
   */
  get(components: ComponentSet, name: string): Option<Component> {
    return RecordEx.get(components, name);
  },

  /**
   * その名前の部品が定義されているか。
   *
   * @param components 見る部品一式
   * @param name 部品名（`components` のキー）
   * @returns 定義されていれば `true`
   */
  has(components: ComponentSet, name: string): boolean {
    return RecordEx.has(components, name);
  },

  /**
   * パレットに並べる部品の一覧。並びは部品の定義順で、使われていない部品も必ず含む。
   *
   * 数えるのは `outsideNodes`（部品の外側にある木）にある参照ノードと、**部品定義の中に
   * ある参照ノードの両方**。部品 A が部品 B を含んでいれば B は使われているので、外側だ
   * けを見ると「どこからも使われていない」と読める部品が出てしまう。
   *
   * `Node.collectRefs` は参照ノードで止まるため、部品同士が循環していても各定義を 1 回ず
   * つ見るだけで終わる（定義の無い名前への参照はどの部品の数にも入らない）。
   *
   * @param components パレットに並べる部品一式
   * @param outsideNodes 部品の外側にある木の根の並び
   * @returns 部品 1 つにつき 1 件。参照回数には自分自身の定義の中の参照も入る
   */
  assets(
    components: ComponentSet,
    outsideNodes: readonly Node[],
  ): readonly ComponentAsset[] {
    const namedComponents = ComponentSet.toNamedComponents(components);
    const refsInComponents = namedComponents.flatMap(({ component }) =>
      Component.collectRefs(component),
    );
    const refsOutside = outsideNodes.flatMap(Node.collectRefs);
    const refs = [...refsInComponents, ...refsOutside];

    return namedComponents.map(({ name, component }) => ({
      name,
      publicPropNames: Component.publicPropNames(component),
      refCount: refs.filter((ref) => ref === name).length,
    }));
  },

  /**
   * ref の展開が自分自身に到達する部品の名前を返す（自己参照・相互参照を含む）。
   *
   * @param components 見る部品一式
   * @returns 循環の輪に入っている部品名を `names` の順に並べたもの。輪を指しているだけで自分は
   *   輪に入っていない部品は含まない。循環が無ければ空
   */
  circularNames(components: ComponentSet): readonly string[] {
    return ComponentSet.names(components).filter((name) =>
      reachableRefs(components, name).has(name),
    );
  },

  /**
   * JSON 上の部品一式を読む。部品名をキー、ノードを値とする辞書(docs/01-file-format.md
   * 「components」)。
   *
   * @param cursor 読む値と、その位置
   * @returns 読めたら部品一式。オブジェクトでなければ `invalid-type` の `err`、部品ごとの失敗は
   *   `Component.fromJson` の条件で、1 件で打ち切らずすべて集めた `err`
   */
  fromJson(cursor: JsonCursor): JsonDecoded<ComponentSet> {
    return Json.mapOf(cursor, Component.fromJson);
  },

  /**
   * 部品一式を JSON の値にする。
   *
   * @param components 書き出す部品一式
   * @returns `Json.sortedMap` の並びで、値を `Component.toJson` で書き出したオブジェクト
   */
  toJson(components: ComponentSet): JsonObject {
    return Json.sortedMap(components, Component.toJson);
  },
} as const;

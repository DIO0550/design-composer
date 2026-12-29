import { DesignDocument, DocumentTemplate } from "../index";

type Label = Readonly<{ name: string; content: string }>;

/**
 * 同じ親を持つ Text を指定順に並べる。
 *
 * @param labels 各レイヤーの名前と表示内容
 * @returns home の直下に兄弟レイヤーを持つドキュメント
 */
export function documentWithSiblings(labels: readonly Label[]): DesignDocument {
  const children = labels.map(({ name, content }) => ({
    name,
    type: "Text",
    props: { content },
  }));
  return DesignDocument.create({
    tokens: DocumentTemplate.Default.tokens,
    artboards: [{ name: "home", width: 360, height: 240, children }],
  });
}

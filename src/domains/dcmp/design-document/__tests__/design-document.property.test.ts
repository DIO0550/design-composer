import fc from "fast-check";
import { expect, test } from "vitest";
import { Node } from "@/domains/dcmp/node";
import { DocumentJson } from "@/libs/document-json";
import { Result } from "@/utils/Result";
import { documentWithSiblings } from "./sibling-setup";

const Label = fc.record({
  name: fc.nat(99).map((id) => `label-${id}`),
  content: fc.oneof(
    fc.string(),
    fc.constantFrom("日本語", "行\n末", '「"」', "🙂", "\\"),
  ),
});
const Siblings = fc.uniqueArray(Label, {
  selector: (label) => label.name,
  maxLength: 8,
});

test("保存して読み直すと兄弟レイヤーの名前と表示内容が同じ順序で残る", () => {
  fc.assert(
    fc.property(Siblings, (labels) => {
      const text = DocumentJson.serialize(documentWithSiblings(labels));
      const restored = Result.unwrap(DocumentJson.parse(text));
      const children = restored.artboards[0].children;
      const restoredLabels = children.map((child) => {
        expect(child).toHaveProperty("type", "Text");
        return {
          name: child.name,
          content: Node.writtenPropsOf(child).content,
        };
      });
      expect(restoredLabels).toEqual(labels);
    }),
    {
      seed: 1639,
      numRuns: 100,
      examples: [
        [[]],
        [[{ name: "label-0", content: "" }]],
        [
          [
            { name: "label-2", content: '日本語 "引用"\n🙂' },
            { name: "label-1", content: "末尾\\" },
          ],
        ],
      ],
    },
  );
});

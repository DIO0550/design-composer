import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { DesignDocument } from "@/domains/dcmp/design-document";
import { ResizeEdit } from "@/domains/dcmp/resize-edit";
import { DocumentSelection } from "@/domains/session/document-selection";
import {
  EditContinuities,
  type EditContinuity,
} from "@/domains/session/edit-continuity";
import { canvasContent } from "@/features/editor/features/canvas/__tests__/canvas-elements";
import {
  movePointer,
  pressPointer,
  releasePointer,
} from "@/features/editor/features/canvas/__tests__/canvas-gesture";
import type { CanvasBounds } from "@/features/editor/features/canvas/domains/canvas-bounds";
import { CanvasView } from "@/features/editor/features/canvas/domains/canvas-view";
import { NodeResize } from "@/features/editor/features/canvas/domains/node-resize";
import { stubBounds } from "@/libs/__tests__/element-measure";
import { useNodeResize } from "../index";

/** 2 軸とも固定した `panel` を持つドキュメントと、選択の対。 */
function setupSelection(
  selectedNames: readonly string[] = [],
): DocumentSelection {
  const designDocument = DesignDocument.create({
    artboards: [
      {
        name: "home",
        width: 360,
        height: 240,
        children: [
          {
            name: "panel",
            type: "Box",
            props: {
              widthMode: "fixed",
              width: 200,
              heightMode: "fixed",
              height: 100,
            },
            children: [],
          },
        ],
      },
    ],
  });
  return DocumentSelection.fromNames(designDocument, selectedNames);
}

/** 画面の (100, 50) に 200x100 で描かれている、という前提。右辺 x=300 / 下辺 y=150。 */
const PanelBounds: CanvasBounds = {
  left: 100,
  top: 50,
  width: 200,
  height: 100,
};

/**
 * フックを DOM へ繋いだだけの器。
 *
 * キャンバスは中身を文字列の HTML で流し込むので、フックは名前の属性で要素を引く。
 * ここでも同じ属性を持つ要素を 1 つ置き、掴めたか / click が選択まで届いたかを読めるようにする
 * （ハンドルの見た目は features/editor/features/canvas/components/artboard-canvas の
 * 責務なのでここでは扱わない）。
 */
function NodeResizeHarness({
  selection,
  onResize,
}: Readonly<{
  selection: DocumentSelection;
  onResize: (edit: ResizeEdit, continuity: EditContinuity) => void;
}>) {
  const [grabbed, setGrabbed] = useState("押していない");
  const [clicked, setClicked] = useState("click は届いていない");
  const nodeResize = useNodeResize({
    resizable: NodeResize.resizable(selection),
    selection,
    view: CanvasView.create(),
    onResize,
  });

  return (
    <div
      data-testid="canvas-content"
      {...nodeResize.dragHandlers}
      onClickCapture={nodeResize.onClickCapture}
    >
      <button
        type="button"
        data-name="panel"
        data-testid="panel"
        onPointerDown={(event) =>
          setGrabbed(nodeResize.grabAt(event) ? "掴んだ" : "掴んでいない")
        }
        onClick={() => setClicked("選択に使う")}
      />
      <p data-testid="grabbed">{grabbed}</p>
      <p data-testid="clicked">{clicked}</p>
    </div>
  );
}

/**
 * 描かれた大きさをテスト用の値にした `panel`。
 * 掴める範囲と長さの決まり方は実物の node-resize が答える。
 */
function panel(): Element {
  const element = screen.getByTestId("panel");
  stubBounds(element, PanelBounds);
  return element;
}

function grabbed(): string {
  return screen.getByTestId("grabbed").textContent ?? "";
}

function clicked(): string {
  return screen.getByTestId("clicked").textContent ?? "";
}

test("選択中のノードの辺を押すとハンドルを掴む", () => {
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={vi.fn()}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });

  expect(grabbed()).toBe("掴んだ");
});

test("辺から離れたところを押してもハンドルは掴まない", () => {
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={vi.fn()}
    />,
  );

  pressPointer(panel(), { x: 200, y: 100 });

  expect(grabbed()).toBe("掴んでいない");
});

test("何も選んでいなければ辺を押してもハンドルは掴まない", () => {
  render(<NodeResizeHarness selection={setupSelection()} onResize={vi.fn()} />);

  pressPointer(panel(), { x: 298, y: 100 });

  expect(grabbed()).toBe("掴んでいない");
});

test("掴んだままポインタを動かすと動かした分の大きさが通知される", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });

  // まとまりの扱いは continuity の 3 件が専任で見るので、ここでは巻き込まない
  expect(onResize).toHaveBeenCalledWith(
    ResizeEdit.create([{ axis: "width", length: 240 }]),
    expect.anything(),
  );
});

test("掴んでいなければポインタを動かしても大きさは通知されない", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  movePointer(canvasContent(), { x: 338, y: 100 });

  expect(onResize).not.toHaveBeenCalled();
});

test("離したあとにポインタを動かしても大きさは通知されない", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  releasePointer(canvasContent(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });

  expect(onResize).not.toHaveBeenCalled();
});

test("ポインタがキャンバスの外へ出るとリサイズが取り消される", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  fireEvent.pointerLeave(canvasContent());
  movePointer(canvasContent(), { x: 338, y: 100 });

  expect(onResize).not.toHaveBeenCalled();
});

test("大きさを変えた直後の click は飲み込まれる", () => {
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={vi.fn()}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });
  releasePointer(canvasContent(), { x: 338, y: 100 });
  fireEvent.click(panel());

  expect(clicked()).toBe("click は届いていない");
});

test("枠の外で離した直後の click を受けたあとは、次の click が選択に届く", () => {
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={vi.fn()}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });
  releasePointer(canvasContent(), { x: 338, y: 100 });
  fireEvent.click(canvasContent());
  fireEvent.click(panel());

  expect(clicked()).toBe("選択に使う");
});

test("リサイズしていないときの click はそのまま選択に使える", () => {
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={vi.fn()}
    />,
  );

  fireEvent.click(panel());

  expect(clicked()).toBe("選択に使う");
});

test("掴んでから最初の通知は、直前の編集とは別のまとまりとして届く", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 318, y: 100 });

  expect(onResize.mock.calls.map(([, continuity]) => continuity)).toEqual([
    EditContinuities.Separate,
  ]);
});

test("続けてポインタを動かした通知は、同じまとまりの続きとして届く", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 318, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });

  expect(onResize.mock.calls.map(([, continuity]) => continuity)).toEqual([
    EditContinuities.Separate,
    EditContinuities.Continued,
  ]);
});

test("離して掴み直すと、そこからまた別のまとまりとして届く", () => {
  const onResize = vi.fn();
  render(
    <NodeResizeHarness
      selection={setupSelection(["panel"])}
      onResize={onResize}
    />,
  );

  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 318, y: 100 });
  releasePointer(canvasContent(), { x: 318, y: 100 });
  pressPointer(panel(), { x: 298, y: 100 });
  movePointer(canvasContent(), { x: 338, y: 100 });

  expect(onResize.mock.calls.map(([, continuity]) => continuity)).toEqual([
    EditContinuities.Separate,
    EditContinuities.Separate,
  ]);
});

/**
 * 2 軸とも固定した `panel` を `rotation` 度回したドキュメントと、それを選んだ選択。
 *
 * @param rotation `panel` の向き（度）
 * @returns `panel` を選んだ選択
 */
function rotatedPanelSelection(rotation: number): DocumentSelection {
  const designDocument = DesignDocument.create({
    artboards: [
      {
        name: "home",
        width: 360,
        height: 240,
        children: [
          {
            name: "panel",
            type: "Box",
            props: {
              widthMode: "fixed",
              width: 200,
              heightMode: "fixed",
              height: 100,
              rotation,
            },
            children: [],
          },
        ],
      },
    ],
  });
  return DocumentSelection.fromNames(designDocument, ["panel"]);
}

/**
 * 名前の属性を HTML の要素でないもの（svg）に持たせた器。svg はレイアウトの大きさ
 * （`offsetWidth` / `offsetHeight`）を持たないので、回っていると回る前の大きさが測れない。
 */
function SvgNodeResizeHarness({
  selection,
}: Readonly<{ selection: DocumentSelection }>) {
  const [grabbedText, setGrabbedText] = useState("押していない");
  const nodeResize = useNodeResize({
    resizable: NodeResize.resizable(selection),
    selection,
    view: CanvasView.create(),
    onResize: vi.fn(),
  });

  return (
    <div
      onPointerDown={(event) =>
        setGrabbedText(nodeResize.grabAt(event) ? "掴んだ" : "掴んでいない")
      }
    >
      <svg data-name="panel" data-testid="panel" aria-hidden="true" />
      <p data-testid="grabbed">{grabbedText}</p>
    </div>
  );
}

test("回る前の大きさを測れない要素でも、回っていなければ辺を押すとハンドルを掴む", () => {
  render(<SvgNodeResizeHarness selection={rotatedPanelSelection(0)} />);

  pressPointer(panel(), { x: 298, y: 100 });

  expect(grabbed()).toBe("掴んだ");
});

test("回っていて回る前の大きさを測れないときは、辺を押してもハンドルは掴まない", () => {
  render(<SvgNodeResizeHarness selection={rotatedPanelSelection(30)} />);

  pressPointer(panel(), { x: 298, y: 100 });

  expect(grabbed()).toBe("掴んでいない");
});

import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Result } from "../../src/utils/Result.ts";
import { resolveDesignScreen, runVisualParity } from "./visual-parity.mjs";

const DesignLabels = ["Default", "Assets", "Assets · Instance", "Tokens", "Error", "Context menu"];
const DefaultStory = "features-editor-openeddocumenteditor--default";
const BlackPixels = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAC0lEQVR4nGNgAAMAAAcAAbKGrPQAAAAASUVORK5CYII=", "base64");
const ChangedPixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4//8/AwMDAA74Av7Ji4P1AAAAAElFTkSuQmCC", "base64");
const NarrowerPixels = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC", "base64");
const FixtureViewport = { width: 2, height: 1 };
const ResultFiles = ["design.png", "diff.png", "report.json", "story.png"];

/** 比較を一回ずつ隔離し、出力する前に存在しないディレクトリを渡す。 */
async function withComparisonDirectory(verify) {
  const root = await mkdtemp(join(tmpdir(), "visual-parity-cases-"));
  try {
    return await verify({ design: "Default", story: DefaultStory, out: join(root, "comparison") });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** ブラウザ撮影の代わりに既知のピクセルを持つ PNG を書き出す。 */
function captureFixture(storyPng) {
  return async ({ designPath, storyPath }) => {
    await Promise.all([writeFile(designPath, BlackPixels), writeFile(storyPath, storyPng)]);
    return Result.ok(FixtureViewport);
  };
}

/** 3 枚の PNG、差の画素数、レポートが比較結果と一致するかを確かめる。 */
async function compareFixture(storyPng, expected) {
  return withComparisonDirectory(async (request) => {
    const result = await runVisualParity(request, captureFixture(storyPng));
    if (!Result.isOk(result)) {
      return result.error.kind;
    }
    const files = (await readdir(request.out)).sort();
    if (!isDeepStrictEqual(files, ResultFiles)) {
      return "incomplete-output";
    }
    const [design, story, diff, report] = await Promise.all([
      readFile(join(request.out, "design.png")),
      readFile(join(request.out, "story.png")),
      readFile(join(request.out, "diff.png")),
      readFile(join(request.out, "report.json"), "utf8").then(JSON.parse),
    ]);
    const pngHeader = BlackPixels.subarray(0, 24);
    const capturesMatch = design.equals(BlackPixels) && story.equals(storyPng);
    const diffIsPngOfSameSize = diff.subarray(0, 24).equals(pngHeader);
    const countMatches = result.value.diffPixels === expected.diffPixels && report.diffPixels === expected.diffPixels;
    const statusMatches = result.value.status === expected.status && report.status === expected.status;
    const hasExpectedProof = capturesMatch && diffIsPngOfSameSize && countMatches && statusMatches;
    if (!hasExpectedProof) {
      return "incorrect-output";
    }
    return `${expected.status}-with-3-png`;
  });
}

const VisualParityCases = [
  {
    label: "UI 案の六つの名前をその画面として解決する",
    expected: "accepted-six",
    measure() {
      const resolved = DesignLabels.map((label) => resolveDesignScreen(label));
      const failure = resolved.find((result) => !Result.isOk(result));
      if (failure) {
        return failure.error.kind;
      }
      const actual = resolved.map(({ value }) => value);
      return isDeepStrictEqual(actual, DesignLabels) ? "accepted-six" : "different-label";
    },
  },
  {
    label: "UI 案にない名前を拒否する",
    expected: "unknown-design",
    measure() {
      const result = resolveDesignScreen("__proto__");
      return Result.isOk(result) ? "accepted" : result.error.kind;
    },
  },
  {
    label: "同寸の画像に違う画素があれば画素数と三枚の PNG を出す",
    expected: "different-with-3-png",
    measure: () => compareFixture(ChangedPixel, { status: "different", diffPixels: 1 }),
  },
  {
    label: "同一の画像なら差をゼロとし三枚の PNG を出す",
    expected: "match-with-3-png",
    measure: () => compareFixture(BlackPixels, { status: "match", diffPixels: 0 }),
  },
  {
    label: "寸法の違う画像を比較の失敗として返す",
    expected: "dimension-mismatch",
    measure: () => withComparisonDirectory(async (request) => {
      const result = await runVisualParity(request, captureFixture(NarrowerPixels));
      return Result.isOk(result) ? "compared" : result.error.kind;
    }),
  },
  {
    label: "既存の出力先を拒否し内容を残す",
    expected: "refused-output",
    measure: () => withComparisonDirectory(async (request) => {
      const contents = "別の作業の記録";
      const marker = join(request.out, "keep.txt");
      await mkdir(request.out);
      await writeFile(marker, contents);
      const result = await runVisualParity(request, captureFixture(ChangedPixel));
      const files = await readdir(request.out).catch(() => []);
      const saved = await readFile(marker, "utf8").catch(() => "");
      const preservesOutput = isDeepStrictEqual(files, ["keep.txt"]) && saved === contents;
      if (!preservesOutput) {
        return "changed-output";
      }
      return Result.isOk(result) ? "compared" : result.error.kind;
    }),
  },
  {
    label: "story の撮影に失敗したら比較結果を出さない",
    expected: "capture-failed",
    measure: () => withComparisonDirectory(async (request) => {
      const result = await runVisualParity(request, async ({ designPath }) => {
        await writeFile(designPath, BlackPixels);
        return Result.err({ kind: "capture-failed", surface: "story", message: "撮影できない story" });
      });
      const files = await readdir(request.out).catch(() => []);
      const fabricatedPng = files.includes("diff.png") || files.includes("story.png");
      const report = await readFile(join(request.out, "report.json"), "utf8")
        .then(JSON.parse, () => ({}));
      const fabricatedVerdict = "diffPixels" in report || ["match", "different"].includes(report.status);
      const fabricatedOutput = fabricatedPng || fabricatedVerdict;
      if (fabricatedOutput) {
        return "fabricated-output";
      }
      return Result.isOk(result) ? "compared" : result.error.kind;
    }),
  },
];

const caseId = process.argv[2];
const selected = caseId === undefined
  ? VisualParityCases
  : VisualParityCases.filter((_test, index) => String(index + 1) === caseId);
if (selected.length === 0) {
  console.error(`比較の判定表にケース ${caseId} はありません`);
  process.exitCode = 1;
}
for (const { label, expected, measure } of selected) {
  const actual = await Promise.resolve().then(measure).catch((error) => {
    console.error(error);
    return "broken";
  });
  if (actual === expected) {
    console.log(`ok   ${label}`);
    continue;
  }
  console.log(`NG   expected=${expected} got=${actual}  ${label}`);
  process.exitCode = 1;
}

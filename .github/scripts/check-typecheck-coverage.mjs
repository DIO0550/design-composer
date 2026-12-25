// 追跡しているコードが `pnpm run typecheck` の対象に入っているかを検査する(分類 `type`、pr-1617)。
// 対象から漏れたファイルは型エラーがあっても tsc が何も言わず、typecheck は通ったままになる。
//
// 終了コード: 0 = 漏れなし / 1 = 漏れあり / 2 = 検査できない
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import ts from "typescript";
import { hasTypeScriptExtension } from "./lib/typescript-syntax-check.mjs";

const RootConfigPath = "tsconfig.json";
// ここの JavaScript は node がそのまま実行する検査スクリプトで、挙動は判定表(`*-cases.*`)が守る。
const PlainScriptDirectory = ".github/scripts/";
const JavaScriptExtensions = new Set([".js", ".jsx", ".mjs", ".cjs"]);

const OutsideTypecheckMessage = "tsconfig の対象に入っていません。include に入れてください";
const JavaScriptMessage = `JavaScript は型検査されません。TypeScript で書いてください(${PlainScriptDirectory} は対象外)`;

/**
 * tsconfig の読み取りに失敗した理由を 1 つの Error にする。
 * @param diagnostics TypeScript が返した診断
 * @returns 診断の文を並べた Error
 */
function configError(diagnostics) {
  const messages = diagnostics.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, "\n"));
  return new Error(messages.join("\n"));
}

/**
 * tsconfig と、そこから references で辿れる tsconfig が対象にするファイルを集める。
 * @param rootConfigPath 起点の tsconfig の絶対パス
 * @returns 型検査の対象になるファイルの絶対パス
 * @throws tsconfig を読めない・解釈できないとき
 */
function typecheckedPaths(rootConfigPath) {
  const paths = new Set();
  const visited = new Set();
  const pending = [rootConfigPath];
  while (pending.length > 0) {
    const configPath = pending.pop();
    if (visited.has(configPath)) {
      continue;
    }
    visited.add(configPath);
    const host = {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw configError([diagnostic]);
      },
    };
    const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, host);
    if (config.errors.length > 0) {
      throw configError(config.errors);
    }
    for (const fileName of config.fileNames) {
      paths.add(resolve(fileName));
    }
    pending.push(...(config.projectReferences ?? []).map((reference) => resolve(ts.resolveProjectReferencePath(reference))));
  }
  return paths;
}

/**
 * git が追跡していて、作業ツリーに残っているファイルを並べる。
 * @returns リポジトリのルートからの相対パス
 * @throws git を実行できないとき
 */
function trackedPaths() {
  const output = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return output.split("\0").filter((path) => path !== "" && existsSync(path));
}

/**
 * 型検査から漏れているファイルを報告する文を作る。
 * @param path リポジトリのルートからの相対パス
 * @param typechecked 型検査の対象になるファイルの絶対パス
 * @returns 違反の文。違反がなければ空の配列
 */
function violationsOf(path, typechecked) {
  const isUncheckedTypeScript = hasTypeScriptExtension(path) && !typechecked.has(resolve(path));
  if (isUncheckedTypeScript) {
    return [`${path}: ${OutsideTypecheckMessage}`];
  }
  const isUncheckedJavaScript = JavaScriptExtensions.has(extname(path)) && !path.startsWith(PlainScriptDirectory);
  return isUncheckedJavaScript ? [`${path}: ${JavaScriptMessage}`] : [];
}

try {
  const typechecked = typecheckedPaths(resolve(RootConfigPath));
  const violations = trackedPaths().flatMap((path) => violationsOf(path, typechecked));
  for (const violation of violations) {
    console.error(violation);
  }
  process.exitCode = violations.length > 0 ? 1 : 0;
} catch (error) {
  console.error(`型検査の対象を調べられませんでした: ${error.message}`);
  process.exitCode = 2;
}

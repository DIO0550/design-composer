import { Result } from "../../src/utils/Result.ts";

/**
 * UI 案の画面名を確定する。
 *
 * @param label 比較対象として入力された画面名
 * @returns 確定した画面名、または未知の画面を表す失敗
 */
export function resolveDesignScreen(_label) {
  return Result.err({ kind: "not-run" });
}

/**
 * 指定した画面を撮影し、差分の画像と比較結果を出力する。
 *
 * @param request 比較する画面名・story ID と、新規出力先の指定
 * @param captureScreens 画面名・story ID・両撮影先を受け取り、ビューポートまたは失敗を返す撮影口
 * @returns 比較結果、または実行できなかった理由
 */
export async function runVisualParity(_request, _captureScreens) {
  return Result.err({ kind: "not-run" });
}

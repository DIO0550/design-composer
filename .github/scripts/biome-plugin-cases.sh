#!/usr/bin/env bash
#
# Biome の GritQL プラグイン（`biome-plugins/`）の判定表。ケースごとに 1 ファイルを置いて実物の Biome で
# lint し、deny / pass / miss が期待どおりかを 1 コマンドで確かめる。
#
# 使い方: bash .github/scripts/biome-plugin-cases.sh
# 出力が `ok` だけなら期待どおり。`NG` が 1 行でも出たら判定が変わっている。
#
# **表を置くのは、プラグインの誤りが「黙って何も止めない」形で現れるから。** パターンの綴りの誤りでも
# Biome はエラーを出さず、`src` に違反が無い限り `pnpm exec biome check` は緑のまま残る。
#
# ケースごとに `$work` へ実物の `biome.json` と `biome-plugins/` を写し、`src/` の下にファイルを 1 つ置いて
# `biome lint` を走らせる。判定は終了コードと見出し `plugin` の突き合わせ（`cases-report.sh` の `decide`）。
# 置くファイルの中身は `printf '%b'` で書く（`\n` が改行になる）。
#
# 表は `期待|ケース名|置くパス|中身` の 1 行 1 ケース。
#
# | 期待 | 意味 |
# | --- | --- |
# | `deny` | プラグインの診断として報告してほしい |
# | `pass` | 報告してはいけない（誤検知したら信用を失う側） |
# | `miss` | **意図した取りこぼし。** プラグインが見ない書き方 |
set -uo pipefail

scripts_dir="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$scripts_dir/../.." && pwd)"
biome_bin="$repo_root/node_modules/.bin/biome"
work="$(mktemp -d)" || exit 1
trap 'rm -rf "$work"' EXIT

source "$repo_root/.claude/hooks/lib/cases-report.sh"

# 1 ケース分のファイルを置いて Biome を走らせ、`decide` で pass / deny / broken を決める。
#
# $1 置くパス（`$work` からの相対）
# $2 中身（`printf '%b'` で書く）
verdict() {
  local path="$1" body="$2" output status
  rm -rf "${work:?}/src"
  mkdir -p "$work/$(dirname "$path")"
  printf '%b' "$body" >"$work/$path"
  output="$(cd "$work" && "$biome_bin" lint --max-diagnostics=none "$path" 2>&1)" && status=0 || status=$?
  decide "$output" "$status" "^${path}:[0-9]+:[0-9]+ plugin "
}

cp "$repo_root/biome.json" "$work/biome.json"
cp -r "$repo_root/biome-plugins" "$work/biome-plugins"
# `vcs.useIgnoreFile` が git の作業ツリーと `.gitignore` を探すので、一時フォルダにも両方を置く。
git -C "$work" init -q
: >"$work/.gitignore"

cases_before=$cases_reported
while IFS='|' read -r expected label path body; do
  [ -n "$path" ] || continue
  report "$expected" "$(normalize_miss "$expected" "$(verdict "$path" "$body")")" "$label"
done <<'CASES'
deny|`typeof v === "object" && v !== null` を書き写した(#1256 の再発形)|src/libs/ipc/index.ts|export const f = (v: unknown) => typeof v === "object" && v !== null;\n
deny|否定の形(`!==` と `=== null` を論理和でつなぐ)を書き写した|src/libs/ipc/index.ts|export const f = (v: unknown) => {\n  if (typeof v !== "object" || v === null) {\n    return 0;\n  }\n  return 1;\n};\n
deny|.tsx の中で書き写した|src/features/x/components/y/index.tsx|export const f = (v: unknown) => typeof v === "object" && v !== null;\n
deny|配列を外す判定が別の値に掛かっている|src/libs/ipc/index.ts|export const f = (v: unknown, w: unknown) => typeof v === "object" && v !== null && !Array.isArray(w);\n
pass|`ObjectEx.isObject` の定義そのもの|src/utils/ObjectEx.ts|export const isObject = (v: unknown) => typeof v === "object" && v !== null;\n
pass|`ObjectEx.isObject` を通している|src/libs/ipc/index.ts|import { ObjectEx } from "@/utils/ObjectEx";\nexport const f = (v: unknown) => ObjectEx.isObject(v);\n
pass|配列まで外す判定は別の述語なので見ない|src/libs/ipc/index.ts|export const f = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);\n
pass|配列まで外す否定の判定は別の述語なので見ない|src/libs/ipc/index.ts|export const f = (v: unknown) => typeof v !== "object" || v === null || Array.isArray(v);\n
pass|配列まで外す判定の間に別の条件が挟まる|src/libs/ipc/index.ts|export const f = (v: unknown) => typeof v === "object" && v !== null && "key" in v && !Array.isArray(v);\n
pass|配列まで外す否定の判定の間に別の条件が挟まる|src/libs/ipc/index.ts|export const f = (v: unknown) => typeof v !== "object" || v === null || !("key" in v) || Array.isArray(v);\n
pass|括弧でくくった論理式の外で配列まで外す|src/libs/ipc/index.ts|export const f = (v: unknown) => (typeof v === "object" && v !== null && "key" in v) && !Array.isArray(v);\n
deny|間に条件を挟んだ配列判定が別の値に掛かっている|src/libs/ipc/index.ts|export const f = (v: unknown, w: unknown) => typeof v === "object" && v !== null && "key" in v && !Array.isArray(w);\n
deny|関数呼び出しの中で閉じた判定の外で配列を外す|src/libs/ipc/index.ts|declare function g(x: boolean, y: number): boolean;\nexport const f = (v: unknown) => g(typeof v === "object" && v !== null, 1) && !Array.isArray(v);\n
deny|配列判定が論理和でつながっている(配列を外していない)|src/libs/ipc/index.ts|export const f = (v: unknown) => (typeof v === "object" && v !== null) || !Array.isArray(v);\n
pass|`typeof` と `null` の比較が別の値に掛かっている|src/libs/ipc/index.ts|export const f = (v: unknown, w: unknown) => typeof v === "object" && w !== null;\n
miss|順序を入れ替えた `v !== null && typeof v === "object"`(意図した取りこぼし)|src/libs/ipc/index.ts|export const f = (v: unknown) => v !== null && typeof v === "object";\n
deny|空でない並びを書き写した(#1091 の再発形)|src/features/x/domains/y/index.ts|type C = { a: number };\nexport const f = (xs: readonly [C, ...C[]]) => xs;\n
deny|2 件以上の並びを書き写した|src/domains/dcmp/x/index.ts|type C = { a: number };\nexport const f = (xs: readonly [C, C, ...C[]]) => xs;\n
deny|型引数を持つ要素型の空でない並び|src/libs/ipc/index.ts|type C = { a: number };\nexport const f = (xs: readonly [Map<string, C>, ...Map<string, C>[]]) => xs;\n
pass|`NonEmptyArray` の定義そのもの|src/types/NonEmptyArray.ts|export type NonEmptyArray<T> = readonly [T, ...T[]];\n
pass|`NonEmptyArray` を通している|src/libs/ipc/index.ts|import type { NonEmptyArray } from "@/types/NonEmptyArray";\ntype C = { a: number };\nexport const f = (xs: NonEmptyArray<C>) => xs;\n
pass|先頭と残りの要素型が違う並びは別の型なので見ない|src/libs/ipc/index.ts|type C = { a: number };\nexport const f = (xs: readonly [C, ...number[]]) => xs;\n
pass|2 件目の型が違う並びは別の型なので見ない|src/libs/ipc/index.ts|type C = { a: number };\nexport const f = (xs: readonly [C, number, ...C[]]) => xs;\n
miss|`readonly` を付けない可変の並び(意図した取りこぼし)|src/libs/ipc/index.ts|type C = { a: number };\nexport const f = (xs: [C, ...C[]]) => xs;\n
miss|残りを `readonly C[]` で書いた並び(意図した取りこぼし)|src/libs/ipc/index.ts|type C = { a: number };\nexport const f = (xs: readonly [C, ...readonly C[]]) => xs;\n
CASES
report_cases_ran CASES "$cases_before"

exit "$cases_failed"

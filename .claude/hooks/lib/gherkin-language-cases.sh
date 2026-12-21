#!/usr/bin/env bash
#
# Gherkin の言語指定の検査の判定表。`gherkin-language-violations.py` へ小さな `.feature` を流し、
# deny / pass が期待どおりかを 1 コマンドで確かめる。
#
# 使い方: bash .claude/hooks/lib/gherkin-language-cases.sh
# 出力が `ok` だけなら期待どおり。`NG` が 1 行でも出たら判定が変わっている。
#
# **表をファイルに置くのは、「最初のキーワード行より前だけを見る」がこの検査の中心なのに、
# 検出器を呼ぶだけの層は `e2e/features` に違反が無い限り緑のままだから。**
#
# 判定の決め方（終了コードと報告の見出しの突き合わせ）は `cases-report.sh` の `decide` が持つ。
#
# 表は `期待|ケース名|.feature の中身` の 1 行 1 ケース。中身は `printf '%b'` で展開するので、
# 改行は `\n` と書く。BOM は `\xef\xbb\xbf` と書く。期待は `deny`（違反として報告してほしい、exit 1）と `pass`
# （報告してはいけない、誤検知したら信用を失う側）の 2 つ。
set -uo pipefail

lib_dir="$(cd "$(dirname "$0")" && pwd)"
detector="$lib_dir/gherkin-language-violations.py"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# 判定の読み取りと報告は判定表どうしで共有する（`cases_failed` / `decide` / `report`）。
source "$lib_dir/cases-report.sh"

# 検出器を 1 度走らせ、`decide` で pass / deny / broken を決める。
verdict() {
  local output status
  output="$(python3 "$detector" "$work/features")" && status=0 || status=$?
  decide "$output" "$status" '^\[gherkin-language\]'
}

cases_before=$cases_reported
while IFS='|' read -r expected label body; do
  [ -n "$label" ] || continue
  rm -rf "${work:?}/features"
  mkdir -p "$work/features/layers"
  printf '%b' "$body" > "$work/features/layers/history.feature"
  report "$expected" "$(verdict)" "$label"
done <<'CASES'
pass|キーワードが英語で言語指定が無い|Feature: レイヤー名の編集履歴\n\n  Scenario: 取り消す\n    Given 開いている\n
deny|冒頭で日本語を指定している(pr-1617 の初版の形)|# language: ja\n機能: レイヤー名の編集履歴\n\n  シナリオ: 取り消す\n    前提 開いている\n
deny|空白を詰めた言語指定も Cucumber は読む|#language:ja\n機能: レイヤー名の編集履歴\n
deny|BOM 付きで保存した言語指定も Cucumber は読む|\xef\xbb\xbf# language: ja\n機能: レイヤー名の編集履歴\n
deny|空行とコメントの後ろの言語指定も Cucumber は読む|\n# シナリオの説明\n# language: ja\n機能: レイヤー名の編集履歴\n
pass|英語を明示した言語指定|# language: en\nFeature: レイヤー名の編集履歴\n
pass|Feature の後ろの言語指定はただのコメント|Feature: レイヤー名の編集履歴\n# language: ja\n  Scenario: 取り消す\n
CASES
report_cases_ran CASES "$cases_before"

# 種別の綴りが docstring の一覧と食い違っていないか。
report_documented_kinds "$detector"

# 走査ルートが無いときは、何も見ずに通さず exit 2 で止まるか。
missing_status=0
python3 "$detector" "$work/missing" >/dev/null || missing_status=$?
missing_verdict=broken
if [ "$missing_status" -eq 2 ]; then
  missing_verdict=pass
fi
report pass "$missing_verdict" "走査ルートが無ければ exit 2 で止まる"

exit "$cases_failed"

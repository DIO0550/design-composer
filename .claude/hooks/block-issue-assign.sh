#!/usr/bin/env bash
#
# 自リポジトリの Issue に assignee を付ける呼び出し(`mcp__github__issue_write` の `assignees` /
# `gh issue create --assignee` / `gh issue edit --add-assignee` / `gh api` の assignees)を拒否する PreToolUse フック
# (`AGENTS.md`「Issue に紐づいて起動したら、セッションの URL を Issue に残す」。`parallel-issue-work`)。
#
# どの形を assign とみなすかは、検出器 lib/issue-assign-violations.py の docstring だけが持つ。ここは入力を
# 渡して、報告を deny の JSON にするだけ。
#
# python3 が使えなければ通し、検出器が異常終了したら止める(`block-issue-without-flow-kind.sh` と同じ非対称)。
set -uo pipefail

hook_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
detector_lib_dir="$(cd "$hook_dir/../../.github/scripts/lib" && pwd)"
source "$detector_lib_dir/detector-precondition.sh"
source "$detector_lib_dir/detector-report.sh"
detector="$hook_dir/lib/issue-assign-violations.py"

# deny の JSON を標準出力へ書く。jq を使わない理由は `block-issue-without-flow-kind.sh` の同名の関数と同じ。
#
# $1 deny の理由
print_deny() {
  printf '%s' "$1" | python3 -c '
import json, sys
reason = sys.stdin.read()
print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}, ensure_ascii=False))
'
}

input="$(cat)"

# assign の入力は、どの形でも `issue` を含む(ツール名・サブコマンド・エンドポイント)。`assignee` だけで絞ると
# `gh issue create -a` を取りこぼす。検出器より広く絞り、無関係な呼び出しで python3 を起動しない。
[[ "$input" == *issue* ]] || exit 0

python3_usable || exit 0

origin_url="$(git -C "$hook_dir/../.." remote get-url origin 2>/dev/null || true)"

if ! report="$(printf '%s' "$input" | detector_report '^\[' "$detector" --origin-url "$origin_url" 2>/dev/null)"; then
  print_deny "Issue の assign の検査(${detector})が異常終了したため、検査できませんでした。検査していない assign を通さないよう止めました。

標準入力にこの呼び出しの PreToolUse の JSON を渡して \`python3 ${detector} --origin-url <origin の URL>\` を走らせ、検出器が落ちた原因を直してください。"
  exit 0
fi
grep -q '^\[' <<<"$report" || exit 0

print_deny "Issue に assignee を付ける呼び出しのため、止めました。

${report}"

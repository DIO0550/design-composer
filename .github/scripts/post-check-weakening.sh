#!/usr/bin/env bash
# BASE HEAD の検査結果を PR の固定コメントへ反映する。
set -euo pipefail
scripts="$(cd "$(dirname "$0")" && pwd)"
body="$(mktemp)"
trap 'rm -f "$body"' EXIT

generate_report() {
  python3 "$scripts/check-weakening.py" "$1" "$2" >"$body" && [ -s "$body" ]
}

if ! generate_report "$1" "$2"; then
  printf '## 検査の変更\n\n未検査 — レポートの生成に失敗しました。\n' >"$body"
fi

# 古い run の再実行で、追加 push 後の結果を戻さない。
if ! head="$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}" --jq .head.sha)"; then
  echo '::warning::PR の最新コミットを確認できず、検査の変更を投稿できませんでした'
  exit 0
fi
if [ "$head" != "$2" ]; then
  echo 'PR の最新コミットと異なるため、検査の変更は投稿しません'
  exit 0
fi

# 解消時は既存の通知だけを差し替える。
missing=post
if [ "$(head -1 "$body")" = '<!-- check-weakening: clear -->' ]; then
  missing=skip
fi
bash "$scripts/upsert-sticky-comment.sh" \
  --author 'github-actions[bot]' --marker '<!-- sticky-comment: check-weakening -->' \
  --body-file "$body" --if-missing "$missing" || {
  status=$?
  [ "$status" = 1 ] || exit "$status"
  echo '::warning::検査の変更を PR に反映できませんでした'
}

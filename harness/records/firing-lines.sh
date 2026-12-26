#!/usr/bin/env bash
# 指定セッションの発火ログを記録用の行に変換する。
# 使い方: bash harness/records/firing-lines.sh <session_id>
set -euo pipefail

records_dir="$(cd "$(dirname "$0")" && pwd)"
source "$records_dir/../../.claude/hooks/lib/firings-log.sh"

# 空の ID で共通の unknown ログを読むと別セッションの発火が混ざる。
log_file=""
if [ -n "${1:-}" ]; then
  log_file="$(firings_log_path "$1")"
fi

unmeasured='- 発火: 計測対象外(フック不発)'
if [ ! -f "$log_file" ]; then
  echo "$unmeasured"
  exit 0
fi

awk -F '\t' -v unmeasured="$unmeasured" '
  NR == 1 { measured = ($2 == "session") }
  $2 ~ /^(skill|agent)$/ {
    if (++counts[$3] == 1) names[++total] = $3
  }
  END {
    if (!measured) {
      print unmeasured
      exit
    }
    if (!total) print "- 発火: 無し"
    for (i = 1; i <= total; i++) {
      printf "- 発火: `%s` %d回\n", names[i], counts[names[i]]
    }
  }
' < "$log_file"

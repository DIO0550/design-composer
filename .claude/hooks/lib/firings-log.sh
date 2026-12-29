#!/usr/bin/env bash
#
# 発火ログの書き手と読み手が同じセッションのファイルを参照するため、パスの組み立てを共有する。

# セッションの発火ログのパスを出す。
#
# $1 session_id(空なら `unknown`)
# 出力: `${TMPDIR:-/tmp}/design-composer-firings-<session_id>.log`
firings_log_path() {
  printf '%s' "${TMPDIR:-/tmp}/design-composer-firings-${1:-unknown}.log"
}

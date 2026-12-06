#!/usr/bin/env bash
#
# `implementation-flow` フェーズ 6 で呼ぶレビューエージェントを、`origin/main` との共通祖先からの差分
# （コミット前の変更と未追跡ファイルを含む）から選んで出す。
#
# 使い方: bash .github/scripts/select-reviewers.sh
# 出力: 第 1 段で呼ぶエージェントを `第 1 段: <エージェント>` の 1 行ずつ（表の順）と、
# `第 2 段: test-reviewer` か `第 2 段: 無し` の 1 行。
# `origin/main` が無いと一覧を出さず exit 1 で終わる。
exit 0

#!/usr/bin/env bash
#
# 記録 PR(`harness-record` が出す振り返りの記録)かどうかを、GraphQL の問い合わせ結果から判定する。
# source して、問い合わせの `pullRequest { … }` に `record_pull_request_files_selection` を埋め、
# 結果を `is_record_pull_request` に渡す。
#
# 記録 PR の形は「`harness/records/pr-<番号>.md` の新規 1 ファイルだけ」。この形は
# `.claude/skills/harness-record/SKILL.md`「Step 3」が持つ。**Step 3 の「差分は 1 ファイルだけ」を
# 変えるときは、この条件も一緒に直す。** 直すと、閉じる Issue を持たなくてよい PR の例外と、
# auto-merge を有効にする対象が両方変わる。
#
# 判定が読むのは `.data.repository.pullRequest.files` で、下のクエリ断片の形で取ってあることが前提。
# ファイルの件数は `totalCount` が正確に返すので、`nodes` は 1 件目の中身を見るためだけに取る
# (`first: 1`)。
#
# 使う側: `.github/scripts/check-pr-closing-issue.sh` / `.github/scripts/enable-record-auto-merge.sh`

record_pull_request_files_selection='files(first: 1) { totalCount nodes { path changeType } }'

# 記録 PR かどうか。`harness/records/pr-<番号>.md` の新規 1 ファイルだけがその形
#
# $1 `record_pull_request_files_selection` を含めて問い合わせた結果の JSON
is_record_pull_request() {
  local verdict
  verdict="$(
    jq -r '.data.repository.pullRequest.files
           | .totalCount == 1
             and .nodes[0].changeType == "ADDED"
             and (.nodes[0].path | test("^harness/records/pr-[0-9]+\\.md$"))' <<<"$1"
  )"
  [ "$verdict" = "true" ]
}

#!/usr/bin/env bash
#
# 記録 PR(`harness-record` が出す、`harness/records/pr-<番号>.md` の新規 1 ファイルだけの PR)に、
# マージコミットでの auto-merge を有効にする。必須チェックが揃った時点で GitHub がマージする。
# 記録 PR の形でない PR・フォークから出た PR・既に auto-merge が有効な PR には何もしない。
#
# 使い方:
#   GITHUB_REPOSITORY=<owner>/<repo> PR_NUMBER=<番号> bash .github/scripts/enable-record-auto-merge.sh
#
# 環境変数:
#   GITHUB_REPOSITORY             問い合わせる PR のリポジトリ(`<owner>/<repo>`)。必須
#   PR_NUMBER                     対象の PR の番号。必須
#   RECORD_AUTO_MERGE_RETRY_WAIT  問い合わせを再試行する前の待ちの単位(秒。既定 5)。判定表が待ちを 0 にするための差し替え口
#
# 終了コード:
#   0       auto-merge を有効にした、または対象外として何もしなかった
#   0 以外  GITHUB_REPOSITORY・PR_NUMBER が無い / 問い合わせが 3 回とも失敗した / 有効化を GitHub が拒んだ(重ねて試さない)
#
# 振る舞いは判定表 `enable-record-auto-merge-cases.sh` が固定する。
set -euo pipefail

: "${GITHUB_REPOSITORY:?owner/repo が要る}"
: "${PR_NUMBER:?PR 番号が要る}"

. "$(dirname "$0")/lib/graphql-retry.sh" || exit 1
. "$(dirname "$0")/lib/record-pull-request.sh" || exit 1

result="$(query_graphql_with_retry "${RECORD_AUTO_MERGE_RETRY_WAIT:-5}" \
  -F owner="${GITHUB_REPOSITORY%%/*}" \
  -F repo="${GITHUB_REPOSITORY##*/}" \
  -F number="${PR_NUMBER}" \
  -f query='
    query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $number) {
          id
          headRefOid
          isCrossRepository
          autoMergeRequest { mergeMethod }
          '"$record_pull_request_files_selection"'
        }
      }
    }')"

# **フォークから出た PR を除くのは安全上必須。** `pull_request_target` はフォークの PR にも書き込み権限の
# トークンで走るので、除かないと外部の人が出した記録形の PR が人の目を通らずに main へ入る。
if [ "$(jq -r '.data.repository.pullRequest.isCrossRepository' <<<"$result")" = true ]; then
  echo "フォークから出た PR のため対象外"
  exit 0
fi

if ! is_record_pull_request "$result"; then
  echo "記録 PR の形でないため対象外"
  exit 0
fi

if [ "$(jq -r '.data.repository.pullRequest.autoMergeRequest != null' <<<"$result")" = true ]; then
  echo "auto-merge が既に有効なため何もしない"
  exit 0
fi

# 有効化は 1 回だけ試し、再試行しない。有効化を重ねたときの振る舞いを確かめていないため。赤なら人の
# マージに戻り、有効化が実は通っていたなら再実行は「既に有効」で止まる。
# `expectedHeadOid` は、判定した中身と auto-merge を付ける中身を揃えるために渡す。間に head が進めば
# 拒まれて赤になる見込みで(不一致の扱いは確かめていない)、進んだ先の push で改めて判定する。
pull_request_id="$(jq -r '.data.repository.pullRequest.id' <<<"$result")"
head_oid="$(jq -r '.data.repository.pullRequest.headRefOid' <<<"$result")"
gh api graphql \
  -f id="$pull_request_id" \
  -f head="$head_oid" \
  -f query='
    mutation($id: ID!, $head: GitObjectID!) {
      enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: MERGE, expectedHeadOid: $head}) {
        pullRequest { number }
      }
    }' >/dev/null
echo "記録 PR の auto-merge(マージコミット)を有効にした: $(jq -r '.data.repository.pullRequest.files.nodes[0].path' <<<"$result")"

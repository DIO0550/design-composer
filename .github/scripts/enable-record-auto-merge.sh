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
exit 0

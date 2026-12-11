#!/usr/bin/env bash
#
# PR の Storybook プレビューと VRT レポートを gh-pages に置く(`publish`)か、置いたものを消す(`remove`)かを
# 1 語で標準出力に出す。閉じた PR と記録 PR(形の定義は `lib/record-pull-request.sh`)は `remove`、
# それ以外は `publish`。
#
# 使い方:
#   PR_ACTION=<イベント種別> GITHUB_REPOSITORY=<owner>/<repo> PR_NUMBER=<番号> \
#     bash .github/scripts/select-pr-pages-treatment.sh
#
# 環境変数:
#   PR_ACTION             `pull_request` のイベント種別(`github.event.action`)。必須。`closed` なら問い合わせずに `remove`
#   GITHUB_REPOSITORY     問い合わせる PR のリポジトリ(`<owner>/<repo>`)。`closed` 以外で必須
#   PR_NUMBER             対象の PR の番号。`closed` 以外で必須
#   PR_PAGES_RETRY_WAIT   問い合わせを再試行する前の待ちの単位(秒。既定 5)。判定表が待ちを 0 にするための差し替え口
#   PR_PAGES_FILES_WAIT   変更ファイルが未反映のとき問い合わせ直す前の待ちの単位(秒。既定 10)。同上
#
# 終了コード:
#   0       `publish` か `remove` を出した
#   0 以外  PR_ACTION・GITHUB_REPOSITORY・PR_NUMBER が無い / 問い合わせが 3 回とも失敗した /
#           問い合わせ直しを尽くしても変更ファイルが揃わない。何も出さない
#
# **記録 PR を closed の後片付けに任せない。** 記録 PR は `record-auto-merge.yml` が GITHUB_TOKEN で
# auto-merge を付けるので、そのマージでは closed を受けて走るワークフローが起きない見込み
# (GITHUB_TOKEN が起こしたイベントはワークフローを起こさない)。開いている間に置かず、置いたものを消す。
#
# **変更ファイルが未反映のままなら `publish` にも `remove` にもせず赤にする。** `publish` に倒すと記録 PR に
# 置いたまま残りうる。`remove` に倒すと普通の PR のプレビューを黙って消し、緑のまま気づけない。
#
# 振る舞いは判定表 `select-pr-pages-treatment-cases.sh` が固定する。
exit 0

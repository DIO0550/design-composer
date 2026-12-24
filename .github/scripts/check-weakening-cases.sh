#!/usr/bin/env bash
# bash .github/scripts/check-weakening-cases.sh [ケース ID]
# 一時リポジトリの履歴を比較し、投稿先と本文は gh の境界で観測する。
set -euo pipefail
scripts="$(cd "$(dirname "$0")" && pwd)"
source "$scripts/../../.claude/hooks/lib/cases-report.sh"
only="${1:-}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
cd "$work"
git init -q
git config user.name Test
git config user.email test@example.com

put_blob() {
  local oid
  oid="$(printf '%s\n' "$2" | git hash-object -w --stdin)"
  git update-index --add --cacheinfo "100644,$oid,$1"
}

branch_tip() {
  git commit-tree "$(git write-tree)" -p "$base" -m "$1"
}

workflow=.github/workflows/ci.yml
push=harness/githooks/pre-push
settings=.claude/settings.json
spec='src/__tests__/price list.test.ts'
unsafe=$'src/__tests__/odd\n## fake`.test.ts'
ox='{
  // severity
  "rules": {"curly":["error","all"],"prefer-const":"warn"}
}'
biome='{"linter":{"rules":{"style":{"useConst":{"level":"error"}}}}}'
ci="on:
  pull_request:
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - run: true
  publish:
    if: >-
      github.actor != 'bot'
    runs-on: ubuntu-latest
    steps:
      - run: true"
build='  build:
    runs-on: ubuntu-latest
    steps:
      - run: true'
hook='[{"matcher":"Edit","hooks":[{"type":"command","command":"bash guard.sh"}]}]'
lint='run_check "lint" pnpm run lint'
types='run_check "typecheck" pnpm run typecheck'
tax='test("tax", () => {});'
sale='it("sale", () => {});'
put_blob .oxlintrc.json "$ox"
put_blob biome.json "$biome"
put_blob "$workflow" "$ci
$build"
put_blob "$settings" "{\"hooks\":{\"PreToolUse\":$hook,\"PostToolUse\":$hook}}"
put_blob "$push" "$lint
$types"
put_blob "$spec" "$tax
$sale"
put_blob "$unsafe" 'test("oddName", () => {});'
base="$(git commit-tree "$(git write-tree)" -m base)"

put_blob .oxlintrc.json "${ox/error/warn}"
put_blob biome.json "${biome/error/off}"
narrow="$(sed -e '/^  pull_request:$/a\
    paths: [src/**]
' -e "/^  review:$/a\\
    if: github.base_ref == 'main'
" -e "/github.actor/s/$/ \\&\\& github.base_ref == 'main'/" <<<"$ci")"
put_blob "$workflow" "$narrow"
put_blob "$settings" "{\"hooks\":{\"PostToolUse\":$hook}}"
put_blob "$push" "$types"
put_blob "$spec" "${sale/it(/it.skip(}"
git update-index --force-remove -- "$unsafe"
changed="$(branch_tip changes)"
put_blob biome.json '{'
partial="$(branch_tip partial)"

git read-tree "$base"
put_blob "$push" "$lint
$types
run_check \"build\" pnpm run build"
upstream="$(branch_tip upstream)"
put_blob "$push" "$types
run_check \"new label\" pnpm run lint
run_check \"build\" pnpm run build"
put_blob .oxlintrc.json "${ox/warn/error}"
put_blob "$workflow" "name: CI
$ci
$build
  extras:
    runs-on: ubuntu-latest
    steps:
      - run: true"
put_blob "$spec" "$sale
$tax
test(\"new\", () => {});"
stronger="$(branch_tip controls)"
missing=0000000000000000000000000000000000000000

# 第 2 引数は同じ行に必要な根拠、第 3 引数は本文全体にあってはならない表現。
expect_report() {
  local verdict=fail
  if [ "$status" != 0 ]; then
    verdict=broken
  elif grep -Eq -- "$2" <<<"$body" && ! grep -Eq -- "${3:-a^}" <<<"$body"; then
    verdict=pass
  fi
  report pass "$verdict" "$1"
  if [ "$verdict" != pass ]; then
    printf '%s (exit %s)\n%s\n' "$1" "$status" "$body" >&2
  fi
}

compare() {
  status=0
  body="$(python3 "$scripts/check-weakening.py" "$1" "$2")" || status=$?
}

clean_report() {
  expect_report "$1" '該当なし' '未検査|事実.*(error|skip)|要確認.*(ci.yml|pre-push|test.ts)'
}

check_results() {
  case "$1" in
    unchanged) compare "$base" "$base"; clean_report "$1" ;;
    controls) compare "$base" "$stronger"; clean_report "$1" ;;
    merge-base) compare "$upstream" "$base"; clean_report "$1" ;;
    partial)
      compare "$base" "$partial"
      [[ "$body" == *curly* ]] || body=''
      expect_report "$1" '未検査.*biome.json' '該当なし|問題なし' ;;
    invalid-base)
      compare "$missing" "$changed"
      expect_report "$1" '未検査' '該当なし|問題なし' ;;
    *)
      compare "$base" "$changed"
      expect_report "$@" ;;
  esac
}

mkdir bin
cat >bin/gh <<'STUB'
#!/usr/bin/env bash
set -eu
case "$*" in
  *repos/owner/repo/pulls/7*) echo "$LIVE_HEAD" ;;
  *--paginate*)
    [[ "$*" == *'<!-- sticky-comment: check-weakening -->'* ]] || exit 1
    if [ "$EXISTING" = yes ]; then
      # 同じ目印を引用した人の投稿が先にある。
      [[ "$*" == *'github-actions[bot]'* ]] && echo 91 || echo 12
    fi ;;
  *)
    echo "$3 $4" >>writes
    for arg in "$@"; do
      case "$arg" in body=@*) cat "${arg#body=@}" >posted ;; esac
    done ;;
esac
STUB
chmod +x bin/gh
export PATH="$work/bin:$PATH" GITHUB_REPOSITORY=owner/repo PR_NUMBER=7 STICKY_COMMENT_RETRY_WAIT=0

observe_post() {
  local from="$base" to="$changed" expected='PATCH repos/owner/repo/issues/comments/91'
  export EXISTING=yes
  case "$1" in
    post) EXISTING=no; expected='POST repos/owner/repo/issues/7/comments' ;;
    update) to="$partial" ;;
    resolved) to="$stronger" ;;
    unchecked) from="$missing" ;;
    clean) EXISTING=no; to="$stronger"; expected='' ;;
    stale) expected='' ;;
  esac
  export LIVE_HEAD="$to"
  if [ "$1" = stale ]; then LIVE_HEAD="$stronger"; fi
  : >writes
  : >posted
  status=0
  bash "$scripts/post-check-weakening.sh" "$from" "$to" || status=$?
  body="$(cat posted)"
  if [ "$(cat writes)" != "$expected" ]; then
    body="unexpected writes: $(cat writes)"
  elif [ -n "$expected" ] && [ "$(head -1 posted)" != '<!-- sticky-comment: check-weakening -->' ]; then
    body="missing marker"
  fi
  case "$1" in
    post) [[ "$body" == *useConst* ]] || body=''; expect_report "$1" 'curly' ;;
    update) expect_report "$1" '未検査.*biome.json' 'useConst' ;;
    resolved) expect_report "$1" '該当なし' 'curly|useConst' ;;
    unchecked) expect_report "$1" '未検査' '該当なし|問題なし|curly' ;;
    clean|stale) expect_report "$1" '^$' ;;
  esac
}

run_case() {
  if [ -n "$only" ] && [ "$only" != "$1" ]; then return; fi
  case "$1" in
    post|update|resolved|unchecked|clean|stale) observe_post "$1" ;;
    *) check_results "$@" ;;
  esac
}

run_case unchanged
run_case lint-warn '事実.*\.oxlintrc.json.*curly.*error.*warn'
run_case lint-off '事実.*biome.json.*useConst.*error.*off'
run_case job-removed '要確認.*ci.yml.*build.*削除'
run_case job-if '要確認.*ci.yml.*review.*if.*base_ref'
run_case job-if-multiline '要確認.*ci.yml.*publish.*if.*base_ref'
run_case pr-filter '要確認.*ci.yml.*pull_request.*paths.*src'
run_case hook-removed '要確認.*settings.json.*PreToolUse.*Edit.*guard.sh'
run_case push-removed '要確認.*pre-push.*pnpm run lint'
run_case test-removed '要確認.*price list.test.ts.*tax.*削除'
run_case test-skip '事実.*price list.test.ts.*sale.*skip' '要確認.*sale'
run_case controls
run_case merge-base
run_case partial
run_case invalid-base
run_case escape '要確認.*odd.*fake.*oddName' '^## fake|fake`\.test'
run_case post
run_case update
run_case resolved
run_case unchecked
run_case clean
run_case stale
report_cases_ran check-weakening 0
exit "$cases_failed"

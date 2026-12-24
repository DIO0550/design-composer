#!/usr/bin/env bash
# 同じルール・条件・宣言が残っていても、適用範囲が変わる場合を比較する。
set -euo pipefail
scripts="$(cd "$(dirname "$0")" && pwd)"
source "$scripts/../../.claude/hooks/lib/cases-report.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
cd "$work"
git init -q
git config user.name Test
git config user.email test@example.com
mkdir -p .github/workflows src/__tests__
workflow=.github/workflows/build.yml
spec=src/__tests__/edge.test.ts

snapshot() {
  git update-index --add .oxlintrc.json "$workflow" "$spec"
  git commit-tree "$(git write-tree)" -m fixture "$@"
}

echo '{"rules":{"curly":"error","prefer-const":"warn"}}' >.oxlintrc.json
cat >"$workflow" <<'YAML'
on: pull_request
jobs:
  publish:
    if: github.actor != 'bot' &&
      github.event_name == 'pull_request'
    runs-on: ubuntu-latest
  review:
    runs-on: ubuntu-latest
YAML
cat >"$spec" <<'TS'
const pattern = "src/**/*";
test("active", () => {});
/*
test("example", () => {});
*/
test("literal /*", () => {});
TS
base="$(snapshot)"
cat >.oxlintrc.json <<'JSON'
{
  "rules":{"curly":"error","prefer-const":"warn"},
  "overrides":[{"files":["src/**/*.ts"],"rules":{"curly":"off","prefer-const":"error"}}]
}
JSON
sed -e "/github.event_name/s/$/ \&\& github.base_ref == 'main'/" -e '/^  review:$/a\
    if:\
      github.event.pull_request.draft == false
' "$workflow" >narrow
mv narrow "$workflow"
cat >"$spec" <<'TS'
const pattern = "src/**/*";
/*
test("active", () => {});
*/
test.skip("literal /*", () => {});
TS
head="$(snapshot -p "$base")"
body="$(python3 "$scripts/check-weakening.py" "$base" "$head")"

check_evidence() {
  local verdict=absent
  grep -Eq "$2" <<<"$body" && verdict=present
  report "${3:-present}" "$verdict" "$1"
}

check_evidence override '要確認.*curly.*error.*off.*src/'
check_evidence continued-if '要確認.*publish.*if.*base_ref'
check_evidence next-line-if '要確認.*review.*if.*draft'
check_evidence commented-test '要確認.*active.*削除'
check_evidence literal '事実.*literal /\*.*skip'
check_evidence stronger 'prefer-const' absent
check_evidence comment-only 'example' absent
check_evidence parsed '未検査' absent

scopes='{"files":["src/**/*.tsx"],"rules":{"max-lines":["error",{"max":600}]}},
  {"files":["src/features/**/*.tsx"],"rules":{"max-lines":"error"}}'
printf '{"overrides":[%s]}\n' "$scopes" >.oxlintrc.json
scoped="$(snapshot)"
cat >.oxlintrc.json <<JSON
{"overrides":[$scopes,
  {"files":["src/features/modal/**/*.tsx"],"rules":{"max-lines":"off"}},
  {"files":["src/features/menu/**/*.tsx"],"rules":{"max-lines":"warn"}}]}
JSON
body="$(python3 "$scripts/check-weakening.py" "$scoped" "$(snapshot -p "$scoped")")"
check_evidence scoped-override '要確認.*max-lines.*error.*src/\*\*/\*.tsx.*off.*src/features/modal/'
check_evidence scoped-warning '要確認.*max-lines.*warn.*src/features/menu/'
report 1 "$(grep -c '要確認.*max-lines' <<<"$body" || true)" scoped-once
exit "$cases_failed"

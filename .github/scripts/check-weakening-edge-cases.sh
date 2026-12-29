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

cat >"$spec" <<'TS'
const quote = /"/;
test("afterRegex", () => {});
const path = /[/'"]/g;
it('afterClass', () => {});
const ratio = a / b; /* " */
test("afterDivision", () => {});
TS
regex="$(snapshot)"
sed -e '/afterRegex/d' -e 's/^it(/it.skip(/' -e '/afterDivision/d' "$spec" >remaining
mv remaining "$spec"
body="$(python3 "$scripts/check-weakening.py" "$regex" "$(snapshot -p "$regex")")"
check_evidence regex-delete '要確認.*afterRegex.*削除'
check_evidence regex-skip '事実.*afterClass.*skip'
check_evidence division '要確認.*afterDivision.*削除'
check_evidence regex-parsed '未検査' absent

cat >.oxlintrc.json <<'JSON'
{"rules":{"max-depth":["error",{"max":3}],"max-lines":["error",{"max":600,"skipComments":true}],
 "no-restricted-imports":["error",{"paths":["old","keep"]}],"curly":["warn","all"]}}
JSON
echo '{"linter":{"rules":{"style":{"noRestrictedImports":{"level":"error","options":{"paths":{"lib":"禁止"}}}}}}}' >biome.json
git update-index --add biome.json
options="$(snapshot)"
cat >.oxlintrc.json <<'JSON'
{"rules":{"max-depth":["error",{"max":99}],"max-lines":["error",{"skipComments":true,"max":500}],
 "no-restricted-imports":["error",{"paths":["keep"]}],"curly":"warn"}}
JSON
echo '{"linter":{"rules":{"style":{"noRestrictedImports":{"level":"error","options":{"paths":{}}}}}}}' >biome.json
git update-index biome.json
body="$(python3 "$scripts/check-weakening.py" "$options" "$(snapshot -p "$options")")"
check_evidence relaxed-limit '要確認.*max-depth.*3.*99'
check_evidence restricted-import '要確認.*no-restricted-imports.*old'
check_evidence removed-option '要確認.*curly.*all'
check_evidence biome-options '要確認.*biome.json.*noRestrictedImports.*lib'
check_evidence tighter-limit 'max-lines' absent
echo '{"rules":{"max-lines":["error",{"max":500,"skipComments":true}]}}' >.oxlintrc.json
ordered="$(snapshot)"
echo '{"rules":{"max-lines":[2,{"skipComments":true,"max":500}]}}' >.oxlintrc.json
body="$(python3 "$scripts/check-weakening.py" "$ordered" "$(snapshot -p "$ordered")")"
check_evidence option-order '該当なし'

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

before="$(snapshot)"
sed 's/^on: pull_request$/on: push/' "$workflow" >push-only
mv push-only "$workflow"
echo 'test(name, () => {});' >>"$spec"
body="$(python3 "$scripts/check-weakening.py" "$before" "$(snapshot -p "$before")")"
check_evidence trigger-removed '要確認.*build.yml.*pull_request.*削除'
check_evidence dynamic-test '未検査.*edge.test.ts'

printf 'test("case%s", () => {});\n' {1..51} >"$spec"
many="$(snapshot)"
: >"$spec"
body="$(python3 "$scripts/check-weakening.py" "$many" "$(snapshot -p "$many")")"
report 50 "$(grep -c '要確認.*case' <<<"$body" || true)" limit
check_evidence omitted 'ほか 1 件を省略'

mkdir -p harness/githooks
push=harness/githooks/pre-push
cat >"$push" <<'SH'
# コメント末尾の \
run_check "preset" env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE \
  python3 -m unittest discover -s harness/evals -p test_presets.py
run_check "lint" pnpm run lint # \
run_check "types" pnpm run typecheck
SH
git update-index --add "$push"
continued="$(snapshot)"
cat >"$push" <<'SH'
run_check "preset" env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE python3 -m unittest discover -s harness/evals -p test_presets.py
run_check "lint" pnpm run lint
run_check "types" pnpm run typecheck
SH
git update-index "$push"
body="$(python3 "$scripts/check-weakening.py" "$continued" "$(snapshot -p "$continued")")"
check_evidence push-reflow '該当なし'
echo 'run_check "lint" pnpm run lint' >"$push"
git update-index "$push"
body="$(python3 "$scripts/check-weakening.py" "$continued" "$(snapshot -p "$continued")")"
check_evidence push-continued '要確認.*pre-push.*env -u GIT_DIR.*python3.*test_presets.py'
check_evidence push-after-comment '要確認.*pre-push.*pnpm run typecheck'

mkdir bin
cat >bin/gh <<'STUB'
#!/usr/bin/env bash
set -eu
case "$*" in
  *repos/owner/repo/pulls/7*) echo "$LIVE_HEAD" ;;
  *--paginate*) echo 91 ;;
  *'PATCH repos/owner/repo/issues/comments/91'*)
    if [ "$PATCH" = fail ]; then exit 1; fi
    for arg in "$@"; do
      case "$arg" in body=@*) cat "${arg#body=@}" >posted ;; esac
    done ;;
  *) exit 1 ;;
esac
STUB
printf '#!/usr/bin/env bash\nexit 1\n' >bin/python3
chmod +x bin/gh bin/python3
export PATH="$work/bin:$PATH" GITHUB_REPOSITORY=owner/repo PR_NUMBER=7 LIVE_HEAD="$head" STICKY_COMMENT_RETRY_WAIT=0
PATCH=ok bash "$scripts/post-check-weakening.sh" "$base" "$head"
body="$(cat posted)"
check_evidence generator-failure '未検査'
check_evidence false-clear '該当なし' absent
status=0
body="$(PATCH=fail bash "$scripts/post-check-weakening.sh" "$base" "$head" 2>&1)" || status=$?
report 0 "$status" post-failure
check_evidence post-warning '^::warning::'
exit "$cases_failed"

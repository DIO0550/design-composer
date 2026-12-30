#!/usr/bin/env bash
# 実行するスクリプトのコピーだけで、Release の代わりに手元の模擬 CLI を検証する。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../../.claude/hooks/lib/cases-report.sh"
fixture="$(mktemp -d)"
export fixture
trap 'rm -rf "$fixture"' EXIT

cat > "$fixture/curl" <<'CURL'
#!/usr/bin/env bash
set -eu
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o|--output) cp "$fixture/archive.tar.gz" "$2"; exit ;;
  esac
  shift
done
cat "$fixture/archive.tar.gz"
CURL
cat > "$fixture/dryguard" <<'CLI'
#!/usr/bin/env bash
echo "$*" > "$fixture/invoked"
if [[ "$1" == scan && -f "$fixture/probe.json" ]]; then
  cat "$fixture/probe.json"
  exit 0
fi
cat "$fixture/result.json"
exit "$(cat "$fixture/status")"
CLI
chmod +x "$fixture/curl" "$fixture/dryguard"
tar -czf "$fixture/archive.tar.gz" -C "$fixture" dryguard
digest="$(python3 -c 'import hashlib,sys;print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())' < "$fixture/archive.tar.gz")"
sed -E "s/[a-f0-9]{64}/$digest/g" "$here/run.sh" > "$fixture/run.sh"
cp "$here/report.py" "$fixture/"
mkdir "$fixture/bin"
mv "$fixture/curl" "$fixture/bin/"
echo 0 > "$fixture/status"

# 親の Git 作業ツリーに対して読み取りだけ行う。
head="$(git rev-parse HEAD)"
observe() {
  local output status=0 args
  rm -f "$fixture/invoked"
  output="$(PATH="$fixture/bin:$PATH" bash "$fixture/run.sh" "$@")" || status=$?
  if [ -z "$output" ] && [ "$status" = 0 ]; then echo empty; return; fi
  if [ "$status" != 0 ] && [[ "$output" == *未完了* && "$output" != *'0 組'* ]]; then
    if [ -f "$fixture/invoked" ]; then echo error; else echo rejected; fi
    return
  fi
  if [ "$status" != 0 ] || [ ! -f "$fixture/invoked" ]; then echo broken; return; fi
  args="$(cat "$fixture/invoked")"
  if [[ "$args" != *"--format json"* ]]; then echo wrong-format; return; fi
  if [[ "$args" == scan* && "$output" == *"全体"* && "$output" == *"0 組"* ]]; then
    echo scan
    return
  fi
  if [[ "$args" != *"check --diff $head"* ]]; then echo wrong-base; return; fi
  case "$output" in
    *'11 組'*)
      if [[ "$output" != *'@everyone'* && "$output" != *'<script>'* && "$output" != *'lowest.ts'* &&
            "$output" == *'top.ts'* && "$(grep -c 'right.ts:8' <<<"$output")" = 10 ]]; then echo bounded; return; fi ;;
    *'1 組'*)
      if [[ "$output" == *'left.ts:3'* && "$output" == *'right.ts:8'* &&
            "$output" == *'93%'* && "$output" != *'ignored.ts'* ]]; then echo candidate; return; fi ;;
    *未解析*)
      if [[ "$output" == *LSP* && "$output" == *未完了* ]]; then echo partial; return; fi ;;
    *'0 組'*) echo zero; return ;;
  esac
  echo mismatch
}

empty='{"schema_version":1,"candidate_pairs":[],"skipped_files":[],"unchunkable":[],"walked":{"files":3,"chunks":2,"changed_chunks":1}}'
pair='{"verdict":"EXTRACT-CANDIDATE","location_a":{"file":"./left.ts","line":3},"location_b":{"file":"./right.ts","line":8},"reasons":[{"signal":"structural-similarity","value":{"status":"measured","similarity":0.93}}]}'
result="$fixture/result.json"
echo "$empty" > "$result"
report zero "$(observe diff HEAD)" '差分に候補なし'
report zero "$(
  set -e
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY
  git init -q "$fixture/repo"
  cd "$fixture/repo"
  git config user.name dryguard
  git config user.email dryguard@example.invalid
  tree="$(git mktree </dev/null)"
  # observe が照合する SHA だけをこのサブシェルで共通祖先に切り替える。
  head="$(git commit-tree "$tree" -m common)"
  base="$(git commit-tree "$tree" -p "$head" -m base)"
  git update-ref HEAD "$(git commit-tree "$tree" -p "$head" -m topic)"
  observe diff "$base"
)" '両先端から分岐を遡った共通祖先を CLI に渡す'
jq --argjson p "$pair" '.candidate_pairs=[$p,($p|.verdict="REVIEW"|.location_a.file="ignored.ts"),($p|.verdict="DO-NOT-EXTRACT"|.location_a.file="ignored.ts")]' <<<"$empty" > "$result"
report candidate "$(observe diff HEAD)" '共通化候補だけ両位置と類似度を表示'
jq --argjson p "$pair" '.candidate_pairs=[range(11) as $i | $p |
  .location_a.file=(["lowest.ts","@everyone<script>.ts"][$i] // (if $i==10 then "top.ts" else "\($i).ts" end)) |
  .reasons[0].value.similarity=(0.8+$i/100)]' <<<"$empty" > "$result"
report bounded "$(observe diff HEAD)" '類似度上位10組と総数を安全に表示'
jq 'del(.walked.changed_chunks)' <<<"$empty" > "$result"
report scan "$(observe scan)" '全体走査は changed_chunks 不要'
jq --argjson p "$pair" '.skipped_files=["skip.ts"] | .candidate_pairs=[$p|.verdict="REVIEW"|
  .reasons+=[{"signal":"type-signature-match","value":{"status":"unmeasurable","reason":"lsp-unusable"}}]]' <<<"$empty" > "$result"
report partial "$(observe diff HEAD)" 'LSP 不在と未解析を明示'
report warned "$(
  set -e
  for reason in document-unopenable workspace-root-undecidable; do
    output="$(jq --argjson p "$pair" --arg reason "$reason" '
      .candidate_pairs=[$p|.verdict="REVIEW"|
        .reasons+=[{signal:"type-signature-match", value:{status:"unmeasurable", reason:$reason}}]]
      ' <<<"$empty" | python3 "$fixture/report.py" diff)"
    if [[ "$output" != *LSP*未完了* ]]; then echo "$reason"; exit; fi
  done
  echo warned
)" '未解析ファイルがなくても文書を開けない・ルートを特定できない場合は LSP 未完了を表示'
echo '{' > "$result"
report error "$(observe diff HEAD)" '不正な JSON'
jq '.schema_version=2' <<<"$empty" > "$result"
report error "$(observe diff HEAD)" '未知の schema'
echo "$empty" > "$result"
echo 2 > "$fixture/status"
report error "$(observe diff HEAD)" 'CLI の失敗は候補なしと区別'
echo 0 > "$fixture/status"
report rejected "$(observe diff refs/heads/nonexistent-dryguard-base)" '基点が無ければ実行しない'

measured="$(jq --argjson p "$pair" '
  .candidate_pairs=[
    ($p | .verdict="REVIEW" | .location_a.file="left.tsx"),
    ($p | .verdict="DO-NOT-EXTRACT" | .location_a.file="left.rs" | .location_b.file="right.rs")
  ] | .candidate_pairs[].reasons += [
    {signal:"type-signature-match",value:{status:"measured",unifiable:false}},
    {signal:"caller-domain-overlap",value:{status:"measured",overlap:0}},
    {signal:"callee-domain-overlap",value:{status:"measured",overlap:1}}
  ]' <<<"$empty")"

observe_lsp() {
  local output
  output="$(python3 "$fixture/report.py" diff < "$result")" || { echo broken; return; }
  if ! grep -Fxq "LSP TypeScript $2" <<<"$output" || ! grep -Fxq "LSP Rust $3" <<<"$output"; then
    echo missing
    return
  fi
  if [[ "$1" != unavailable && "$output" == *利用不能* ]]; then echo mismatch; return; fi
  echo "$1"
}
complete='型 1/1、呼び出し元 1/1、呼び出し先 1/1'
echo "$empty" > "$result"
report none "$(observe_lsp none 対象なし 対象なし)" '測定対象なし'
echo "$measured" > "$result"
report measured "$(observe_lsp measured "$complete" "$complete")" '言語別の実測'
report partial "$(
  result="$fixture/mts.json"
  jq '.candidate_pairs[0].location_a.file="left.mts" |
      .candidate_pairs[0].reasons[2].value={status:"unmeasurable",reason:"no-references"}' <<<"$measured" > "$result"
  observe_lsp partial '型 1/1、呼び出し元 0/1、呼び出し先 1/1' "$complete"
)" '.mts と .ts の組で呼び出し元のみ未測定'
report partial "$(
  result="$fixture/cts.json"
  jq '.candidate_pairs[0].location_a.file="left.cts" |
      .candidate_pairs[0].reasons[3].value={status:"unmeasurable",reason:"no-callees"}' <<<"$measured" > "$result"
  observe_lsp partial '型 1/1、呼び出し元 1/1、呼び出し先 0/1' "$complete"
)" '.cts と .ts の組で呼び出し先のみ未測定'
jq '.candidate_pairs[0].reasons[2].value={status:"unmeasurable",reason:"no-references"} |
    .candidate_pairs[0].reasons[3].value={status:"unmeasurable",reason:"no-callees"}' <<<"$measured" > "$result"
report partial "$(observe_lsp partial '型 1/1、呼び出し元 0/1、呼び出し先 0/1' "$complete")" '型と参照の部分欠落'
jq '.candidate_pairs[0].reasons[1:]=[.candidate_pairs[0].reasons[1:][] |
    .value={status:"unmeasurable",reason:"lsp-unusable"}]' <<<"$measured" > "$result"
report unavailable "$(observe_lsp unavailable '型 0/1、呼び出し元 0/1、呼び出し先 0/1（利用不能）' "$complete")" '一方のサーバーが利用不能'

observe_probe() {
  local output
  rm -f "$fixture/saved.json"
  output="$(PATH="$fixture/bin:$PATH" DRYGUARD_LSP_SMOKE=1 DRYGUARD_JSON="$fixture/saved.json" \
    bash "$fixture/run.sh" diff HEAD)" || { echo broken; return; }
  if ! grep -Fxq "LSP 疎通確認 TypeScript 成功、Rust $2" <<<"$output"; then echo missing; return; fi
  if [[ "$output" == *'共通化候補 0 組'* && "$output" == *'LSP TypeScript 対象なし'* &&
        "$output" == *'LSP Rust 対象なし'* ]] && cmp -s "$result" "$fixture/saved.json"; then
    echo "$1"
    return
  fi
  echo mismatch
}
echo "$empty" > "$result"
jq '.candidate_pairs[].verdict="EXTRACT-CANDIDATE"' <<<"$measured" > "$fixture/probe.json"
report smoke "$(observe_probe smoke 成功)" '起動確認と本走査を区別'
jq '.candidate_pairs[1].reasons[1].value={status:"unmeasurable",reason:"lsp-unusable"}' <<<"$measured" > "$fixture/probe.json"
report smoke-partial "$(observe_probe smoke-partial 未完了)" '疎通の片方が未完了でも本走査を維持'
cp "$here/run.sh" "$fixture/run.sh"
report rejected "$(observe diff HEAD)" '不正な SHA-256 では起動しない'
exit "$cases_failed"

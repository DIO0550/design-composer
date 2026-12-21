#!/usr/bin/env bash
#
# push 前の Gherkin の言語指定の検査: git push の実行前に `e2e/features` の `.feature` を走査し、
# 英語以外の `# language:`（種別は lib/gherkin-language-violations.py の docstring）があれば
# push をブロックする PreToolUse フック。
#
# 対応する規範は README.md「シナリオとステップ定義の規約」。機械で判定できるのでフックが持つ
#   （AGENTS.md「規約の更新」）。言語指定を足したシナリオは Cucumber が通すので、E2E の実行では落ちない。
#
# 判定は lib/gherkin-language-violations.py。deny の組み立ては lib/pre-push-detector.sh。
set -euo pipefail

hook_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$hook_dir/lib/pre-push-detector.sh"

deny_on_violations \
  "$hook_dir/lib/gherkin-language-violations.py" \
  "Gherkin の言語指定" \
  "シナリオの Gherkin のキーワード（Feature / Scenario / Given / When / Then など）は英語で書き、\`# language:\` の行を消してください（名前とステップの文は日本語のまま）。"

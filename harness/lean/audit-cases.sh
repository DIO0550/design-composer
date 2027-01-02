#!/usr/bin/env bash
# Lean を導入していない環境でも、公理の報告を監査する判定を確かめる。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../../.claude/hooks/lib/cases-report.sh"

verdict() {
  local output status=0
  output="$(bash "$here/audit.sh" <<<"$1" 2>&1)" || status=$?
  decide "$output" "$status" '^Lean audit:'
}

format="'%s' depends on axioms: [propext, Classical.choice, Quot.sound]\n"
fit="$(printf "$format" CanvasFit.{no_area,scale_bounds,normalize,independent,center,containment,maximal})"
bounds="$(printf "$format" CanvasBounds.{spanning_contains,overlaps_iff})"
valid="$fit"$'\n'"$bounds"

report pass "$(verdict "$valid")" valid
report deny "$(verdict "$fit")" old-only
report deny "$(verdict "${valid%$'\n'*}")" missing
report deny "$(verdict "${valid/propext/propext, sorryAx}")" sorry
report deny "$(verdict "${valid/propext/propext, CanvasFit.assumption}")" custom
report deny "$(verdict "$valid"$'\n'"${valid##*$'\n'}")" duplicate
report deny "$(verdict "${valid/maximal/center}")" replaced
report deny "$(verdict "${valid}extra")" trailing
exit "$cases_failed"

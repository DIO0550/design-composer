#!/usr/bin/env bash
# 固定した Lean の #print axioms 出力と突き合わせ、定理の欠落や公理の追加で止める。
set -euo pipefail
proofs="$(cat)"
expected="[propext, Classical.choice, Quot.sound]"
names=(
  CanvasFit.{no_area,scale_bounds,normalize,independent,center,containment,maximal}
  CanvasBounds.{spanning_contains,overlaps_iff}
)
for name in "${names[@]}"; do
  if ! grep -Fxq "'$name' depends on axioms: $expected" <<<"$proofs"; then
    echo "Lean audit: $name の報告がないか、公理が変わりました" >&2
    exit 1
  fi
done
if [[ $(wc -l <<<"$proofs") -ne ${#names[@]} ]]; then
  echo "Lean audit: 想定外の出力があります" >&2
  exit 1
fi

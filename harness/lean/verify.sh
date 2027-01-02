#!/usr/bin/env bash
# 証明の公理を監査し、その証明に使ったモデルで実装照合用の期待値を作る。
set -euo pipefail
cd "$(dirname "$0")"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export LEAN_PATH="$scratch"

version="$(cat lean-toolchain)"
lean --version | grep -F "version ${version##*:v},"
for model in CanvasFit CanvasBounds; do
  lean -DwarningAsError=true -o "$scratch/$model.olean" "$model.lean" | tee -a "$scratch/audit"
done
bash audit.sh < "$scratch/audit"
echo "PASS $(wc -l < "$scratch/audit" | tr -d ' ') proofs"
lean -DwarningAsError=true --run Cases.lean > "$scratch/cases"
node Compare.ts < "$scratch/cases"

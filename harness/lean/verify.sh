#!/usr/bin/env bash
# 証明の公理を監査し、その証明に使ったモデルで実装照合用の期待値を作る。
set -euo pipefail
cd "$(dirname "$0")"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export LEAN_PATH="$scratch"

version="$(cat lean-toolchain)"
lean --version | grep -F "version ${version##*:v},"
lean -DwarningAsError=true -o "$scratch/CanvasFit.olean" CanvasFit.lean | tee "$scratch/audit"
bash audit.sh < "$scratch/audit"
echo 'PASS 7 proofs'
lean -DwarningAsError=true --run Cases.lean > "$scratch/cases"
node Compare.ts < "$scratch/cases"

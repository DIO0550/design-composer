#!/usr/bin/env bash
# Dev Container と CI で、指定した空の ELAN_HOME に同じ Lean を導入する。
set -euo pipefail

: "${ELAN_HOME:?ELAN_HOME にインストール先を指定してください}"
toolchain=$(cat "$(dirname "$0")/lean-toolchain")
version=${toolchain#leanprover/lean4:v}
arch=$(uname -m)
case "$arch" in
  x86_64)
    platform=linux
    elan_sha=797beeb1244d07a6887942f85b32b5c03339c5a69adbb24ffa6ca747eb6bd5e4
    lean_sha=47bf4bbd78f70c2e9670598ab7124d92b6efb7330ff33e5fbb4030f6fd72e4e4
    ;;
  aarch64)
    platform=linux_aarch64
    elan_sha=bcbd317af7c5b6a14c55cbaa601045f4bd2513ec36ae38cc0764bd894e270695
    lean_sha=fdb974c2cdb4627e090d5d4007b913e09d13c4868720fb5594e22808b3de9e37
    ;;
  *)
    echo "Lean の未対応アーキテクチャ: $arch" >&2
    exit 1
    ;;
esac

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

fetch_release() {
  local asset=$1 file=$2 sha=$3
  curl -fsSL --retry 3 -o "$scratch/$file" "https://github.com/leanprover/$asset"
  echo "$sha  $scratch/$file" | sha256sum -c -
}

fetch_release "elan/releases/download/v4.5.0/elan-$arch-unknown-linux-gnu.tar.gz" elan.tar.gz "$elan_sha"
tar -xzf "$scratch/elan.tar.gz" -C "$scratch"
"$scratch/elan-init" -y --no-modify-path --default-toolchain none

fetch_release "lean4/releases/download/v$version/lean-$version-$platform.tar.zst" lean.tar.zst "$lean_sha"
dest="$ELAN_HOME/lean-$version"
mkdir "$dest"
tar --zstd -xf "$scratch/lean.tar.zst" -C "$dest" --strip-components=1
"$ELAN_HOME/bin/elan" toolchain link "$toolchain" "$dest"
"$ELAN_HOME/bin/elan" default "$toolchain"

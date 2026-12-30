#!/usr/bin/env bash
# リポジトリのルートで diff [基点] または scan を実行する。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
finish() {
  local status=$?
  rm -rf "$tmp"
  if [ "$status" -ne 0 ]; then
    echo 'dryguard の検査は未完了です。取得・検証・走査のログを確認してください。'
  fi
  exit "$status"
}
trap finish EXIT

case "${1:-}" in
  diff)
    [ "$#" -le 2 ] || exit 2
    base="$(git rev-parse --verify --end-of-options "${2-origin/main}^{commit}")"
    args=(check --diff "$(git merge-base HEAD "$base")")
    ;;
  scan)
    [ "$#" -eq 1 ] || exit 2
    args=(scan)
    ;;
  *) echo "使い方: $0 diff [基点] | scan" >&2; exit 2 ;;
esac

version=v0.1.1
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    target=x86_64-unknown-linux-gnu
    digest=e67c045a991aa649a256775297fdbd4998fbd91cb6bf2f2b4cf171365415e2ea ;;
  Linux-aarch64|Linux-arm64)
    target=aarch64-unknown-linux-gnu
    digest=c2ac75e34e433200a919d185f6da6e828caf6ad1fb659fbeb7d03e9be119be46 ;;
  Darwin-x86_64)
    target=x86_64-apple-darwin
    digest=fb0fc6f8fb2a9fc292b56cb697a7ebbe9ed2f49f928e8d48f0e657ca425244f4 ;;
  Darwin-arm64)
    target=aarch64-apple-darwin
    digest=75c908c0517299f3508282991f03d66b24be793a538c0d547ea571fca7ee57bb ;;
  *) echo 'dryguard の未対応環境です' >&2; exit 2 ;;
esac

archive="$tmp/dryguard.tar.gz"
curl -q -fsSL --proto '=https' --retry 2 --max-time 60 -o "$archive" \
  "https://github.com/DIO0550/dryguard/releases/download/$version/dryguard-$target.tar.gz"
actual="$(python3 -c 'import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())' < "$archive")"
if [ "$actual" != "$digest" ]; then
  echo 'dryguard の SHA-256 が一致しません' >&2
  exit 2
fi
tar -xzf "$archive" -C "$tmp" dryguard
"$tmp/dryguard" "${args[@]}" --format json > "$tmp/result.json"
python3 "$here/report.py" "$1" < "$tmp/result.json"
if [ -n "${DRYGUARD_JSON:-}" ]; then
  cp "$tmp/result.json" "$DRYGUARD_JSON"
fi

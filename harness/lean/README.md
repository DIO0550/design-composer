# Lean による検証

Lean で、前提を満たすすべての入力についてモデルが仕様を満たすことを証明する。モデルと製品コードのずれを検出するため、境界値を含む有限個の入力で、同じモデルの計算結果と TypeScript の実行結果を照合する。全入力での浮動小数点誤差やブラウザの描画は保証しない。

## 実行

[Dev Container](../../.devcontainer/node/Dockerfile) はビルド時に Node.js 24、elan、[lean-toolchain](lean-toolchain) が指定する Lean を導入する。既存のコンテナは **Dev Containers: Rebuild Container** で作り直す。コンテナ外では同じバージョンの Node.js と Lean を用意する。

リポジトリのルートで実行する。

```bash
bash harness/lean/verify.sh
```

[frontend CI](../../.github/workflows/frontend.yml) も同じコマンドを実行する。pre-push では Lean を起動せず、[判定表](audit-cases.sh) で公理監査の判定を確かめる。

Lean を更新するときは `lean-toolchain` と [導入スクリプト](install-linux.sh) の x86_64・ARM64 用の SHA256 を更新し、コンテナを作り直す。

## 失敗したとき

- 証明に失敗したら、定理の前提とモデルの計算式を仕様と照らし合わせる。
- `Lean audit` で止まったら、定理の欠落や依存する公理の変化を確認する。未証明の箇所や独自の公理を許容しない。
- 照合に失敗したら、報告された入力で期待値と実測値を比較し、モデルと製品コードのどちらが仕様から外れたか調べる。

## 検証対象を追加する

1. Lean でモデルと定理を定義し、前提を定理のそばに書く。`#print axioms` で依存する公理を確認し、[公理監査](audit.sh) の対象と判定表を更新する。
2. モデルから入力と期待値の組を生成し、製品コードを直接呼んで照合する。境界値の選び方や許容誤差の根拠は検証コードに残す。
3. [verify.sh](verify.sh) に証明・監査・照合の呼び出しを追加し、上のコマンドで確認する。[機能別の手順](../../.claude/skills/verify-design-composer/references/features.md) に PR 前に検証する変更範囲を記す。

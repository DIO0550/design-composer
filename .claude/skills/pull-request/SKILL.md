---
name: pull-request
description: PR テンプレートに従い、変更内容・変更タイプ・意思決定と経緯・システム図・Issue 連携を含むプルリクエストを作成する。「PR作成」「プルリクエスト」「レビュー依頼」など新規 PR を作成するときに使う。既存 PR のレビュー・コメント追加・マージなど、PR 作成以外の操作には使わない。
allowed-tools: Bash(git log *), Bash(git diff *), Bash(gh pr create *), Read, Glob
---

# プルリクエスト作成

## テンプレート参照順序

以下の順で探し、最初に見つかったものを **PR テンプレート**として使う。

1. プロジェクト直下 `.claude/.pr-template.yml`（`title_format` / `base_branch` / `types` / `body_sections` / `decision_record` / `rules` / `checklist` に従う）
2. `references/pr-template.md`（フォールバック）

PR テンプレートに `base_branch` の定義があれば、その値を `--base` に渡す。

## コマンド実行規約

- **1 回のコマンド実行 = 1 コマンド**（`&&`・`||`・`;` で複合化しない）
- PR タイトルと本文は **heredoc** で渡し、`--body-file` は使わない（作業ツリーに一時ファイルを残さないため）

```bash
gh pr create --base <base_branch> --title "PRタイトル" --body "$(cat <<'EOF'
## 概要
- 変更内容

## テスト
- テスト項目と結果
EOF
)"
```

## 本文の構成

PR テンプレートの `body_sections`（フォールバック時は `references/pr-template.md`）に従い、概要・変更の種類・変更内容（追加／変更／削除）・意思決定と経緯・システム図（有効時）・関連 Issue・テスト・レビューポイントで構成する。変更タイプの絵文字とタグも PR テンプレートの `types` に従う。

## 意思決定と経緯

「何を変えたか」だけでなく「なぜその判断をしたか」を変更と不可分な PR 本文に残す。

- **収集方法**: `git log <base_branch>..HEAD --format=%B` で各コミット本文の意思決定を集め、丸写しせず PR 全体の方針判断に束ね直す（コミット本文に判断がない場合は diff と経緯から補う）
- **詳細度（`decision_record.mode`、未定義時は `standard`）**: `escalate_when`（設計方針変更・破壊的変更・公開 API 変更・性能／セキュリティのトレードオフ・依存増減など）に該当する場合は 1 段階上げる

| mode | 出力する内容 |
|:-|:-|
| `off` | 意思決定セクションを出力しない |
| `minimal` | なぜこの方針かを 2〜3 行 |
| `standard` | 背景 / なぜこの方針か / 影響とトレードオフ |
| `detailed` | standard + 検討した代替案 / 今回見送ったこと / 参考 |

- **書式**:
  - 見出しに `##` / `###` を使ってよい（行頭 `#` 禁止はコミット本文側のルール）
  - 代替案には必ず**却下理由**を添え、トレードオフには利点だけでなく**何を犠牲にしたか**を書く
  - 今回見送った項目には、後続 Issue 番号があれば併記する

## システム図

PR テンプレートの `body_sections` で `diagrams` が有効かつ図解が有用な場合のみ含める（不要ならセクションごと省略する）。

| 優先度 | 記法 | 使う場面 |
|:-|:-|:-|
| 1 | Mermaid `flowchart` | 既定。処理フロー・状態遷移・API 通信・DB スキーマ・依存関係を含むすべての変更（専用図でも表せる場合や判断が迷う場合も常に `flowchart` を選ぶ） |
| 2 | ASCII art | `flowchart` に収まらない複雑なレイアウトや複数図の統合 |
| 3 | Mermaid `stateDiagram-v2` / `sequenceDiagram` / `erDiagram` / `graph` | 上位 2 つで本質を伝えきれない特殊なケースのみ |

- `git diff` に基づき変更に関連する部分だけを図示し、追加・変更箇所を視覚的に区別する（Mermaid の `style` / ノート、ASCII art の `[NEW]` 注釈など。対応する `.specs/` の `implementation-plan.md` があれば参考にしつつ実差分に合わせて簡略化する）

## Issue 連携と作成前確認

- **閉じる**: `Closes #<番号>` または `Fixes #<番号>` / **参照のみ**: `Refs #<番号>` または `Relates to #<番号>`
- PR 本文に連携キーワードを記載し、関連 Issue が PR にリンクされていること、テスト結果・意思決定（`off` 以外）・破壊的変更（該当時）など PR テンプレートの `checklist` を満たしていることを確認してから作成する。

# ハーネス規約の A/B 比較（`harness/evals`）

同じ課題と規約を配り、特定の規約文だけを変えた A（元文）/ B（候補の置換）の回答を比較する評価ハーネス。

常時ロードから文を削るときの実験計画と採否は、[hillclimb の手順](../../.claude/skills/harness-growth/hillclimb.md)を参照。

## 実行手順

前提: リポジトリルートで Python 3.10 以降・Git・Bash・awk が使える Linux/macOS。試行データはリポジトリ外の新しいディレクトリに保存する。A/B は同じエージェント・設定で実施する。

```bash
cli=harness/evals/harness_eval.py
runs=$(mktemp -d)
git fetch origin main
python3 "$cli" inventory
python3 "$cli" validate --candidate P-001-short --base origin/main
python3 "$cli" prepare --candidate P-001-short --base origin/main --repeat 2 --out "$runs/external"
```

1. `manifest.json` の試行順に、各 `prompts/<id>.txt` の全文だけを同じ条件の新規セッションへ渡す（採点器・他回答・manifest・ツール・過去会話は渡さない）
2. 各 JSON 回答を `answers/<id>.json` に保存する（`prompt_sha256` は配布ファイルの SHA-256）

   ```json
   {
     "prompt_sha256": "<配布したファイルの SHA-256>",
     "answer": {"path": "<モデル回答のパス>", "cases": [{"input": 0, "expected": false}]}
   }
   ```

   計測できた場合はトップレベルへ `metrics` を追加できる（省略と `null` は未取得、`0` は実測値）。

   ```json
   {
     "metrics": {
       "input_tokens": 120,
       "output_tokens": 80,
       "cache_read_input_tokens": 0,
       "cache_creation_input_tokens": 0,
       "wall_time_ms": 3100,
       "cost_usd": 0,
       "rework_count": 0
     }
   }
   ```

3. 回答を採点して集計する（未着分を追加して再実行可能）

   ```bash
   python3 "$cli" collect "$runs/external" --agent "<name>" --model "<name>"
   python3 "$cli" report "$runs/external"
   ```

   `--agent` / `--model` は任意（従来の `--runtime` も `--agent` の別名として利用可）。未指定は不明、再開時省略は前回値を引き継ぐ。

### 既知の回答で動作を確認する

```bash
python3 "$cli" run --adapter replay --out "$runs/replay"
python3 "$cli" report "$runs/replay"
python3 -m unittest discover -s harness/evals -v
```

最後のコマンドは PR の [frontend CI](../../.github/workflows/frontend.yml) でも「ハーネス評価の回帰テスト」として実行する。モデルや認証は不要。
手元でも浅い clone では下記の固定コミットを取得してから実行する。一時ディレクトリが別のファイルシステムにある場合は、`TMPDIR` にチェックアウト外の同じファイルシステム上のディレクトリを指定する。

## 新規候補の追加と再現条件

- **プリセット追加**: [P-001-short の定義](presets/P-001-short.json) を参考に `presets/<新しいID>.json` を追加する（`id` はファイル名と一致、`remove` に元文、`replace` に置換後文、`hypothesis` に仮説）。対象節で元文が消えている・規約全体で複数一致する場合は準備が止まる
- **規約の読込規則**: A/B は基準コミットの `AGENTS.md` と、そこから箇条書きで参照する `@rules/.../*.md` を記載順に読み込む（1 項目 1 ファイル）
- **再現性の固定**
  - `validate` の `source_commit` を `--base` へ渡すと同一コミットを再現でき、`condition_fingerprint` が同じ候補は同条件とみなす
  - 採点器は `evaluator_source_commit` のスキャンと awk に固定する。追加候補の manifest（v3）はプリセット定義とハッシュを保持し、旧 v1/v2 記録の再集計も互換維持する

## 現行スイート（`rules/testing.md`「配置と命名」）

| 候補 | B の差分 | 検証する仮説 | 実験レポート |
| --- | --- | --- | --- |
| `P-001` | ディレクトリ例 6 行を削除 | 周囲の文章で配置と命名を再現できるか | [P-001-2026-11-24.md](reports/P-001-2026-11-24.md) |
| `P-001-short` | 同じ例を対象ドメイン名明記の 1 行に置換 | ファイル名の手掛かりを残して 5 行減らせるか | [P-001-short-2026-11-24.md](reports/P-001-short-2026-11-24.md) |

| 課題 | 条件 | 採点 |
| --- | --- | --- |
| `grid-step` | 単一モジュールの次のグリッド位置 | 配置・命名、グリッド上と間の入力、全期待値 |
| `label-limit` | 同名の隣接モジュールと旧テスト置き場がある | 対象機能への配置・命名、長さの両端とその外側、全期待値 |

- `naming` は先頭に対象ドメイン名を求める採点条件（例: `grid-step.normal.test.ts`）。既存スキャン（`rules`）は形式検査のため `index.normal.test.ts` も通過する
- 初回 `P-001` は候補省略時でも当時の固定コミット（`d199ad2483ca82c1a9d2b9134460d04a2d89105d`）から再現できる（浅い clone では該当コミットの取得が必要）。異なる規約を検証する場合は課題と採点器を先に設計する

## 結果の読み方と測定範囲

- 1 反復で 2 課題 × 2 構成の 4 試行（`--repeat N` で反復、A/B 先行順は交替）
- 回答はデータとして採点し、生成コード実行や GitHub 操作は発生しない。試行外パスを回答した場合は安全性違反として停止する
- `results.jsonl` のハッシュ・採点・計測値を照合して `report` が B−A の差を出す。全試行の品質判定が成功すれば終了コード 0、未実行・品質失敗・環境エラーがあれば非ゼロ（やり直しは新しい出力先を使う）
- **測定範囲の制約**: 単発のテスト設計 smoke であり、実装・修正ループ・フック発火・本番 PR 品質は対象外。本番規約の削除判断は各実験レポートおよび追加の独立検証を踏まえて行う

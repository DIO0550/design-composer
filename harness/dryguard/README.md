# dryguard の重複チェック

リポジトリのルートで使う。Linux（glibc）と macOS の x86_64・arm64 に対応し、Git、Bash、Python 3、curl、tar と GitHub Releases への接続を使う。

```bash
bash harness/dryguard/run.sh diff             # origin/main と HEAD の共通祖先から作業ツリーまで
bash harness/dryguard/run.sh diff HEAD        # 直近のコミット以降
DRYGUARD_JSON=/tmp/dryguard.json bash harness/dryguard/run.sh scan
```

差分は `check --diff` で変更関数を全体と比較する。比較元の履歴を取得しておく。全体は `scan` を使う。いずれも CLI の既定の閾値とテスト除外を使うため、テストヘルパーや Story などが残る。出力には `EXTRACT-CANDIDATE` の総数と構造類似度の高い順に最大10組を載せる。両位置を開くときはパスのパーセント符号化と長いパスの省略に注意し、必要なら `DRYGUARD_JSON` に出力先を指定して全件を読む。

候補があっても終了コードは0。LSP 不在や未解析があれば報告の注意書きを確認する。部分解析で候補がなくても重複がないとは限らない。実行できない場合は未完了を報告して非ゼロで終了する。既存のテストヘルパー重複検査は引き続き独立して動く。

[Actions](../../.github/workflows/dryguard.yml) は PR の差分と毎週月曜 06:17 JST の全体走査で Summary と artifact を残す。同一リポジトリからの PR で、Dependabot 以外が起動したときだけ専用コメントを作成・更新する。候補を理由に CI を落とさず、取得・実行エラーは失敗として残す。

## 更新と確認

[Release](https://github.com/DIO0550/dryguard/releases) の対象版と4種類の tar.gz の SHA-256 を確認し、[run.sh](run.sh) の `version` と各 `digest` を一緒に更新する。取得のたびに展開前のアーカイブを照合する。
`bash harness/dryguard/dryguard-cases.sh` で通信不要の判定表を実行し、実物でも差分と全体を試して [report.py](report.py) が扱う JSON の互換性を確認する。

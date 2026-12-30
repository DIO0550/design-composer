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

## 型と参照の測定状況

Actions では差分・全体ともに、確認用の小さなプロジェクトで疎通を調べてから本走査を行う。手元で同じ確認をするには Node.js 24、pnpm 10.33.0 と rustup を用意し、次を実行する。

```bash
pnpm install --frozen-lockfile --ignore-scripts
rustup toolchain install 1.94.1 --profile minimal --component rust-src,rust-analyzer
PATH="$PWD/node_modules/.bin:$PATH" RUSTUP_TOOLCHAIN=1.94.1 DRYGUARD_LSP_SMOKE=1 \
  bash harness/dryguard/run.sh diff HEAD
```

- **疎通確認** は TypeScript と Rust でそれぞれ 2 関数の型を dryguard が比較できれば「成功」、測れなければ「未完了」。確認用の関数は本走査の候補数と保存する JSON に含めない。
- **本走査** は TypeScript（`.ts`・`.tsx`・`.mts`・`.cts`）と Rust（`.rs`）ごとに、全判定の組から型・呼び出し元・呼び出し先の各信号を集計する。分母はその信号が結果に含まれた件数、分子はそのうち測れた件数。型が異なる、または参照の重なりが 0 でも、値を得られれば測定済みに数える。
- 3 信号とも結果にない言語は「対象なし」。すべてが `lsp-unusable` なら「利用不能」。一部の問い合わせに失敗したり、文書やワークスペースを特定できなかったりした場合も注意を表示する。無名関数や呼び出し元のない関数では疎通に成功しても測れないことがある。

## 更新と確認

[Release](https://github.com/DIO0550/dryguard/releases) の対象版と4種類の tar.gz の SHA-256 を確認し、[run.sh](run.sh) の `version` と各 `digest` を一緒に更新する。取得のたびに展開前のアーカイブを照合する。
`bash harness/dryguard/dryguard-cases.sh` で通信不要の判定表を実行し、実物でも差分と全体を試して [report.py](report.py) が扱う JSON の互換性を確認する。

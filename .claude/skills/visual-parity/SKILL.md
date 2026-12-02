---
name: visual-parity
description: "Design Composer の UI 案と対応する Storybook の画面を同じビューポートで撮影し、3枚の PNG と差の画素数を残す。実装を UI 案に揃えるとき、差の場所を調べるときに使う。main を基準にした Storybook VRT の確認や、操作途中の見え方の検証（verify-storybook）には使わない。"
---

# UI 案と Storybook を比べる

[UI 表示確認規約](../../../rules/ui-verification.md)に従い、[UI 案](../../../docs/Design%20Composer.html)で画面と状態を確かめる。編集画面全体が表示され、同じ状態にできる story を選ぶ。操作後の状態なら、その操作を `play` で再現する story を選ぶ。操作途中の見え方を確かめるときは [verify-storybook](../verify-storybook/SKILL.md) を使う。

## 撮る

リポジトリのルートで実行する。Node 24 と `pnpm install --frozen-lockfile` で導入した依存関係、Chrome または Chromium が必要。PATH にない場合は `CHROME_BIN` に実行ファイルを指定する。Linux で再現するときは CI と同じ `fonts-noto-cjk` を入れ、再撮影も同じ OS、ブラウザ、フォント環境で行う。

```bash
node .github/scripts/visual-parity.mjs \
  --design Default \
  --story features-editor-openeddocumenteditor--default
```

- `--design` は UI 案にある `Default`、`Assets`、`Assets · Instance`、`Tokens`、`Error`、`Context menu` のいずれかを完全一致で指定する。空白を含む名前は引用符で囲む。
- 同じコミットの静的 Storybook がある場合は `--storybook-dir DIR` を付けて再利用できる。省略時は一時領域にビルドする。
- `--out NEW_DIR` を省くと成功時は一時領域に画像とレポートを残し、失敗時はその一時領域を削除する。指定する場合は親が存在し、出力先自体は存在しないパスを渡す。明示した出力先は途中で失敗しても撮影済みの画像を残し、既存の出力は上書きしない。
- UI 案は、ページの説明を除いて上帯を含むモック枠全体を原寸で切り出す。Storybook は同寸・DPR 1 で描画して撮る。どちらもフォントと描画を待つ。UI 案のファイルは書き換えない。

## 比べて直す

1. 標準出力の `reportPath` で `report.json` と同じ場所の `design.png`、`story.png`、`diff.png` を開く。`diff.png` は違う場所だけをピンクで強調する。一致時は強調箇所のない基準画像になる。`status: different` は比較の実行に成功し、差が見つかった状態であり、終了コードは 0。撮影不能や寸法不一致は非ゼロで止まる。
2. 差分と両方の元画像を突き合わせる。サンプルデータや状態が異なれば、まず比較の入力を揃える。フォント差が疑わしければ環境を合わせて撮り直す。差を隠すために閾値を変えたり、色や領域を無視したりしない。
3. 寄せるべき差は実装を直し、同じ画面・story・撮影条件で未使用の出力先に撮り直す。差が 0、または個別に承認を得た意図的な差だけになるまで繰り返す。
4. PR 本文に再現コマンド、元画像 2 枚と差分画像、差の画素数と確認結果を残す。UI 案と違う形を残す場合は実装前に承認を得て、**対象画面・差の内容・残す理由**を PR 本文と対応 Issue の両方に書く。差がある結果だけを根拠に承認済みとは扱わない。

これは UI 案との比較。main を基準にした Storybook の VRT は別に確認する。

比較 CLI 自体を変えたときは `node .github/scripts/visual-parity-cases.mjs` と `node --test .github/scripts/visual-parity-browser-cases.mjs` で判定表と実ブラウザの挙動を再確認する。

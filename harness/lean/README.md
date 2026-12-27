# CanvasView.fitTo の検証

[CanvasView.fitTo](../../src/features/editor/features/canvas/domains/canvas-view/index.ts) と、呼び出す [CanvasBounds](../../src/features/editor/features/canvas/domains/canvas-bounds/index.ts) の相対座標・面積判定、[NumberEx.clamp](../../src/utils/NumberEx.ts)、検証モデルを変更したら PR 前に実行する。初回の照合対象は `caf5a7dd7e2d43d6f6fc025b2f64732ae6ab91ca`。

## 実行

Node.js 24 と Lean 4.34.1 を用意する。elan で Lean を管理している場合は、このディレクトリの `lean-toolchain` が版を選ぶ。リポジトリのルートで次を実行する。

```bash
bash harness/lean/verify.sh
```

成功すると `PASS 7 proofs` と `PASS 6812 comparisons` が出る。CI の frontend の check でも同じコマンドを実行する。pre-push では Lean を必要としない公理監査の判定表を実行する。

## 何が分かるか

[CanvasFit.lean](CanvasFit.lean) は表示を倍率と縦横の移動量で表す。画面座標から表示領域の位置とパンを引き、旧倍率で割り戻して四辺にドキュメント座標で 24 px ずつ余白を足す。座標・倍率には有理数を使う。

| 定理 | 検証する性質 |
|---|---|
| no_area | 対象か表示領域の幅・高さのいずれかが 0 以下なら現在の表示を維持する |
| scale_bounds | 両矩形に面積があれば倍率は 0.1〜4 に収まる |
| normalize | 測定値から割り戻した後の配置は元のドキュメントから求めた配置に一致する |
| independent | 初期倍率とパンを変えても結果は同じ |
| center | 全体が収まらなくても対象の中心は画面中央に一致する |
| containment | 余白まで収まるのは、幅と高さそれぞれで「対象の長さ + 48 ≤ 表示領域の長さ × 10」が成り立つときに限る |
| maximal | 余白を含めて収まる 4 以下の任意の倍率は、選んだ倍率以下になる |

後半の5定理では元の倍率と両矩形の幅・高さが正で、測定値がモデルの座標変換 `draw` と一致すると仮定する。例えば画面幅 800 px なら、最小倍率 10% で余白まで収まる対象幅の上限は 7,952 px。

[Cases.lean](Cases.lean) で通常 6,804 件と面積なし 8 件の期待値を作り、[Compare.ts](Compare.ts) で現行の TypeScript を直接呼ぶ。倍率と各移動量の絶対差の許容値はこの入力集合に対して 1e-8。全入力での浮動小数点誤差、DOM の測定、描画は保証しない。画面に影響する変更では実操作も行う。

## 失敗したとき

- 証明が止まれば、対象の定理の前提・計算式と仕様を突き合わせる。`Lean audit` は定理の欠落か公理一覧の変化を示す。未証明や独自公理を許容して通さない。
- 実装照合で止まれば、表示された行の旧倍率・パン2値・対象矩形4値・表示領域4値・期待倍率と移動量2値を確認する。各矩形は左、上、幅、高さの順。モデルと実装のどちらが仕様から外れたかを調べる。
- 仕様を変えるときはモデル・定理・実装・境界入力を一緒に見直す。上記コマンドで再検証し、照合対象のコミットを更新する。Lean の更新時は CI の配布物の SHA256 と公理出力も確認する。

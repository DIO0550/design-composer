# 機能別の手順

リポジトリのルートから、変更が届く操作の節を使う。UI は [表示確認](../../../../rules/ui-verification.md) に従う。

## 編集画面で Text を追加・編集する、ノードをドラッグする

[verify-storybook の起動コマンド](../../verify-storybook/SKILL.md#一度で実行する) を実行する。CLI が指定した story の描画完了を待って [操作例](../../verify-storybook/examples/add-edit-drag.json) を実ブラウザで実行する。終了後は標準出力の `reportPath` からレポートを開き、対象の story と撮影結果を照合する。

- 「artboard 一覧」の home を選んで「Text を追加」を押す。ツリーに text が現れること、キャンバスの text をダブルクリックして文言を編集し Enter で確定すると「Storybook 検証」と出ることを `report.json` と画像で見る。
- home-badge をつかんで移動した途中は `drag-in-progress` の画像で見る。離した後の位置も条件なら、操作例を一時ファイルへコピーし、`pointer-up` の後にも `capture` を足して離した後の位置を確認する。

## レイヤー名の変更を取り消し、やり直す

[履歴の E2E](../../../../e2e/features/layers/history.feature) とは別に、[verify-storybook の手動手順](../../verify-storybook/SKILL.md#何を確かめたか残す) で `pnpm storybook` を起動し、`features-editor-openeddocumenteditor--absolute-node` を実ブラウザで開く。

1. home を選び、ツリーで home-badge をダブルクリックする。固有の名前を入力して Enter で確定する。
2. 編集欄を閉じた状態で取り消し（⌘ / Ctrl + Z）、やり直し（⌘ / Ctrl + Shift + Z）を行う。変更・取り消し・やり直しのたびにツリーを撮影し、新しい名前 → home-badge → 新しい名前の順に表示されるか確かめる。
3. 「開く」からの導線も条件なら、次節のデスクトップ環境で一時コピーを開いてから、そのファイルのレイヤー名で同じ操作を行う。

## 実ファイルに自動保存し、開き直す

[デスクトップ環境](../../../../TAURI_SETUP.md) で `pnpm tauri dev` を起動し、有効な .dcmp の一時コピーを「開く」から選ぶ。固有の文言に編集し、自動保存後にディスク上の該当値を読み、アプリを起動し直して同じコピーを開く。編集値・ファイルの値・再表示の文言を照合する。ブラウザ E2E や Storybook だけなら実ファイルへの保存は未確認とする。

## キャンバスを画面に収める

`CanvasView.fitTo`・その座標変換や倍率制限・検証モデルを変更するときは、PR 前に [Lean の検証手順](../../../../harness/lean/README.md) に従い `bash harness/lean/verify.sh` を実行する。`CanvasBounds.relativeTo`・`CanvasBounds.hasArea`・`NumberEx.clamp` の変更も対象に含める。

証明と実装照合の結果を分けて記録する。画面に影響する場合は、ズームとパンを変えてから同じ対象にもう一度合わせ、中央の位置と余白を実際の画面で確かめる。

## 範囲選択の矩形判定

`CanvasBounds.spanning`・`contains`・`overlaps`、判定に使う `side`、または検証モデルを変更するときは、PR 前に `bash harness/lean/verify.sh` で証明と製品照合を、`pnpm exec vitest run canvas-bounds.property` で生成入力を確認する。公開 API に上下左右から辺が接する矩形と、そこから 1/4 px 離した矩形を渡し、引数を入れ替えても接触だけが重なることを確かめる。

## UI を通らない処理・ハーネス

- データ変換は対象の公開 API に検証用の入力を渡し、返った値やエラーを確認する。
- フックは許可・拒否の入力を直接渡し、判定と終了コードを記録する。
- 手順書は変更前後で同じ依頼を実際に処理し、選んだ操作・出力・停止先の差を記録する。投稿などの外部操作は直前で止める。これで確認できるのは手順の動作であり、アプリの動作は別に確かめる。

## 未掲載の機能と手順の更新

仕様と現行の画面・story・テストで入口を探し、操作と観測点を実物で確かめる。機能の追加・変更で手順が不足したり古くなったりする場合、計画のファイル表にこの文書を含め、同じ PR で該当箇所を直す。実装中に判明した場合は計画外の変更として親に返す。

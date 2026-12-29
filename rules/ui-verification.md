# UI表示確認規約

実例（過去に読み違えた形）は [`harness/case-law/ui.md`](../harness/case-law/ui.md) を参照。

## UIの拠り所は `docs/Design Composer.html`

画面の見た目・構成は **`docs/Design Composer.html`（UI 案）に従う**（機能仕様は `docs/06-ui.md`）。

- **UI を実装・変更する前に必ずこのファイルを確認する。** JS で描画されるため実ブラウザまたは展開したマークアップを見る（スクリーンショットだけでは色・余白・文言の実測値が取れない）
- マークアップは `<script type="__bundler/template">` の JSON 文字列を次のように展開し、画面区切りコメントを目印に読む

```bash
python3 -c '
import json, re
raw = open("docs/Design Composer.html", encoding="utf-8").read()
body = re.search(r"<script type=\"__bundler/template\">(.*?)</script>", raw, re.S).group(1)
print(json.loads(body))
' > /tmp/ui-plan.html
```

- **語や色の出現数を数えるときは必ず大文字・小文字を無視する（`grep -i`）。** CSS の `text-transform:uppercase` により小文字で書かれている箇所がある
- **単一の画面・状態だけを見て断定せず、全画面・全状態で同じ要素の属性を比較する**
- プロトタイプにない操作を思いつきでボタンとして足さない。プロトタイプと違う形にする必要が出たら、実装前に理由を添えて確認する

## 表示確認

UI を実装・変更したら、**必ず実ブラウザで表示を確認**してから完了とする。

1. 直接開ける画面は開発サーバー（`pnpm dev` / ポート 14000）を Playwright 等で開き、スクリーンショットを取得する
   - **編集画面の確認は [verify-storybook](../.claude/skills/verify-storybook/SKILL.md) を使い、UI 案との見た目比較は [visual-parity](../.claude/skills/visual-parity/SKILL.md) を使う**（開く導線が Tauri に依存するため）
2. スクリーンショットを目視確認し（レイアウト崩れ・重なり・はみ出し・操作後の状態変化）、取得コマンドと確認結果を作業ログに残す

## Storybook の視覚差分（VRT）

PR の `Storybook Visual Regression` が赤になったときは、VRT レポートの差分画像を確認する。

- **意図した変更**: 人が最新の公開レポートを確認して PR に `visual-approved` ラベルを付ける（再承認が必要なら一度外し、最新の画像を確認して付け直す）
- **意図しない変更**: コードを直す（ラベルで通さない）

### 差分ではなく撮影で落ちることがある

ストーリーが撮影範囲に収まっていない場合も同チェックは赤くなり、`visual-approved` では通らない（対象ストーリーと直し方は失敗ログに従う）。高さを固定したコンテナでクリップすると以後この検査が効かなくなるため、中身が収まっているかは撮影画像を目視確認する。

## ルール

- コードとテスト通過だけで UI 実装の完了とみなさない
- 初期表示だけでなく主要なユーザー操作フローを通しで確認する
- **ドラッグ等の連続操作は操作途中も撮影し、操作対象が画面上に映っているか確認する**
- ビューポートはデスクトップ（1280x720 以上）を基準とする（目視の下限であり、CI の撮影範囲検査の代わりにはならない）

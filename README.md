# design-composer

ローカルで動く、宣言的データ駆動のデザインツール。**部品も画面も同じデータモデルで扱い、両方を主役にする。**

スキーマで縛った宣言的データ（JSON）から、実 HTML/CSS をそのまま組み立てる。デザインの成果物はベクター画像ではなく、レンダリングに必要な意味（トークン・部品定義・画面構造）をすべて含んだ 1 つの JSON ファイルになる。

## コンセプト

既存ツールとの違いは 2 つ。**ベクターで描き直さないので実コードと切れない**こと（Figma との違い）と、**パターンをドキュメントとして見せるのではなく、データから部品・画面を組み立てて編集できる**こと（pattern-lab 系との違い）。

source of truth は JSON で、その可読性は AI と Git diff のレビューのために設計する（人間はファイルを直接読まない想定）。→ [docs/00-overview.md](docs/00-overview.md)

## ドキュメント（`.dcmp`）

編集の実体はすべて「ドキュメント（JSON）への変更」で、GUI は AI や外部エディタと対等な「ファイルへの書き手」の 1 つに過ぎない。

- 拡張子 `.dcmp`、JSON（UTF-8）。**1 ドキュメント = 1 ファイル**で、外部ファイルへの依存を持たない
- 明示的な保存操作は無い。編集はデバウンス付きで即座にファイルへ**自動保存**される（書き込みは一時ファイル + rename でアトミックに行う）
- ファイルを watch し、**外部（AI・エディタ・git 操作）による変更を検知して再読み込み**する。不正な内容だった場合は最後に正常だった描画を保持してエラーを重ねて表示する

フォーマットの詳細は [docs/01-file-format.md](docs/01-file-format.md)、保存モデルと外部編集の扱いは [docs/05-architecture.md](docs/05-architecture.md) を参照。

## 入手

タグを push すると [`release-desktop`](.github/workflows/release-desktop.yml) が次の成果物をビルドし、[Releases](https://github.com/DIO0550/design-composer/releases) へ添付する。

| プラットフォーム | 成果物 |
| --- | --- |
| macOS（Apple Silicon） | `.app`（zip） / `.dmg` |
| Windows（x86_64） | `.exe`（zip。インストーラは作らない） |

いずれも**未署名ビルド**のため、初回起動時に OS の警告が出る。

## 技術スタック

| 項目 | 内容 |
| --- | --- |
| デスクトップ | Tauri v2 |
| フロントエンド | React 19 / Vite / TypeScript（strict） |
| スタイル | Tailwind CSS v4 |
| テスト | Vitest（happy-dom） / Cucumber.js + Playwright（Chromium） |
| UI カタログ | Storybook |
| Lint / Format | oxlint / Biome |
| パッケージマネージャ | pnpm |

**スキーマ定義・検証・HTML/CSS へのコンパイルは TypeScript 側に置き、Rust は JSON の読み書きと file watch（永続化 I/O）に絞る。**

## 開発

Dev Container に入った状態で、リポジトリのルートから実行する。

```bash
pnpm install
pnpm run tauri dev
```

`pnpm-workspace.yaml` の `allowBuilds` で `false` にしてある依存（`esbuild` など）について、`pnpm install` が `ERR_PNPM_IGNORED_BUILDS` で落ちるときは、`node_modules` を消して入れ直す（`rm -rf node_modules && pnpm install`）。pnpm 10 は前回の install で無視したインストールスクリプトの記録を `node_modules` の中に残し、`allowBuilds` に `false` と書く前の記録も失敗として数えるため。`allowBuilds` を足す前に入れた `node_modules` で起きる。

コマンドの一覧（開発サーバー・型チェック・テスト・Lint・Storybook）は [AGENTS.md](AGENTS.md) の「Common Commands」にある。依存インストールと Tauri 側の設定項目は [TAURI_SETUP.md](TAURI_SETUP.md) を参照。

### ブラウザ E2E

[`e2e/features/`](e2e/features/) の日本語シナリオを、Vite で起動したアプリに対して実行する。最初のシナリオは、開始画面の「開く」からレイヤー名の変更・取り消し・やり直しまでを確認する。Tauri の通信だけをテスト用に置き換えるため、OS のダイアログや Rust による実ファイルの読み書きは検証範囲に含まない。

Node.js 24 でステップ定義と起動処理の TypeScript を直接実行する。型検査は `pnpm typecheck` で行う。`pnpm install` の後、Chromium をダウンロードできる環境では次の手順で実行する。

```bash
pnpm exec playwright install --only-shell chromium  # 初回と Playwright 更新時
pnpm test:e2e
```

Dev Container などでダウンロードが制限される場合は、利用できる Chromium の実行ファイルを `CHROME_BIN` で指定する（例 `CHROME_BIN=/usr/bin/chromium pnpm test:e2e`）。

#### シナリオとステップ定義の規約

- シナリオは `e2e/features/<領域>/` に置き、Gherkin のキーワード（`Feature`・`Scenario`・`Given`・`When`・`Then` など）は英語、名前とステップの文は日本語で書く。
- ステップ定義は `e2e/steps/<領域>/` に置き、共有する前提は `*.given.ts`、個別のシナリオに必要な定義は `*.steps.ts` にまとめる。
- 同じステップを重複登録しない。登録ファイル同士を import せず、共有する前提はシナリオからその文で使う。
- 操作や検証が複雑になったときだけ、領域内の `actions/` や `assertions/` に処理を分ける。
- 起動・終了と外部境界の代替は `e2e/support/` に置く。ページや操作中の状態はシナリオごとに分離する。
- 表示の検証では、読み上げ名で対象を特定した上で、利用者の目に見える結果も確かめる。

## 開発環境（Dev Container）

必要なのは Docker と VS Code、[Dev Containers 拡張機能](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers)。VS Code でプロジェクトを開き、コマンドパレット（`F1`）→ **Dev Containers: Reopen in Container** を選ぶ。Ubuntu 24.04 ベースのコンテナに、Tauri のビルドに必要なシステムライブラリ・Node.js 24・Rust ツールチェーン・[検証用の Lean](harness/lean/README.md) を組み込んである（[`.devcontainer/`](.devcontainer/)）。

| ポート | 用途 |
| --- | --- |
| 14000 | Vite 開発サーバー |
| 14001 | Vite HMR |
| 6006 | Storybook |
| 16080 | デスクトップ表示（noVNC / ブラウザ） |
| 15901 | デスクトップ表示（VNC クライアント） |

5 つとも `devcontainer.json` の `forwardPorts` で転送する。14000 / 14001 / 6006 は `docker-compose.yml` の `ports` でも publish しているので、**変更するときは両方を揃える**。16080 / 15901 の実体は `devcontainer.json` の `features` → `desktop-lite` の `webPort` / `vncPort`。

- **Tauri ウィンドウの表示**: GUI アプリなのでコンテナ内に仮想デスクトップ（desktop-lite）を組み込んでいる。表示方法と WebView 向けの環境変数は [TAURI_SETUP.md](TAURI_SETUP.md) にある
- **ネットワークファイアウォール**: コンテナからの外向き通信を [`.devcontainer/init-firewall.sh`](.devcontainer/init-firewall.sh) で許可リスト方式に制限している。許可先の追加はこのファイルの `ALLOWED_DOMAINS` 配列で行う
- **sudo を使わない設計**: 開発セッションのユーザー（`vscode`）に sudo 権限を付与していない。特権が必要な初期化は、コンテナ起動時に root で動く [`.devcontainer/entrypoint.sh`](.devcontainer/entrypoint.sh) が行う

## リポジトリ構成

```
src/                # React フロントエンド
├── app/            # エントリ層
├── features/       # Feature 層
├── domains/        # ドメイン層
├── services/       # ドメインサービス層
├── components/     # 汎用UIコンポーネント
├── hooks/          # 汎用カスタムフック
├── libs/           # 外部世界との境界
├── utils/          # 汎用純粋関数
└── types/          # 純粋な型定義
src-tauri/          # Tauri（Rust 側）。JSON の読み書きと file watch
e2e/                # ブラウザ E2E のシナリオ・ステップ定義・起動準備
docs/               # 仕様書
rules/              # 実装規約（常時ロード）
harness/            # 判例・git hooks・振り返りの記録・評価
.claude/            # サブエージェント・フック・スキル
.storybook/         # Storybook 設定
.devcontainer/      # Dev Container 設定
.github/            # CI ワークフローとスクリプト・Issue テンプレート
```

各フォルダの責務と、層をまたぐ依存の許される向きは [rules/architecture.md](rules/architecture.md) が規定する。

## 仕様書

仕様の拠り所は [`docs/`](docs/) の `00-overview.md` 〜 `06-ui.md`（概要・ドキュメントフォーマット・データモデル・スキーマ・トークン・アーキテクチャ・UI）。各ファイルの内容と決定状況は [docs/00-overview.md](docs/00-overview.md) にまとまっている。

画面の見た目・構成の拠り所は [`docs/Design Composer.html`](docs/Design%20Composer.html)（UI 案のプロトタイプ）。この位置づけと、実装前に読むべき手順は [rules/ui-verification.md](rules/ui-verification.md) が規定する。

## 実装規約

このリポジトリの実装は [AGENTS.md](AGENTS.md) の規約に従う。

- [`rules/`](rules/) — アーキテクチャ・整合性・コーディング・命名・テスト・hooks・コンポーネント・UI 表示確認の**規範**
- [`harness/case-law/`](harness/case-law/) — 過去に指摘された NG / OK の**判例**（規範と分けて、常時ロードしない）
- [`harness/records/`](harness/records/) — マージのたびに残す 1 回分の振り返り。規約を見直すときの材料になる（人の指摘の横断調査は [`harness/owner-review-findings.md`](harness/owner-review-findings.md)）
- [`harness/evals/`](harness/evals/) — 常時ロード規約の短縮を検証する A/B 評価ハーネスと、実ランタイムでコミット依頼を採点する評価ケース
- [`harness/githooks/`](harness/githooks/) — push 前の検査（型チェック・oxlint・Biome・doc コメント・import 規約・テスト規約・判定表）
- [`.claude/skills/`](.claude/skills/) — 実装フロー・UI 検証・経緯調査・振り返りの記録・ハーネスの見直しの手順

## ライセンス

[MIT](LICENSE)

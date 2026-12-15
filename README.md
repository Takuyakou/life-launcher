<div align="center">

<img src="src-tauri/icons/128x128.png" width="72" height="72" alt="Life Launcher" />

# Life Launcher

**「何をしよう？」を「今これをやる」に変える、ローカル完結の Windows デスクトップアプリ。**

[![CI](https://github.com/Takuyakou/life-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/Takuyakou/life-launcher/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Takuyakou/life-launcher?style=flat-square)](https://github.com/Takuyakou/life-launcher/releases/latest)
![Windows 10/11 x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-2b2922?style=flat-square&logo=windows11&logoColor=f4f0e8)
![Local-First](https://img.shields.io/badge/Data-Local--First-27342b?style=flat-square&labelColor=211f1a)

**日本語** · [English](README.en.md)

**[Windows版をダウンロード](https://github.com/Takuyakou/life-launcher/releases/latest)** · **[Web Demo をブラウザで試す](https://life-launcher-web.takuyakou.workers.dev)** · [設計概要](docs/OVERVIEW.md)

<img src="docs/screenshots/demo-start.gif" alt="5分で始め、満了時に書いたメモを同じ一手で読み返す流れ" width="840" />

<sub>合成データで作った画面です。実際のアプリでは、設定したアプリ・ファイル・手順書も一緒に開きます。</sub>

</div>

---

## Life Launcher って何？

**画面の真ん中で「今やる一手」を見つけたら、まず 5 分。必要なアプリや資料も一緒に開きます。終えるときにひと言メモを残しておけば、次はそこから迷わず再開できます。**

| 迷わず始める | 環境ごと開く | 手元だけで完結 |
| --- | --- | --- |
| 進行中のプロジェクトから **今やる一手** を 1 つだけ提案。前回の「次はここから」メモもそのまま表示します。 | 開始ボタンを押すと、紐づけた **アプリ・ファイル・URL・手順書** をまとめて開いてタイマーを始めます。 | 設定・記録・ノートはすべて **手元の PC に保存**。アカウント不要・クラウド同期なし・テレメトリなし。 |

```mermaid
flowchart LR
  A["1. 今やる一手を見る<br/>前回の再開メモつき"] --> B["2. 5分で始める<br/>アプリ・手順書を一括起動"]
  B --> C["3. 記録して終える<br/>「次はここから」を残す"]
  C --> D["4. 週単位で整える<br/>事実をもとに重点を3件選ぶ"]
  D -.-> A
```

---

## 主な機能

### 1. 迷わず始める（メイン画面）

<img src="docs/screenshots/main-dashboard.png" alt="夕方の山を背景にした中央タイマー、右の今日の3件、下の次の一手8件のうち先頭6件" width="840" />

- **今やる一手とタイマー**: 中央のカードから「5分で始める」・通常タイマー・計測をすぐ開始できます（ミニ／拡大表示対応）。
- **今日の3件**: 今日やる項目を右側に最大 3 件並べ、タイマーの完了がそのまま反映されます。
- **次の一手・やりたいこと**: プロジェクトごとに色とアイコンで整理でき、AI で作った JSON の一括取り込みにも対応しています。

#### 今日やるものを選ぶ

<img src="docs/screenshots/today-picker.png" alt="左の候補から読書と運動を選び、右の今日の3件に1枠を残した画面" width="840" />

1 件だけでも始められます。左の候補から「＋ 今日へ」やドラッグで右の枠へ並べ、その場で新しい項目を追加することもできます。

### 2. 作業環境・手順書・クリップ集をすぐ開く

#### Quick Launcher / 辞書

<img src="docs/screenshots/dictionary.png" alt="検索可能な辞書。アプリ・フォルダ・ファイル・URL をタイルで並べて素早く起動できる画面" width="810" />

よく使うアプリ・フォルダ・ファイル・Web サイトを登録して、マウスの位置からすぐ呼び出せます。タイル／リスト表示の切り替え、ドラッグ＆ドロップ登録、タスクバーへの単独ピン留めに対応しています（ローカルパスと `http` / `https` に対応）。

#### 手順書ビューアー

<img src="docs/screenshots/instruction-viewer.png" alt="左のファイル一覧、読書ノートの本文、右のページ内目次" width="840" />

Markdown・テキスト・HTML・MHTML を別ウィンドウで閲覧でき、Markdown のライブプレビュー編集にも対応しています。ページ内目次や閲覧履歴の行き来に加え、画像入り ZIP は見開き・自動しおり付きの「本」として読めます。

#### クリップ集（`.clips`）

<img src="docs/screenshots/clips.png" alt="クリップ集: 保存した X のポストや記事をカードで並べた画面" width="840" />

X のポストや Web 記事を、手順書フォルダ内にローカル保存してカードで並べます。お気に入り・検索・Markdown コピーのほか、「AI に渡す形でコピー」で PDF にして AI チャットへそのまま貼り付けられます。

### 3. 記録を振り返り、週単位で整える

<img src="docs/screenshots/weekly-planning.png" alt="左で今週の重点を選び、右で先週の時間と完了項目を確認" width="840" />

- **ふりかえりと「今日やったこと」**: 記録画面の「ふりかえり」タブに当日の実行記録をまとめて表示します。
- **今週を決める**: 先週の合計時間・動いた日数・完了項目を見ながら、今週の重点プロジェクトを最大 3 件選びます。14 日以上動いていない項目には「小さくする」提案が出ます。

<sub>スクリーンショットはすべて合成データで作っています。実際のユーザーの設定・記録・パスは含まれていません。</sub>

### ショートカットキー

主な操作は `Ctrl+Alt+Space`（本体呼び出し）、`Ctrl+K`（辞書）、`Ctrl+Alt+T`（手順書）、`Ctrl+F`（検索）で行えます。グローバルショートカットは設定画面で自由に変更・解除できます。

<details>
<summary>よく使うショートカット一覧を開く</summary>

| キー | 動作 |
| --- | --- |
| `Ctrl+Alt+Space` | Life Launcher を呼び出す |
| `Ctrl+K` | 辞書を出す / 隠す |
| `Ctrl+クリック` / `Ctrl+Enter`（辞書） | 辞書を閉じずに項目を開く |
| `Ctrl+Alt+T` | 手順書ビューアーを出す / 隠す |
| `Ctrl+F` | アプリ内を検索する（クリップ集を開いている時はクリップ集内を検索） |
| `Enter` / `F2` / `Delete` | 選択行を開始（やりたいことは次の一手へ） / 編集 / 削除（今日の3件は今日から外す） |
| `T`（メニュー表示中） | 「今日の3件」に入れる |
| 「他の一手」で `←` / `→` | 前の候補 / 次の候補 |
| メイン画面で `↑` / `↓` | 前後の項目へ移動（分数に移っても値は変わりません） |
| 通常タイマーの分数で `Enter` | 編集を開始。`↑` / `↓` で 1 分ずつ変更し、`Enter` で確定、`Esc` で取り消し |
| 通常タイマーの分数で `Shift+↑` / `Shift+↓` | 5 分ずつ変更 |
| `Ctrl+Z` / `F1` / `Ctrl+W` | 元に戻す / 使い方を開く / 閉じる（辞書・手順書は隠す） |
| `メニューキー` / `Shift+F10` | コンテキストメニューを開く |

</details>

---

## Web Demo

インストールせずに、ブラウザ上で Life Launcher の中心的な流れを試せます。

**[Web Demo を開く](https://life-launcher-web.takuyakou.workers.dev)**

<img src="docs/screenshots/web-demo.png" alt="Life Launcher Web Demo" width="720" />

> [!TIP]
> サンプルの一手を選び、タイマーを動かし、記録や手順書を見る流れを試せます。アプリやファイルの起動は画面上の演出です。再読み込みか「リセット」で元に戻ります。

---

## ダウンロード

[GitHub Releases](https://github.com/Takuyakou/life-launcher/releases/latest) から最新版を入手できます。変更履歴は [CHANGELOG](https://github.com/Takuyakou/life-launcher/blob/main/CHANGELOG.md) を参照してください。

| 配布形式 | ファイル名 | おすすめの用途 |
| --- | --- | --- |
| **インストーラー（推奨）** | `Life-Launcher-v<バージョン>-windows-x64-setup.exe` | 通常の利用（スタートメニュー登録・更新が簡単） |
| **単体実行版（EXE）** | `Life-Launcher-windows-x64.exe` | インストールせずにそのまま使いたいとき（名前に版が付かないため、同じ場所で上書きすればショートカットや自動起動がそのまま使えます） |
| **ZIP版** | `Life-Launcher-v<バージョン>-windows-x64-portable.zip` | 任意のフォルダに展開して使いたいとき |

- **動作要件**: Windows 10 以降（x64） / Microsoft Edge WebView2 Runtime
- **整合性の確認**: Release 添付の `SHA256SUMS.txt` で検証できます。

> [!NOTE]
> - 現在の配布ファイルにはコード署名がないため、初回起動時に Windows SmartScreen の警告が出る場合があります。
> - ZIP 版を含め、ユーザーデータはすべて `%APPDATA%\life-launcher` に保存されます（USB メモリ等へデータごと持ち運ぶ用途は想定していません）。

---

## プライバシーとセキュリティ

詳細は [PRIVACY.md](https://github.com/Takuyakou/life-launcher/blob/main/PRIVACY.md) と [SECURITY.md](https://github.com/Takuyakou/life-launcher/blob/main/SECURITY.md) を参照してください。

<details>
<summary>データの保存場所・通信範囲・安全対策の概要</summary>

- **ローカル完結・アカウント不要**: 設定・実行記録・ノート・バックアップ・アイコンキャッシュはすべて手元の PC（`%APPDATA%\life-launcher` または指定したバックアップ先）に保存します。専用サーバー、クラウド同期、テレメトリ、解析、クラッシュレポートはありません。
- **ネットワーク通信は最小限**: 通信するのは、登録した URL から favicon を取得する時と、クリップ集に X のポストや Web 記事を取り込む時だけです（長いポストと X の記事はその公開ページも読みます）。裏での自動通信はなく、X へのログインやブラウザの Cookie も使いません。どちらもローカル／プライベート宛先の拒否と検証済み IP への接続固定（SSRF 対策）、リダイレクト再検証、タイムアウト・サイズ上限を設け、Tauri の権限（capabilities）も 4 ウィンドウ単位で分離しています。
- **クリップ集もローカル保存**: 取り込んだポスト・記事・画像・動画は、登録した手順書フォルダ内の `名前.clips` フォルダに保存します。返信や全文を補助するブックマークレットは利用者のブラウザ内で画面のリンクや文をクリップボードへ写すだけで、アプリはブラウザに触れません。「AI に渡す形でコピー」の PDF も手元で生成し、外部へ送信しません。
- **JSON 取り込みの安全性**: 出所の分からない JSON は取り込まないでください。取り込み前にプロジェクトごとの内容確認と個別除外ができ、直後（他の変更前）なら通知の「元に戻す」で取り消せます。

</details>

---

## 更新とバックアップ

自動アップデーターはありません。新しい版の確認は、設定画面「メンテナンス」の「リリースページを開く」から行えます（ブラウザを開くのみで、アプリ自体は通信しません）。

1. Life Launcher を完全に終了する
2. 念のため `%APPDATA%\life-launcher` フォルダを別フォルダへコピーしてバックアップする
3. 新しい版のインストーラーを実行する（単体実行版は同じ場所の `Life-Launcher-windows-x64.exe` を上書き、ZIP 版は展開して起動する）

設定・実行記録・ウィンドウ位置はそのまま引き継がれます。

<details>
<summary>更新時の補足・トラブル対処（アンインストールエラー / 旧版 v1.2 からの移行）</summary>

- **インストーラーで「以前のバージョンをアンインストールできませんでした」と出た場合**: Life Launcher を終了してからやり直すか、「アンインストールしない」を選んで進めてください。設定と記録は消えません。
- **古い版へ戻す場合**: 新しい版で追加された設定項目（新しい色など）が失われることがあるため、更新前のバックアップから戻すことをおすすめします。データ形式が変わる版ではリリースノートに明記します。
- **v1.2 から v1.3 以降へ初めて更新する場合**: 起動時に config schema を `2` から `3` へ自動移行します。移行前に変換前の設定をそのまま残す raw backup を作成し、移行・検証・バックアップのいずれかに失敗した場合は元の設定を書き換えません。実行記録（Session）も削除しません。

</details>

---

## 開発・技術情報

<details>
<summary>技術スタック・設計</summary>

- **技術スタック**: Tauri 2 / Rust / React 18 / TypeScript / Vite 8 / Zod / Motion / Vitest / Playwright
- **設計と仕様**: [全体概要とアーキテクチャ（OVERVIEW）](docs/OVERVIEW.md) · [現行仕様書](docs/spec/current-spec.md) · [ドキュメント一覧](docs/README.md)

### 設計

- **ウィンドウごとの最小権限**: Tauri 2 の capabilities をメイン・辞書・手順書・ミニの 4 ウィンドウ単位で分離。favicon 取得とクリップ集の取り込みは共通の SSRF 対策（DNS 解決後の IP 検証・固定、リダイレクト再検証、サイズ／時間上限）を Rust 側で実装・自動検証しています。
- **壊れない保存と移行**: 設定・実行記録・ノートは検証を通し、一時ファイル経由のアトミック置換で保存（設定変更は直列キュー経由）。旧形式移行は事前バックアップを取り、失敗時は元ファイルを変更しません。
- **3 層の自動品質ゲート**: CI で公開安全検査（秘密情報・開発環境のパス・リポジトリ外の個人語リスト）・ESLint（警告 0）・ビルド・Vitest 単体テスト・Playwright 画面テスト（時計固定＋基準画像比較、変更時は主要層 CORE・公開前は全件 FULL）・Rust `fmt` / `clippy -D warnings` / `cargo test` / `cargo audit`・`npm audit` を実行しています。
- **軽快な操作感**: 起動時は初期表示後に日次バックアップを裏で走らせ、タイマーの毎秒ティックはダッシュボード全体の再描画から隔離。本形式の手順書は裏で先読みし、画面のチャンク分割と「動きを減らす」設定に対応しています。

</details>

<details>
<summary>開発環境のセットアップ・ビルド・テスト用プロファイル・同梱アセット</summary>

### 必要な環境
- Node.js 24
- Rust stable（MSVC toolchain）

### 基本コマンド
```powershell
npm.cmd ci
npm.cmd run lint
npm.cmd run build
npm.cmd run test:unit        # Vitest の単体テスト
npm.cmd run test:e2e:core    # Playwright の主要な層（CORE）
npm.cmd run test:e2e:full    # Playwright の全部（FULL）
npm.cmd run public:check     # 公開してはいけない情報の検査
cargo check --manifest-path src-tauri/Cargo.toml
```

`public:check` は、リポジトリの外に置く個人の語のリスト（`~/.life-launcher-private-terms.txt`、1 行に 1 語）が無いと止まります。個人の語はリポジトリに書きません。詳しくは [SECURITY.md](SECURITY.md) を参照してください。

### 開発起動・Windows パッケージビルド
```powershell
# Tauri 開発用アプリを起動
npm.cmd run tauri -- dev

# ローカル用の Windows パッケージをビルド
npm.cmd run package:windows
```

### 普段のデータから切り離した実機確認（テスト用プロファイル）
普段使いのアプリを終了せず、設定・記録・ウィンドウ状態・WebView2・自動起動を完全に分離して起動できます。

```powershell
# 空の状態から（初回起動と同じ）
powershell -ExecutionPolicy Bypass -File scripts/start-test-profile.ps1 -Exe release-candidate/v<バージョン>/Life-Launcher-windows-x64.exe

# 今の設定をコピーしてから（元のファイルは変更しません）
powershell -ExecutionPolicy Bypass -File scripts/start-test-profile.ps1 -Exe <EXE のパス> -CopyCurrentData
```

`LIFE_LAUNCHER_TEST_PROFILE` に絶対パスを指定して `npm.cmd run tauri -- dev` することでも同じ切り替えができます（スクリプトで `-Profile` を省いた時は `release-candidate/native-check/profiles/<日時>`。リポジトリがユーザーのフォルダの中にある時は、そこは使えないため `<システムのドライブ>\LifeLauncher-test-profiles\<日時>`）。

### 同梱アセット・ライブラリ
- フォント: [Inter](https://github.com/rsms/inter) / [Noto Sans JP](https://github.com/notofonts/noto-cjk)（`@fontsource-variable/inter`, `@fontsource-variable/noto-sans-jp`・いずれも SIL Open Font License 1.1）
- モーション: [Motion](https://motion.dev/)（`motion`・MIT ライセンス）

</details>

---

## 公開ソースとライセンス

このリポジトリは Life Launcher v1.0.0 時点から新しい履歴で公開しています（非公開開発時の履歴や実ユーザーデータは含まれていません）。公開後の仕様・検証記録は本リポジトリで管理し、配布ファイルは GitHub Releases に置いています。

オープンソースライセンスは付与されていません。ソースは閲覧可能ですが、著作権者の明示的な許可なく、使用・改変・再配布は認められません。All rights reserved.

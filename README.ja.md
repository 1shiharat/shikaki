<p align="center"><img src="assets/icon.png" width="88" alt="" /></p>
<h1 align="center">Shikaki</h1>
<p align="center">AI エージェントに開発を頼み、その仕事を次の人へ渡せるデスクトップアプリ。</p>
<p align="center">
  <a href="https://github.com/1shiharat/shikaki/releases/latest"><b>Mac 版をダウンロード</b></a> ·
  <a href="https://1shiharat.github.io/shikaki/ja.html">サイト</a> ·
  <a href="docs/SCREENS.md">画面</a> ·
  <a href="README.md">English</a>
</p>

![左に Codex との会話、右にその変更の差分](docs/images/git.png)

Claude Code や Codex などのエージェントを、作業ツリー・差分・端末・ブラウザ・PR と同じ窓で使えます。契約とログインは、今お使いの物がそのまま使えます。

途中で人が替わる時は、仕事ごと渡せます。渡るのは、目的、決めたこと、残っている問題、ファイル名、記録したテスト結果です。受け取った人は、別のエージェントで続けても構いません。できた物は、渡す時に決めた人が承認します。

アカウントは要らず、1 人、1 台で使えます。チームで使う時は、自分たちで動かすサーバーにつなぎます。

## 向いている人

仕事が人やエージェントの間を移るたびに説明し直している人と、「どの AI に何をさせるか」を自分たちのサーバーで決めたい組織に向いています。

1 人で多くのエージェントを並べて動かすのが主な目的なら、[Orca](https://github.com/stablyai/orca) と [T3 Code](https://github.com/pingdotgg/t3code) も見てください。どちらも先に公開されていて、利用者もずっと多いアプリです。[詳しい比較](docs/COMPARISON.md)もあります。

## 今の状態

公開を始めたばかりなので、粗い所があります。主に AI エージェントを使って非公開で開発してきたため、公開の履歴は 0.4.2 から始まります。

|対象|状態|
|---|---|
|macOS 13 以降（Apple シリコン）|署名と公証を済ませた配布版あり。開発と試験はこの環境|
|Intel Mac、Linux|ソースからビルド。Linux は単体試験だけ合格。アプリの動作は未確認|
|Windows|x64 のインストーラーあり。署名なしなので、開く時に警告が出る。Windows Server 2025 で確認。Windows 11 と arm64 は未確認|
|Claude Code、Codex、OpenCode|本物のプログラムで確認|
|ほかのエージェントと API|代役のプログラムでだけ確認|
|チーム用サーバー|PostgreSQL と MySQL を使い、1 台の中で確認。会社のアカウントでのログインは、本物の提供元では未確認|

[何をどう確かめたか](docs/VERIFICATION.md)

## 入れ方

1. [Releases](https://github.com/1shiharat/shikaki/releases/latest) から DMG を取り、Shikaki を「アプリケーション」へ入れます。Windows は、[ファイルを照合](docs/WINDOWS.md)してから x64 のインストーラーを開きます。
2. [Claude Code](https://code.claude.com/docs) か [Codex](https://github.com/openai/codex) を使うなら、先に入れてログインしておきます。Shikaki が自動で見つけます。
3. 「一人で使う」を選び、フォルダを開きます。

更新は GitHub で確認し、自動で取得します。Windows では、取得したインストーラーを自分で開きます。設定で切れます。

## この PC から外へ出る物

- 依頼の内容は、選んだエージェントや API の提供元へ送られます。Shikaki を使わない時と同じです。
- 利用状況の計測はありません。私たちのアカウントもありません。
- 配布版は、新しい版があるかを GitHub に確認し、自動で取得します。設定で止められます。ソースから作った物は確認しません。
- チームのサーバーに参加すると、エージェント、モデル、トークン数、時間、結果が送られます。会話とファイルは、既定では送りません。仕事を渡す時は、その窓に出ている内容が送られます。
- エージェントは、この PC でコマンドを動かせます。まず「読み取りのみ」か「フォルダ内を編集」から始めてください。「すべて許可」は、本当にすべて許可します。

[安全の考え方と限界](docs/SECURITY.md)

## ソースから動かす

Node.js 24（24.15 以降）、Git、Python 3 と C++ のコンパイラーが要ります。macOS は Xcode Command Line Tools、Windows は Visual Studio 2022 Build Tools、Linux は make と g++ です。

```sh
git clone https://github.com/1shiharat/shikaki
cd shikaki
npm ci
npm start
```

OS ごとの準備は[1 人で使う](docs/start/personal.md#ソースから起動--from-source)に、コードの場所と試験は[貢献の手引き](CONTRIBUTING.md)にあります。

## 文書

- **使う**: [使い方](docs/GUIDE.md) · [AI アカウント](docs/AI_ACCOUNTS.md) · [プラグイン](docs/PLUGINS.md) · [更新](docs/UPDATES.md)
- **チームのサーバー**: [自分のサーバー](docs/start/server.md) · [共用サーバー](docs/start/hosting.md) · [ログイン](docs/LOGIN.md) · [保存先](docs/DATABASES.md)
- **中を見る**: [設計](docs/ARCHITECTURE.md) · [判断の記録](docs/adr/README.md) · [性能](docs/PERFORMANCE.md)

不具合は [Issues](https://github.com/1shiharat/shikaki/issues) へ、脆弱性は[非公開の報告](SECURITY.md)へお願いします。

## ライセンス

Shikaki のコードは [MIT License](LICENSE) です。任意で使う[モデル](MODEL_LICENSE)、その[エンジン](LLAMA_LICENSE)、[依存ライブラリ](THIRD_PARTY_NOTICES.md)には、それぞれの条件があります。独立したプロジェクトです。製品名とロゴは各社の物で、画面に出る人物と会話は架空です。

Copyright (c) 2026 Takashi Ishihara and Shikaki Contributors

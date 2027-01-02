# 1 人で使う / Personal

## 最初の仕事

1. Shikaki アプリを開く。ソースから起動する場合は [README](../../README.ja.md) の手順を使う。AI は、この端末に入っている Claude Code や Codex などの CLI を使う。まだ無ければ、設定の「AI アカウント」に入れ方が出る。通信せずに使う場合は[任意モデルの導入](../WINDOWS.md)を先に行う。初めて依存を取得するときには通信が必要。
2. 練習用の空のフォルダ Studio を作る。中に hello.txt を作り Hello と書いて保存。初回案内のボタンでこのフォルダを開き、パスを確認して「このフォルダを信頼する」を選ぶ。組織への接続は不要。
3. 入力欄の下で使う AI を確かめ、「hello.txt に何が書いてあるか教えて」と送る。「まだ AI をつないでいません」と出たら「AI をつなぐ」を押す。送った文章と読んだファイルは選んだ AI の提供元へ届き、料金がかかることがある。「オフライン」なら端末の外へ出ない。
4. 「仕事」を開く。入力欄に「ファイルの確認」と書き「保存」を押す。次に「hello.txt が見つかった」と書き「記録を足す」を押す。結果を入力し「成果を確認に回す」。確認の記録なしでは進めない。
5. アプリを一度終了し、同じ仕事を開く。結果と記録を読んで「承認」。同じ会話で続きを頼める。保存先はこの端末内。フォルダや設定を消す前に必要な記録を書き出す。

組織への参加は任意。[自分のサーバー](server.md) または [共用サーバー](hosting.md) へ進める。

## First task

Open the app or follow [the source instructions](../../README.md). Shikaki uses the command line AIs installed on this computer, such as Claude Code or Codex. Settings shows how to install one. To work without a connection, [add the optional model](../WINDOWS.md) first. In an empty Studio folder, create hello.txt containing Hello. Choose that folder at first launch, check its path and choose Trust this folder. Check the AI below the message box and ask what hello.txt says. If no AI is connected yet, choose Connect an AI. Your message and the files it reads go to the provider of that AI and may cost money. Offline keeps them on this computer.

Open Work. Enter a short request and choose Save. Write down what you saw and choose Add evidence. Enter your conclusion, then choose Submit result for review. Restart the app, reopen Work, read the evidence and choose Approve. Continue in the same conversation. Your records stay on this computer. No Shikaki account, database setup or server is required.

## ソースから起動 / From source

Node.js 24、npm、Git と OS 別の開発ツールを用意します。初回は依存パッケージの取得に通信が必要です。

|OS|必要なもの|
|---|---|
|macOS|Xcode Command Line Tools（`xcode-select --install`、Clang と SDK）、Python 3。Intel Mac で推論エンジンを作る場合は CMake|
|Windows 10 / 11|PowerShell、Git for Windows、tar。ネイティブ依存を再ビルドする場合は Python 3、Visual Studio 2022 Build Tools の C++ デスクトップ開発と Windows SDK。Arm64 は対応するツールセットも追加|
|Linux x64|Python 3、make、g++、tar、GTK 3、NSS、ALSA、GBM とデスクトップ環境。画面試験をヘッドレスで実行する場合は Xvfb|

ソースのルートで実行します。画面試験には推論エンジンもモデルも不要です。

Use Node.js 24, npm and Git. The first install needs internet access.

|System|Development prerequisites|
|---|---|
|macOS|Xcode Command Line Tools (`xcode-select --install`, Clang and SDK), Python 3. Add CMake to build the engine on Intel Macs.|
|Windows 10 / 11|PowerShell, Git for Windows and tar. For native rebuilds, install Python 3 and Visual Studio 2022 Build Tools with Desktop development with C++, Windows SDK and matching Arm64 tools on Arm64.|
|Linux x64|Python 3, make, g++, tar, GTK 3, NSS, ALSA, GBM and a desktop session. Use Xvfb for headless UI tests.|

Run from the source root. UI tests work without an inference engine or model.

```sh
npm ci
npm run check
npm start
```

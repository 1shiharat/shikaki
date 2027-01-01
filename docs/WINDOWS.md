# Windows とローカル AI

Windows 実機と CI は未確認。x64 と arm64 を別々に作ります。Windows 11 の同じ CPU 向けのファイルを選びます。管理者権限、PATH やレジストリのシステム設定、PowerShell の実行ポリシー変更は不要です。

## 配布ファイルの確認

[Code signing policy](CODE_SIGNING.md) を読み、公式 Release の版と CPU、署名状態を確認します。PowerShell でダウンロード先を開き、次の例のファイル名を該当する版に合わせます。

~~~powershell
$file = '.\Shikaki-0.4.2-windows-x64.exe'
(Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash
Get-AuthenticodeSignature -LiteralPath $file | Format-List Status,SignerCertificate,TimeStamperCertificate
~~~

公開された SHA-256 の64桁すべてと照合します。値が違う、公式の配布元か分からない、署名付きと案内されたのに Valid でない場合は実行を中止します。ハッシュだけでは配布元を証明できません。初回は未署名で NotSigned となり、不明な発行元や SmartScreen の警告が出る場合があります。警告の無効化や組織の制限の回避はしないでください。署名付きと明示された版では、作者は個人、署名の発行元は SignPath Foundation です。署名の対象はインストーラーだけです。

## 導入・更新・削除

- 配布元の Release と SHA-256 を照合します。署名のない版では発行元が不明と表示されます。警告だけで安全性は判断できません。出所やハッシュ、組織の規則を確認できない場合は中止してください。
- 利用者単位の NSIS インストーラーです。起動すると本人用にインストールし、スタートメニューに追加します。管理者権限の要求が出たら中止します。別途 Git for Windows の git.exe が使えることを確認します。
- 常駐の登録はありません。[署名付き配布元](UPDATES.md)を登録すると、自動確認と取得を選べます。配布元を同梱した版では最初からオンで、設定で止められます。URL のみなら手動で開きます。取得したインストーラーは本人が確認して起動します。終了してプロファイルをバックアップしてから更新します。
- Windows の「設定 → アプリ → インストールされているアプリ → Shikaki → アンインストール」で削除します。作業フォルダと利用者データは残ります。不要なら接続を解除し、終了後に %APPDATA% 内の Shikaki 用プロファイルを確認して別途消します。

## 作業時

- 端末は OS 付属 ConPTY を使います。終了して PowerShell、cmd または wsl.exe がある場合は WSL を選択します。WSL の初期設定は本人が行い、Linux 内の CLI はその端末から使います。Windows 側の自動検出は PATH、ユーザーの npm などにある exe、cmd、bat、ps1 が対象です。特殊文字を安全に扱えないラッパーは拒否します。設定後はアプリを再起動してください。
- Ctrl と K で命令一覧。窓は標準のボタンで操作します。通知の許可は OS 側で管理します。保存する鍵は Electron safeStorage を通じて Windows の利用者に結びつけて保護します。同じユーザーで動く別プログラムからの隔離にはなりません。
- UTF-8 の BOM と CRLF を保ち、開いているファイルの外部変更を監視します。変更の通知が出たら編集中の文字を退避して開き直します。混在改行は CRLF にそろいます。保存中のロックが続くと中止します。深いパスは外部ツールの制約もあるので、失敗時は短い作業先を選びます。
- 音声入力は macOS 専用の端末内認識を使うため、Windows では項目がありません。

## 全 OS 共通の任意モデル

個人利用にサーバーやログインは不要です。モデルの自動取得はありません。初回案内または設定のローカルモデル欄で、本人がダウンロードを選ぶと Hugging Face から取得します。通信を避けるには別の端末で[版を固定した GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/resolve/ebb2015119c907b064c512bf053e945850b5875f/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf) とライセンスを確認し、媒体にコピーして「ファイルから」を選びます。

Qwen2.5 Coder 0.5B Instruct Q4_K_M は 491400064 バイト、SHA-256 は `1d9614638d18024d0fbb36575a15f1302a3adf044df10345688ec4f6e1c4ff32`。PowerShell の `Get-FileHash -Algorithm SHA256 -LiteralPath .\model.gguf` などで検証できます。アプリ側でも両方を照合してからプロファイルの models に置きます。失敗した場合は以前のモデルを保持します。開発時に既に runtime/model.gguf があれば同じ照合の上で利用できます。

## 検証する人へ

Node 24 と npm ci の後に `npm run pack -- --win --x64`、続いて `npm run pack -- --win --arm64`。それぞれ out に出力します。上流 llama.cpp の b13721 の配布物を scripts/runtime.mjs で SHA-256 照合し、圧縮前に対象 CPU、ConPTY 部品、余分なファイルを検査します。Windows CI の x64 では test/windows.ts と test/studio.ts で展開済みのアプリを操作します。両 CPU で対話インストール、SmartScreen、通知、長いパス、WSL、停止時の子プロセス、更新と削除は別に実機で確認してください。

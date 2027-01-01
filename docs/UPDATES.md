# Shikaki の更新 / App updates

## 利用者向け

0.4.1 以前の版からは一度、手動で入れ替えてください。0.4.2 以降は「設定 → 更新の確認」を開きます。**配布元が決まっている版は、最初から自動で確認と取得をします。** 同じ画面でいつでも止められ、止めた設定は次の版にも残ります。配布元の無い版は、読み込むまで通信しません。

1. 「配布元の設定を読み込む」で配布者から受け取った JSON を選びます。表示されたホストと公開鍵の指紋を、別の信頼できる経路で配布者と照合してから承認してください。この鍵の所有者が次に実行するコードを決められます。組織が配布元を同梱した場合は変更できません。
2. 自分で読み込んだ配布元の自動確認は、有効にするまでオフです。「自動で確認・ダウンロード」を有効にすると、その場で確認し、次回から起動時と実行中の約6時間ごとに確認します。オフにすると自動取得を停止します。手動で確認して個別に取得することもできます。セーフモードでは自動確認しません。配布元には接続元と要求パスが伝わります。会話や端末の識別子は含めません。
3. サイドバーの通知から版と変更内容を確認します。Mac はディスクイメージから書き込み可能な場所にコピーした Shikaki.app で「再起動して更新」を選びます。作業を終え、端末を閉じてもよいことを確認してください。Windows と Linux は取得したファイルの場所を開きます。アプリを終了し、[Windows の照合手順](WINDOWS.md)などに従い手動で入れ替えます。
4. URL だけを入力した従来形式では、配布先をブラウザーで開きます。自動取得やアプリの入れ替えは行いません。

会話と設定はアプリの外に保持します。更新前に終了した状態でプロファイルと旧版をバックアップしてください。Mac では検証後に同一ボリューム内でアプリを交換します。新版を起動できない場合や起動確認前に終了した場合は旧版を戻して再起動し、起動できなかった新版は消します。起動後90秒たっても応答がなくプロセスが動いている場合は両方を保持します。その場合の旧版はアプリと同じディレクトリの隠しフォルダ `.shikaki-*` に残ります。両版の終了後に版を確認し、必要に応じてバックアップから復元してください。DB の移行は自動で巻き戻しません。

## 配布担当者向け / Publisher setup

配布先は OS・CPU・組織や試験グループごとに分けられます。対象の版のソースから署名し、提供開始日時と期限を UTC で指定します。指定時間は利用者の端末時計で評価します。開始後の次回確認で取得します。配布を延期する場合は新しい開始日時で署名し直してください。取得済みのファイルの即時回収はできません。

Use one HTTPS feed per platform, architecture and rollout group. Generate an Ed25519 key pair offline and protect the private key outside the project and all release directories. The tool reads a PEM private key from the path named by `SHIKAKI_SIGNING_KEY`. Only the public SPKI and feed URL belong in channel.json. Share the SHA-256 fingerprint of the DER public key independently. Never distribute the private key or include it in a build environment. Examples below use placeholder paths.

```sh
# Offline signing environment, outside the release directory
export SHIKAKI_SIGNING_KEY=/secure/release-key.pem
node scripts/update-feed.mjs channel https://example.org/mac/arm64.json > channel.json
openssl pkey -in "$SHIKAKI_SIGNING_KEY" -pubout -outform DER | openssl dgst -sha256
unset SHIKAKI_SIGNING_KEY

# Optional managed build. Omit the variable for user-imported sources.
SHIKAKI_UPDATE_CONFIG=channel.json npm run pack -- --mac --arm64

# On the offline signing host, after checking the final ZIP against the release
export SHIKAKI_SIGNING_KEY=/secure/release-key.pem
node scripts/update-feed.mjs release https://example.org/mac/Shikaki-0.4.3-mac-arm64.zip darwin-arm64 \
  /release/Shikaki-0.4.3-mac-arm64.zip notes.txt 2027-01-15T00:00:00Z 2027-02-15T00:00:00Z > arm64.json
unset SHIKAKI_SIGNING_KEY
```

秘密鍵は署名専用環境のリポジトリ外に保管します。配布する設定は公開鍵と HTTPS の更新情報 URL だけです。管理版ではビルド時に公開設定を同梱します。配布物は先に、署名済みの更新情報は最後に、同じ HTTPS オリジンに置きます。公開リポジトリの GitHub Releases を使えます。更新情報の URL を `https://github.com/<所有者>/<リポジトリ>/releases/latest/download/darwin-arm64.json`、配布物の URL を `…/releases/download/v<版>/<ファイル名>` にすると、新しい Release を公開した時点で届きます。下書きの Release に全部のファイルを入れてから公開してください。GitHub が別のホストへ転送するので、そこにも接続元が伝わります。Mac の更新には ZIP を、最初の導入には DMG を使います。OS の署名・公証と更新情報への署名は別々です。アドホック署名の版では、更新のたびに、保存した API キーを読むためのキーチェーンの確認が出ることがあります。Developer ID で署名すると、切り替えの 1 回だけになる見込みです。どちらも、保存済みの鍵が更新後も読めることは実物では未確認です。公開前に [配布手順](RELEASE.md)を確認してください。

Publish the artifact first and the signed release JSON last, on the same HTTPS origin. Sources with a publisher key may redirect to another HTTPS host, as GitHub Releases does, because the signature covers the content. A URL without a key may not redirect. With GitHub Releases, attach every file to a draft and publish it once. Targets are darwin-arm64, darwin-x64, win32-x64, win32-arm64 and linux-x64. Use the ZIP from scripts/pack.mjs with Shikaki.app at its root for Mac, the NSIS installer for Windows and an AppImage for Linux. Metadata is limited to 64 KiB, notes to 6,000 characters and the artifact to 1 GiB. The version comes from package.json. Release signing does not replace platform signing, notarization or installer verification. The first Developer ID release may replace an ad hoc build, because the release signature already identifies the publisher. After that the team cannot change or disappear. macOS asks for microphone access once more when the signer changes. It may also ask before the app reads saved keys from the Keychain: after every update of an ad hoc build, and once when a Developer ID first replaces it. Keep the same update channel in managed successors.

## User guide

Install 0.4.2 manually once. A build that includes its publisher's update source checks and downloads automatically from the first start. Turn this off under Settings → Check for updates. The choice is kept. Other builds make no request until you import a trusted configuration there, verify the publisher and fingerprint independently, and enable the switch. With automatic checks enabled, Shikaki checks now, on startup and roughly every six hours while running. Disable the switch to stop background checks and downloads. A URL alone supports manual links only. The update server receives your network address and request path. No prompts or device identifiers are attached.

Back up your closed profile and app before upgrading. On a writable Mac installation, finish tasks, save edits and confirm restart. The app swaps bundles, retaining your profile. If launch fails or the replacement exits before startup is confirmed, it restores the previous bundle and removes the one that did not start. After 90 seconds without confirmation a still-running app is left alone and the previous copy remains in a hidden sibling directory named `.shikaki-*`. Quit both versions before restoring backups. Database migrations are not rolled back. Windows and Linux reveal the verified download for manual installation.

## 確かめ方 / Rehearsal

Mac では `npm run build` の後に `npm run rehearse` で、本物の梱包版どうしの更新を試せます。使い捨ての鍵と手元の HTTPS だけを使います。壊れた ZIP と、版の表示が違う ZIP を拒否すること、下書きと会話を保って新しい版に替わること、起動しない版から元の版に戻ることを確認します。

After `npm run build`, `npm run rehearse` packages three versions on a Mac and updates one to the next over a local HTTPS server. It checks that altered and mislabelled files are refused, that a draft and a conversation survive, and that a version that cannot start is rolled back. Your real publisher key is not involved.

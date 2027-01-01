# 署名の判断と設定 / Signing checklist

2026-12-27 に [SignPath Foundation の条件全文](https://signpath.org/terms)を確認。規則は草案で、採否は財団が決めます。**現状は未公開・未申請・未署名。申請条件をすべて満たしているとは言えません。** 申請前と各版で読み直してください。判定は手元にある証拠の範囲です。

|条件|判定|根拠と次に必要な確認|
|---|---|---|
|マルウェアと望まれない同時導入の禁止|満たす|アプリと表示した付属物のみ。無関係のソフト追加、常駐、広告なし。各配布候補の依存と内容も確認する|
|全構成品が OSI 承認、商用との二重許諾なし|満たさない|自作分は MIT。下の監査で npm は適合する選択を確認。上流の複合バイナリまで確定する証拠は未取得|
|独自の非公開部品なし、システムライブラリの例外|所有者の作業|同梱しない OS 標準機能と再配布物を区別。包括表示の不明点が解消するまで署名を依頼しない|
|継続的な管理|所有者の作業|個人の公開リポジトリで課題対応、更新、依存の監視と記録を続ける|
|署名する形式で既に公開済み|満たさない|同じ CI と NSIS の x64、arm64 の未署名版を先に公開。未公開の CPU では申請しない|
|ダウンロード先で機能説明|所有者の作業|README とサイトの説明を各 Release にも載せ、任意通信、対象 OS、モデル別送を明記|
|署名者が開発・維持管理・リポジトリ所有者|所有者の作業|個人名義の管理権限と保護されたリリース経路を示す。外部への署名代行はしない|
|自作のソース・ビルド手順から作った物のみ|満たす|自分で構成した NSIS の最外層だけが XML の対象。内部の Electron、DLL、CLI、展開物、アンインストーラーを再署名しない|
|上流の変更版やフォーク|満たす|他者製品の改変版は署名対象外。将来対象にするなら上流が署名済みであること、公開フォーク関係、署名対象ブランチを基にした履歴、全変更の審査等が必要|
|上流の未署名部品と将来の要件|所有者の作業|未署名 OSS の内包とその部品への署名は別。上流署名を依頼し、将来の全署名・SBOM 条件に備えて内訳を残す|
|攻撃、弱点探索、保護回避の機能なし|満たす|端末の出力からローカル開発用 URL のみを拾う。ポートの探索や弱点の診断はしない。CI での配布物検査は開発時に限定|
|本人の安全とプライバシー|満たす|[Code signing policy](CODE_SIGNING.md) に宛先、データ、外部サービスと停止方法を記載。インストール時に同じ説明を出す設定。初期状態で未指定先への送信なし。Windows での表示は未確認|
|設定変更を予告、削除可能|満たす|本人用の設置とスタートメニュー、削除項目を事前表示。昇格、自動起動、PATH 書換えなし。[削除手順](WINDOWS.md)と NSIS の削除機能。実機未確認|
|全関係者が両サービスで多要素認証|所有者の作業|GitHub と SignPath の両方で設定。追加メンバーも必須。回復手段は別保管|
|役割、外部変更の審査、毎回の承認|所有者の作業|方針記載の本人が作成者・査読者・承認者を兼ねる。非コミッターの変更は必ず差分を確認し、署名要求も CPU ごとに手動承認|
|トップページと取得先から方針、指定謝辞、役割、プライバシーへ|所有者の作業|二言語の README とサイトにリンク済み。Release ごとに英語のリンク名を維持。採択前に署名済みと表示しない|
|製品名・版の強制|所有者の作業|[XML](signpath.xml) を登録し Shikaki と版を制約。CI の版は package.json と保護タグ、両 CPU の ProductVersion を一致させる。不一致を拒否する試験は未実施|
|検証可能な自動ビルド、制約を迂回しない|所有者の作業|GitHub 連携を有効にし、リポジトリ・ワークフロー・タグと各要求の出所を確認。手元ビルド、手渡しファイル、自己ホストの実行機は禁止|
|苦情対応と失効への協力|所有者の作業|配布停止、証拠の保存、財団の調査と原因分析・是正に協力。予告なしの停止、過去に遡る失効にも対応|
|公開実績、評判、管理権限の検証|満たさない|署名なしの実績と利用者からの公開の反応を蓄積。公開直後に通る保証はない。採否の決定権は財団にあり、署名は安全の保証や損害補償ではない|

## 部品の点検

- [OSI 一覧](https://opensource.org/licenses) と照合。npm run check は scripts/licenses.mjs でロック、取得元、完全性、同梱表示と素材を点検します。[実行時92項目](../DEPENDENCIES.md)は Electron 込みで MIT 86、ISC 3、MIT-0 1、選択可能な2件は mailsplit の MIT と node-forge の BSD-3-Clause。開発用312項目は別に数えます。sanitize-filename は ISC、type-fest は MIT を選択。WTFPL のみの切り詰めライブラリは同梱・開発ともに使わず、自作 MIT の tools/utf8-limit を同じインターフェイスで使います。[MIT-0](https://opensource.org/license/mit-0) と [Blue Oak](https://opensource.org/license/blue-oak-model-license) も確認対象です。
- [NSIS](https://nsis.sourceforge.io/License) の本体は zlib/libpng、LZMA は CPL-1.0。組み込む補助プラグインも各版で確認します。Windows の node-pty は MIT で、OS の ConPTY を使います。winpty、付属 ConPTY、追加の DirectX コンパイラ・検証 DLL は除外。llama.cpp b13721 は MIT、libomp は Apache-2.0 と LLVM 例外の表示を残します。生成エンジンは版とハッシュを scripts/runtime.mjs で固定。Qwen の GGUF は取得を選択した本人だけの別ファイルで、配布物には入りません。重み自体の OSI 適格性は主張しません。
- アプリの印、合成例の画像は自作 MIT。Lucide は ISC と一部 Feather の MIT 表示を維持。追加のフォント・音源はありません。システムの字形と読み上げを利用。生成物に変換したアイコンも同じ原画です。
- **署名前の保留点**。Electron 44.13.3 の両 Windows 配布物の LICENSES.chromium.html に再利用条件のある UnRAR が記載されています。[上流の生成処理](https://github.com/electron/electron/blob/main/script/generate-credits.py)は広い範囲の表示を集めるため、表示だけで利用・不使用を確定できません。WebView2 SDK の記載は三条項 BSD 形式です。該当版のビルド依存グラフ、実際にリンクしたライブラリ、ライセンス、NSIS プラグインと LLVM 例外の扱いを上流資料と財団の判断で確認し、証拠を保存します。条件外の実体がある場合は適格な上流版への交換・除去と再検査まで進めません。表示ファイルを消して解決したことにはできません。

## Windows の設定

1. [GitHub 連携](https://docs.signpath.io/trusted-build-systems/github)を参照。採択後に財団指定の組織で GitHub.com を Trusted Build System に追加し、個人リポジトリのプロジェクトに関連付けます。SignPath GitHub App の閲覧先は該当リポジトリに限定し、監査ログを確認します。
2. [設定例](https://docs.signpath.io/artifact-configuration/examples)と[制約の仕様](https://docs.signpath.io/artifact-configuration/reference)に沿い docs/signpath.xml を登録します。ZIP 直下の対象 EXE 一つに限定。version、arch を必須にし、想定外の名前・版・CPU・追加ファイルの試験を行います。承認前にソース起点と CI 構成を確認します。送信専用アカウントは承認権限を持たせません。
3. GitHub のリポジトリ変数に RELEASE_REPOSITORY（所有者/リポジトリ）、SIGNPATH_ORGANIZATION_ID、SIGNPATH_PROJECT_SLUG、SIGNPATH_POLICY_SLUG、SIGNPATH_ARTIFACT_SLUG、SIGNPATH_THUMBPRINT（財団から別経路で確認した現在の証明書）を設定します。windows-signing 環境にだけ SIGNPATH_API_TOKEN を保管。保護タグと環境の対象を限定します。資格情報を XML、ログ、設定例に貼らないでください。
4. 上記の保留点を解消し、依存とCIを含めてその版を確認してから、リポジトリ変数 OSS_REVIEWED_SHA をタグのコミットの完全な SHA に設定します。Windows packages を保護タグから手動実行し sign を選びます。通常実行は未署名のみです。認証情報がなければ要求を出しません。要求ごとに本人が財団側でも承認します。戻り値を [公式 Action](https://github.com/SignPath/github-action-submit-signing-request) から受け取り、有効な署名・時刻証明・発行元・拇印と版を確認したときだけ signed の成果物を残します。各回後に承認用 SHA を解除します。

## macOS の設定

Developer ID Application の証明書と [Apple の公証](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)を使います。証明書はチームのもので、同じチームのほかのアプリに使っている証明書をそのまま使えます。Provisioning profile は不要です。**証明書の登録名が、利用者の画面に発行元として出ます。** 個人名義で配るなら個人の証明書を、会社の証明書で署名するなら README と [Code signing policy](CODE_SIGNING.md) の名義も合わせてください。

|名前|中身|
|---|---|
|APPLE_TEAM_ID|チーム ID（10 文字）|
|MAC_DEVELOPER_ID_P12_BASE64|証明書と秘密鍵の P12 を Base64 にしたもの。中間証明書も一緒に書き出す|
|MAC_DEVELOPER_ID_P12_PASSWORD|P12 のパスワード|
|APPLE_API_KEY_P8_BASE64|App Store Connect のチーム API キー（P8）を Base64 にしたもの|
|APPLE_API_KEY_ID、APPLE_API_ISSUER|同じ画面のキー ID と Issuer ID|

6 つ全部あれば署名と公証、1 つも無ければアドホック署名です。**一部だけの時は梱包の前に止まります。** 鍵は公開リポジトリやログに書きません。

手元の Mac で署名する場合は、P12 と P8 をリポジトリの外に置き、`_BASE64` の無い名前にファイルの場所を入れます。証明書は一時的なキーチェーンに入れ、終わると消します。公証ではアプリを Apple に送ります。

```sh
export APPLE_TEAM_ID=… MAC_DEVELOPER_ID_P12=/secure/id.p12 APPLE_API_KEY_P8=/secure/key.p8
export APPLE_API_KEY_ID=… APPLE_API_ISSUER=…
read -rs MAC_DEVELOPER_ID_P12_PASSWORD && export MAC_DEVELOPER_ID_P12_PASSWORD
npm run build && node scripts/notices.mjs && node scripts/pack.mjs --mac --arm64
```

GitHub Actions で署名する場合は、6 つを保護された macos-signing 環境のシークレットに入れます。変数 RELEASE_REPOSITORY と MAC_REVIEWED_SHA で対象を限り、保護タグから「macOS Developer ID」を notarize 有効で手動実行します。配布元を同梱するなら、変数 UPDATE_CHANNEL_MAC_ARM64 と UPDATE_CHANNEL_MAC_X64 に [channel.json](UPDATES.md) の中身を入れます。GitHub に入れたシークレットは読み戻せないので、別のリポジトリから写すことはできません。元のファイルから入れ直してください。

梱包は、アプリに署名 → 公証 → 公証の証明を添付 → ZIP と DMG を作成、の順です。ZIP は展開し直し、全ての実行ファイルの署名者・時刻証明・Hardened Runtime と、公証・Gatekeeper の判定を確かめます。DMG も個別に署名と公証をします。マイクを使えるのはアプリ本体と音声入力だけに限ります。

使い捨ての証明書で、全ファイルへの署名と後片付けまでを確認しました。Apple シリコン版は、本物の証明書での署名と公証、Gatekeeper の判定、その状態での動作も手元で確認しました。**Intel 版と、別の Mac での起動は未確認です。** Windows はここに含みません。

**English summary.** Eligibility remains open. The required public unsigned releases, verifiable reputation, upstream license evidence, hosted tests, and owner settings are outstanding. The workflows do not publish releases. Only a protected, explicitly reviewed tag can enter the manual signing path.

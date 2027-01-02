# 配布手順 / Release procedure

[Code signing policy](CODE_SIGNING.md) · [署名の条件とCI](SIGNING.md) · [Windowsの入手と照合](WINDOWS.md)

GitHub Actions は成果物を作るだけです。公開は所有者の手動操作です。通常は未署名。Windows の最初の公開には CI の未署名 NSIS と各 SHA-256 を使い、後から申請します。署名には別の保護された手順を使います。リリースごとに版・対象 CPU・用途・変更点・制約・署名状態・ハッシュと Code signing policy のリンクを掲載します。npm の private を維持します。

1. Node 24 で `npm ci`。専用の未使用 PostgreSQL 17 データベースを TEST_DATABASE_URL に指定し `npm run e2e`、`npm run scenes`、`npm run perf`、`npm run stress`、`npm audit`。DB 用試験はロールを作成します。実運用 DB を使わないでください。
2. `npm run runtime` でエンジンを準備します。[別途選んだモデル](WINDOWS.md)は配布物に含めません。scripts/runtime.mjs に取得元と SHA-256 を固定しています。モデル、エンジン、依存ライセンスの変更を点検し、`TEST_OFFLINE=1 npm run e2e` で実生成を確認します。画面試験では、手元の CLI を拾わない試験専用の代役を使います。
3. 各 OS のビルド機で表のコマンドを実行します。重いビルドは一度に一つ。Intel Mac 用には CMake、Xcode のコマンドラインツールで固定ソースからコンパイルします。生成先は out です。Mac は ZIP（更新用）、DMG（最初の導入用）、SHA-256 を作ります。続けて `npm run rehearse` で更新を試します。
4. `TEST_PACKAGE` に配布バイナリの絶対パスを設定し、専用の一時 HOME と TMPDIR で `node test/studio.ts`。macOS では .app 内 Contents/MacOS/Shikaki を指定します。梱包版の内蔵端末で /bin/sh の入出力、ファイル書込、再接続と再起動も確認します。検証後は終了を確認します。
5. 公開前にアプリ ID、ブランド、アイコン、更新元、署名と公証の運用を確認します。署名・公証を行う場合は資格情報を配布物の外で管理します。きれいな各 OS で起動・更新・権限・オフライン動作を実測し、第三者表示、機密走査、変更点、成果物のハッシュを再確認します。
6. [自動確認・署名付き更新の運用](UPDATES.md)を参照。従来形式の手動更新は設定から HTTPS の JSON を指定します。形式は `{"version":"0.4.3","url":"https://example.org/releases/app.zip"}`。確認後、同一オリジンの新しい版のみ手動で配布先を開きます。配布元が未設定の場合はアクセスしません。更新前の版とバックアップを保持します。

初回公開前に [使い捨て DB の準備](DATABASES.md) を行い、`npm run test:hosting` で Node と PHP の [組織ログイン](LOGIN.md) を検査します。登録試験は模擬の発行元で行い、実サービスで未確認の点を明記します。設置用の配布物に接続ファイル、ログイン用の鍵、運用コードが混入していないことを確認します。

Before first release, run `npm run test:hosting` on disposable databases. Review both sign-in gateways, report which providers were simulated, and check that the public files exclude operator credentials, connection files and login keys.

|Target|Command|
|---|---|
|macOS arm64|npm run pack -- --mac --arm64|
|macOS x64|npm run pack -- --mac --x64|
|Windows x64|npm run pack -- --win --x64|
|Windows arm64|npm run pack -- --win --arm64|
|Linux x64|npm run pack -- --linux --x64|

Only the owner decides whether to distribute. CI checks and builds without publishing. Use Node 24 and a fresh PostgreSQL 17 test instance with role creation rights. Run clean installation, desktop and performance tests, dependency audit and manifest scans. Prepare the pinned runtime, verify its licenses and run offline inference. Build each platform separately. The Intel Mac engine needs CMake and Xcode command-line tools. Test the unpacked executable through TEST_PACKAGE in an isolated profile. Before release, review signing, notarization, branding, update origin, package hashes and backups. See [signed updates](UPDATES.md) for optional background checks and downloads. Legacy feeds use manual HTTPS requests. A newer same-origin download opens only on request. Retain the previous binary and a pre-migration backup.

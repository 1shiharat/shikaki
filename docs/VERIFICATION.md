# 検証できた範囲 / Verification

|範囲|再現する方法|限界|
|---|---|---|
|Claude Code・Codex・OpenCode|本物の Claude Code 2.1.354〜358、Codex 0.179.0、OpenCode 1.18.9 に短い依頼を送り、手で確認（2026 年 12 月）。許可と拒否、途中の停止、会話の再開、過去の会話の引き継ぎ、計画、サブエージェント|自動の試験は代役のプログラムで行う。OpenCode はモデル・モード・命令・会話の続きまで。ほかのエージェントと有料の API は代役だけ|
|個人利用|Node 24 で npm ci、npm test、node test/controls.ts と node test/studio.ts。専用の一時プロファイルで起動|macOS arm64 で確認。連携先の応答は模擬|
|Windows|[手順](WINDOWS.md)で x64、arm64 の順に NSIS を作り、内容と CPU を検査。x64 を Windows Server 2025 の実機で導入・操作・上書き・削除し、単体試験と画面の試験を流した（2027-01-02）|Windows 11 と arm64 の実機は未確認。CI は使っていない。署名なし|
|macOS の梱包と更新|`npm run pack -- --mac --arm64`、`npm run build && npm run rehearse`|梱包はアドホック署名と、Developer ID の署名・公証で確認。更新はアドホック署名どうしで確認|
|ほかの OS|Linux（x64）は CI で単体試験が合格。[配布手順](RELEASE.md)|Intel Mac と Linux の梱包・動作は未確認|
|モデル|test/engine.test.ts の模擬ダウンロードとファイル取込、試験データの破損時の拒否|実サービスや有償 API を使う試験は含まない|
|組織利用|[DB](DATABASES.md) と [窓口](HOSTING.md) の専用ローカル環境で契約・権限・復旧試験|通常の単体試験は接続先がない DB 試験を省略する。実際のホスティングと OAuth は未確認|
|性能|[計測条件](PERFORMANCE.md)|過去の計測値。全 OS の保証ではない|

## English

|Scope|What was done|Limits|
|---|---|---|
|Claude Code, Codex, OpenCode|Short requests to the real Claude Code 2.1.354–358, Codex 0.179.0 and OpenCode 1.18.9 by hand in December 2026: allowing and refusing, stopping midway, resuming, taking over past chats, plans, subagents|Automated tests use stand-ins. OpenCode was checked for models, modes, commands and continuing a chat. Every other agent and paid API was only tested against stand-ins.|
|macOS on Apple silicon|Unit tests and tests that drive the app. The notarized package was opened as a download would be, and driven by a selection of the same tests.|One Mac. Voice in the packaged app, a second Mac and a real phone are untested.|
|Updates|Packages signed for the test replaced each other, including damaged files and a version that does not start|Not yet from one published release to the next|
|Windows|The x64 installer was installed, used, replaced and removed on Windows Server 2025, and the unit and interface tests ran there (January 2027)|Windows 11 and arm64 have not been tried. Unsigned.|
|Intel Mac, Linux|The unit tests pass in CI on Linux (x64)|Packages and the app itself are untested|
|Team server|Contract, permission, isolation and recovery tests with local PostgreSQL and MySQL|No real hosting provider and no real company sign-in. MariaDB itself has not been run.|

Run `npm ci` and `npm test`, then `node test/controls.ts` and `node test/studio.ts` with a graphical session.

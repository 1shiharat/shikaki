# 設計 / Architecture

- Electron main owns OS dialogs, safeStorage, process lifetimes and SQLite. The sandboxed UI receives a narrow preload bridge. An isolated browser has no bridge. プロジェクトは選択時に実パスを登録し、以後 ID で参照する。描画側に任意コマンドや絶対パスの実行 API を渡さない。
- Local first. SQLite WAL holds threads, messages, queue, jobs and pending receipts. 起動時に中断した処理を識別する。スレッドごとに一実行、異なるスレッドは独立。履歴の窓とストリームの末尾を分ける。外部 CLI、検索など重い処理は描画から外す。
- Adapters normalize text, tools, plans, approvals and usage. CLI/ACP は子プロセス。TUI は PTY。API は明示選択のみ。添付・履歴は選んだプロバイダーの信頼境界に入る。予定は UTC で保存し、カレンダーだけ現地時刻で評価する。
- Plugins declare capabilities. No direct shell, DOM or database access. 宣言データを検査して承認後に有効化する。安全起動は拡張を無効にする。
- Optional sync uses device identity and idempotent event IDs. 集計は本文と分離し接続先単位で保留する。通常は HTTPS ゲートウェイ。Supabase では、トークンで用意した組織は公開鍵と端末の鍵で、Auth の組織はログインと端末の鍵で、関数 1 つだけを呼ぶ。入口は組織と招待ごとに分ける。集計は日ごとの表から読む。PostgreSQL 直結は単独管理者のみ。障害時にチャットを待たせない。

## 処理の流れ / Data flow

1. main/main.ts が BrowserWindow と studio.db を起動する。preload/preload.ts は request とイベント購読だけを公開する。main/main.ts で送信元、操作名、shared/ipc.ts の Zod スキーマを確認して各機能に委譲する。プレビュー用の別ウィンドウには preload がない。
2. プロジェクトの実パスとスレッドを分離する。main/sessions/runner.ts は SQLite の tasks をスレッド単位で直列化する。起動時に前回の実行中を中断扱いにし、未開始だけを再開する。追記を約90msにまとめ、途中は差分だけを送る。検索は読み取り専用ワーカー、サイドバーは仮想リストである。
3. main/agents/offline.ts は固定 GGUF をローカル実行ファイルへ渡す。プロンプトの一時ファイルは所有者のみが読める権限で作成し、終了時に削除する。配布パッケージの resources/runtime と開発時の runtime を使い分ける。生成時にライブラリ取得やサーバー起動はしない。
4. main/sessions/jobs.ts は次の期限の更新と投入を同一トランザクションに含める。予定・期限・試行番号で一意にする。main/organization/org.ts は送信前に利用方針を判定し、完了時に UUID と使用量を outbox に保存する。接続がない場合は記録・送信しない。
5. Node の server/index.ts は server/portable/driver.ts と PHP CLI を経由し、PHP の公開窓口と同じ hosting/private/Rpc.php で権限を判定する。組織はサーバー上の端末登録から決める。集計は本文を返さない。価格情報が欠けると費用は NULL にする。server/legacy は PostgreSQL の直結（単独の管理者向け）と Supabase（招待で複数人）が使う。
6. [組織のログイン](LOGIN.md)では、main/organization/login.ts が端末内に検証値を保持する。LoginFlow.php がブラウザとの往復を、OidcProvider.php が署名と会社を検査し、CompanyLogin.php が会員と端末を管理する。既存の device は権限を持つ会員、link は個別端末の鍵のハッシュからその会員への対応。必須化後の要求には現在の設定に合う有効な link が必要。

The main process validates requests before delegation. A per-thread queue batches streaming writes and recovers waiting work after a restart. Queued and scheduled runs share the same execution path. The offline engine starts a local process with a pinned model, a private temporary prompt file and offline mode. It does not start a web server. The optional organization client checks cached policy, records a receipt in a local outbox and delivers it asynchronously. Database authorization derives organization scope from device registration and login identity. Reports contain aggregates. Unknown prices remain null.

### 0.2 の境界 / Module boundaries

- renderer (React) → preload (Bridge) → main (sender, frame, URL, validate) → SQLite / server
- shared/ipc.ts で各操作のスキーマを定義し、入力 Request と検査後の Payload を導出する。server の SQL はビルド時に dist/server に複写する。
- TypeScript strict checks all five layers. Only compiled code enters the desktop package. The preload has no runtime import of the validation library.

### 画面の状態 / Interface state

|状態 / State|持ち主 / Owner|
|---|---|
|モードと全画面のページ|`renderer/shell/useShell.ts`|
|選択中の会話のスナップショット|`renderer/shell/useStudio.ts`|
|作業エリアのタブ・分割・幅|`renderer/workspace/model.ts`（純粋な変更）と `useArea.ts`（保存）|
|作業ツリーと変更数|`renderer/sidebar/useCheckouts.ts`、`main/git/status.ts`|

- `renderer/app.tsx` が 4 つをつなぐ。今は 1 つの関数に集まりすぎているので、機能を足す時は先に切り出す。`main/browser/pages.ts` と `renderer/workspace/area.tsx` も同じ。左の一覧・会話・作業エリアは互いを知らず、別の画面を開く時は `execute` の命令を通す。
- 重なる物は 3 種類。メニューと吹き出しは `popover`、確認と入力の窓は body 直下の `dialog`、通知は 1 か所。ブラウザは OS の面なので、重なる物が開いている間は写しに差し替える。
- 文言は `renderer/words.txt` の 1 行に 9 言語を並べる。`scripts/i18n.mjs` が抜けと未使用を止める。

### 開発画面 / Workspace

- 会話とディレクトリの検索はワーカーで行う。サイドバー、変更一覧、差分、ファイル木は画面付近の行だけを生成する。編集器は CodeMirror を使い、タブと編集中の内容は会話ごとのメモリに置く。下書き・表示設定・作業エリアの形はローカルストレージに置く。
- main/git/git.ts が Git の機械可読形式を読み、shared/review.ts が表示用の行を作る。部分ステージでは差分の版と選択対象を再確認してパッチを Git の標準入力に渡す。push・PR の作成・マージは本人が押した時だけ動く。
- main/git/worktrees.ts は元のフォルダの隣の `名前.worktrees` に作り、削除の前に失う物を調べ直す。
- main/git/turns.ts は依頼の前後の状態を `refs/shikaki/` に置く。索引・HEAD・stash・フックに触れない。戻す時は計画を見せ、後から変わったファイルがあれば知らせる。30 日か 60 件で消す。
- main/files/workspace.ts が会話とペインの組ごとに PTY を保持する。引用しても即時送信は行わない。
- ブラウザは main/browser にある。pages.ts が会話とページ番号の組ごとに OS の面を 1 つ持ち、置く・隠す・休ませる・戻すを受け持つ。profile.ts が保存する場所（外のサイトは共通、手元のページは会話ごと）と、読み込んでよい物、公開サイトから手元への通信の遮断を決める。sites.ts はサイトごとの許可と大きさ、downloads.ts は保存、asks.ts はページから本人への質問を持つ。住所の解釈は core/browser/address.ts の純粋な関数で、入力欄・IPC の検査・遮断が同じ物を使う。タブの並びは画面側（renderer/workspace/model.ts）が持ち、本体は番号だけを知る。
- 窓の外の見え方（メニュー、時計の横の印、全体のキー、スリープ防止、閉じる時の動き）は main/system/presence.ts にまとめる。main は訳を持たないので、画面が言葉とキーを `present` で渡す（shared/presence.ts の `systemWords`）。メニューから選ばれた物は `menu` で画面へ戻り、画面の命令と同じ所で動く。
- 小さな入力窓は mobile/quick.tsx。スマホの画面の部品と main/network/desk.ts の決まりをそのまま使い、間が HTTP ではなく preload/quick.ts になる。画像を添えられるのはこの窓だけ。
- 答えの一部への指摘は renderer/conversation/remarks.ts が会話ごとに持つ。答えの表示には手を入れず、CSS の Highlight で印を付ける。描き直された時は、空白を除いた文の一致で場所を探し直す。送る文の組み立ては core/text/remarks.ts。
- ファイルを外へ出すドラッグは main/files/dragOut.ts が OS に渡す。渡した後は OS の物なので、同じ窓に戻って来た時は renderer/shell/dragOut.ts が覚えている名前と照らして、会話のファイルとして受け取る。
- シークレットのページは pages.ts の `secret` で見分ける。置き場所は `secret-<回数>`（保存しない）で、最後の 1 枚を閉じると中身を消し、次は別の番号を使う。AI の側（agent.ts）は `of` と `find` の両方で受け取らない。画面の側は workspace/model.ts の `lasting` が、書き残す前に取り除く。
- ファイルの変化は main/files/follow.ts が会話のフォルダを 1 つだけ見張り、落ち着いてから `filesChanged` で知らせる。読み直してよいかは main（`renewPage`）が決める。画面の renderer/browser/follow.ts は、読み直しが自分で次の変化を起こす時に止める。
- 見た目の編集は、ページの中で動く renderer/looks/engine.ts が選択・移動・大きさ・文字・取り消しを持つ。`dist/looks.js` として別に作り、main/browser/looks.ts が、ページから触れない隔離した世界で動かす。結果は core/looks/edits.ts の形で受け取り、検査してから画面へ渡す。操作の帯（renderer/looks/dock.tsx）は、ページでもファイルでも同じ。編集中のページは AI が操作できず、読み直しも休止もしない。
- 作業エリアの状態は renderer/workspace/model.ts の純粋な関数だけが変える。まとまりはタブの印（`cluster`）と一覧（`clusters`）で持ち、`normalize` が、1 つの画面の中で隣り合うことを毎回保証する。配置（layouts.ts）は同じ形を、会話に属する物を除いて残す。戻す時は、同じ端末とページを使い回し、足りない分だけ新しく作る。
- ファイルの種類（文字・画像・Office・PDF）は renderer/files/documents.ts が決める。直せるのは文字だけで、ほかは元が変わると読み直す。Office は知識の資料と同じ読み取り（main/knowledge/load.ts）を使い、core/text/parts.ts が見出し・表・シート・スライドに分け直す。PDF は papers.ts の、HTML とは別の場所で Chromium の表示器が見せる。CSV は core/text/csv.ts が元の書き方ごと持ち、変えたセルだけを書く。
- HTML のファイルは main/files/papers.ts が、専用の場所の `shikaki-paper:` で開く。画面側の source.ts が、元の文の要素に目印を付けて渡し、戻った変更を目印の場所の範囲だけに書き込む。全体を組み立て直さないので、触れていない行は 1 文字も変わらない。
- キャンバスは `.canvas` のファイルそのもの。読む・書く・統合・並べる・直すは core/canvas の純粋な関数で、DB も新しいタブの種類も持たない。画面側の renderer/canvas/store.ts が、取り消しと見ている場所をタブの外で持ち、0.8 秒後に書く。書く前に外で変わっていれば、読み直して項目ごとに三者で合わせる。取り消しも同じ統合で行うので、AI が間に直した所は残る。gestures.ts は手の動きを一時の状態として持ち、離した時に 1 回だけキャンバスを変える。
- 履歴・ブックマーク・サイトの印は main/browser/library.ts が、会話の DB とは別の `browser.db` に持つ。会話の写しや診断、組織への送信に混ざらないようにするため。候補の並べ方と、残してよい住所・検索サイトへ送ってよい言葉の判定は core/browser/suggest.ts、ブックマークの読み書きは core/browser/branch.ts の純粋な関数。パスワードは vault.ts が暗号化した 1 ファイルに持ち、signing.ts がページとの受け渡し（うまくいったかの判断、候補、入力）、choices.ts がページの上に出す候補の一覧、logins.ts が画面からの操作を受け持つ。ページの中の見張りは preload/page.ts で、AI 用の場所には入れない。手元のページは AI と場所を共有するので、AI のページからの知らせは本体が受け取らない。bring.ts はほかのブラウザのファイルを一時フォルダに写して読み、必ず消す。鍵の掛かった物（パスワードと Cookie）は chest.ts が、OS から受け取った鍵で開ける。
- AI の道具は 2 つに分かれる。worker 側の main/browser/tools.ts が、道具の形・同意・確認・AI へ返す文を持ち、main 側の agent.ts が、AI のページだけを動かす。間は `shared/browser.ts` の `PageWork` だけを通る。hand.ts は CDP での押す・打つ、world.ts はページの中の隔離した世界で動く読み取り、core/browser/consent.ts は「聞くべき操作か」の純粋な関数。操作のたびに今の origin を渡し、同意した時と違えば main 側が断る。道具の組は main/agents/toolbox.ts が版付きで作る。Codex は会話の途中で道具を変えられないので、始めた時の版を会話ごとに覚える。
- 組織宛の通信は main/organization/org.ts で直列化する。接続の世代番号により切断前の応答を破棄する。処理待ちの本文は送信時点にも共有の可否を確認する。

### 文章だけを頼む / Text without tools

main/agents/words.ts は、おまかせの返信と仕事の引き継ぎの下書きに使う。Claude Code には道具・MCP・設定・前の会話を渡さず、空の一時フォルダで動かす。届いた連絡や会話はデータとして渡し、中の指示に従わないよう書く。道具が無いので、混ざった指示があっても読み書きや送信は起きない。方針の判定と利用の記録は通常の実行と同じ所を通り、本文は記録しない。

`words.ts` asks an agent for text only. No tools, no MCP servers, no project files and no saved session are available to it, so instructions hidden in a message cannot read, write or send anything. The organization policy still applies and usage is recorded without the text.

### 会話を CLI の画面で続ける / The agent's own screen

main/sessions/ownScreen.ts。1 つの会話の記録に書くプロセスは、いつも 1 つにする。先に印（settings の `own:<会話>`）を立てて依頼を待たせ、常駐のプロセスを終わらせ、CLI を PTY（pane 64）で始め、それから画面を出す。終わり方が何でも、PTY の終了という 1 つの出口から戻る。main/agents/records.ts が AI の記録ファイルから、開いた時の最後の時刻より後の発言だけを読み、1 つの transaction で会話へ入れる。アプリごと終わった時は印が残り、次の起動で同じ手順を通す。端末の出力は会話として読まない。作業中かどうかは CLI の付ける題名で見分ける。

Only one process ever writes to the record of a conversation. The mark is set first, requests wait, the resident process ends, and the CLI begins in a PTY. Whatever ends it, its exit is the only way back: what was said since is read from the agent's own record, never from the screen, and joins the chat in one transaction. The mark survives a crash, and the next start finishes the same steps.

### 送る前の判定 / Gate

main/organization/gate.ts の 1 つの関数が、実行の直前の判定と、入力欄に出す理由の両方を作る。画面だけの判定を持たないので、送れると見えて失敗することが無い。

The renderer has four owners of state and one command channel between them. Menus and tips use popovers, windows use dialogs mounted on the body, and the native browser view is replaced by a snapshot while something overlaps it. The tree, status list, session list and diff use virtual scrolling. Snapshots before and after a request live in private refs and never touch the index, HEAD or hooks. The same gate decides whether a run may start and what the composer explains.

## 0.3 の実行境界 / Worker boundary

Electron の main は送信元と入力を検査し、ウィンドウ、プレビュー、権限、保管庫、ダイアログと通知を担当する。SQLite、ファイル、Git、プロセス、PTY、予定、組織同期は backend ワーカーで実行する。鍵の暗号化と復号は専用 MessagePort で依頼し、待つのはワーカー側だけ。スリープ復帰で予定を再評価する。

The Electron event loop never runs application database or synchronous filesystem operations. A service worker owns the queue, store and process handles. Only privileged UI operations return to Electron through a private channel.

studio.db.rescue に会話、下書き、設定、予定と再送待ちの複製を保持する。主DBと同じ保護と削除が必要。破損時は原本を .damaged-時刻 に退避し、予定を停止、待機中を中断して復元する。単一端末の復旧用で、独立したバックアップは別途必要。The recovery copy and quarantined databases require the same access controls as the primary file.

## 仕事と組織 / Work and organizations

- Pure decisions live in core. Shared wire schemas can depend on core. Renderer and preload consume the contracts. Electron owns the keyring. Its service worker owns SQLite, command dispatch and provider I/O. main/backend.ts binds the feature handlers. scripts/lint.mjs checks edges.
- renderer/shell/useStudio.ts serializes visible refreshes by generation. The worker serializes operations per organization. On switch it discards responses from the previous membership. Cancellation never implies that a remote write failed. Keep an uncertain delivery pending for manual reconciliation. Retry reads and idempotent event IDs only.
- HTTPS gateways use the same PHP actions and tenant storage. A scoped transaction holds the organization lock for each change. Keep raw SQL inside hosting/private/Storage.php and operation rules close to each domain. Schema, public API and desktop release versions evolve independently.

- ボットの記憶の変更は main/knowledge/store.ts の `put` を通り、1 回分をまとめて `memory_log` に残す。取り消しは、今の内容が変更の直後と同じ時だけ行う。整理は見回りと同じ時計（main/sessions/jobs.ts）で動き、道具は `tidy_memory` の 1 つだけ。変えてよいかは core/bots/tidy.ts が全部を先に確かめる。
- 頼まれごとの先送りは状態ではなく時刻（`bot_items.until`）で持つ。main/bots/items.ts の `wake` が時刻の過ぎた物を元の場所へ戻す。
- ボットを渡すファイルの形は shared/botFile.ts が決める。版番号を持ち、知らない項目があれば読まない。

画面の購読と保存は用途ごとに分離し、方針や証拠の判定を入出力から切り離す。失敗した更新は再取得し、送信結果が不明なまま書き込みを繰り返さない。公開形式は [契約](CONTRACTS.md) を参照。

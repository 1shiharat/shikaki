# 安全設計と検証 / Security model

信頼するのは OS、配布バイナリ、管理者が選んだサービス、利用者が選んだ開発環境です。未知のリポジトリを開いてコマンドや Git フックを動かす前に内容を確認してください。Electron の隔離は端末や外部 CLI の権限を縮小しません。

Trust the OS, installed application and explicitly chosen development tools. Review a repository, Git hooks and agent settings before execution. The renderer sandbox does not constrain shells or external CLIs.

|脅威 / Threat|対策 / Control|検査 / Test|
|---|---|---|
|描画側でのコード実行 / Renderer execution|CSP、contextIsolation、sandbox、Node 無効、HTML を解釈しないテキスト表示|test/desktop.ts checks require and invalid IPC|
|不正 IPC / Forged requests|送信元の WebContents・メインフレーム・URL、操作名と厳密な型を確認|test/desktop.ts unknown commands, extra arguments|
|リンク・外部ページ / Navigation|子ウィンドウ拒否、別 partition、ループバック限定プレビュー、権限拒否、更新は同一オリジンの HTTPS|test/workspace.test.ts and test/desktop.ts|
|パス脱出 / Path traversal|実パス比較、絶対・親・Git 管理パス拒否、編集競合とリンクの確認|test/workspace.test.ts traversal and symlinks|
|悪意ある拡張 / Plugins|厳格な JSON、承認、固定操作、制限付きワーカー、安全起動|test/jobs.test.ts and test/desktop.ts|
|秘密の混入 / Leaks|OS safeStorage、平文バックエンド拒否、鍵を UI に返さない、配布物の限定|scripts/scan.mjs and npm audit|
|なりすまし / Impersonation|発行元、RS256 署名、aud、期限、nonce、会社を検査。メールで統合しない。設定には所有者の試験成功が必要|test/hosting/provider.php, test/hosting/login.ts|
|別端末への誘導 / Sign-in interception|一度限りの state とブラウザ Cookie、S256、127.0.0.1 のランダムな待受とパス、確認後の POST、60秒の引換券と端末内の検証値|test/hosting/login.ts, test/hosting/signin.ts|
|障害・混雑 / Availability|接続元の枠を本人確認より先に確保。503 と拒否を区別し、確認できない状態の実行を24時間までに制限|test/limits.test.ts, test/org.test.ts, test/hosting/limits.php, test/hosting/grants.ts|
|所有者の交代 / Ownership|所有者が後任を再確認、失ったときはサーバー上で旧所有者を停止して使い切りコードを発行。会員復帰で旧鍵を復活させず、過去の発行元の識別子は元の会員に予約|test/hosting/login.ts, test/hosting/signin.ts|
|旧鍵・退職 / Stale access|必須化前の鍵と招待だけの参加を拒否。期限を RPC と配布物で照合。停止は全端末、復旧はローカルで1時間だけ所有者設定を許可し監査|test/hosting/login.ts|
|組織の無断作成 / Unauthorized tenants|運用コード未設定または不一致なら作成拒否。PHP 初期所有者の受取は一度だけ|test/hosting/contract.ts, test/hosting/login.ts|
|組織間漏えい / Tenant access|端末鍵ハッシュ、JWT 主体、RLS、権限、招待と失効|test/postgres.test.ts|
|過剰送信 / Excess collection|送信項目を限定、本文は両側の同意、接続解除でキュー削除|test/org.test.ts and test/postgres.test.ts|
|重複・停止 / Replay or outage|DB 一意キー、再送、実行単位の直列化、リトライ制限|test/org.test.ts, test/jobs.test.ts and test/profiles.test.ts|
|予期しないツール実行 / Tool calls|ACP 選択肢を表示、MCP 呼び出し前に確認、未実装 RPC 拒否|test/wire.test.ts and test/adapters.test.ts|
|範囲外のステージ / Stale patch|ファイル名のリテラル指定、差分の再取得と版検査|test/git.test.ts checks stale indices and conflicts|
|ファイルの誤削除 / Unexpected removal|保存済みテキストの照合、ゴミ箱利用、復元時は既存ファイルを置換しない|test/workspace.test.ts substitutes trash and checks collisions|
|誤った PR 宛ての投稿 / Wrong review target|番号と先頭のコミットを固定し、送る直前に比べ直す。違えば送らない。行への指摘は宛先を見せて確認してから 1 件のレビューにする。自動 push なし|test/reviews.test.ts, test/merge.ts, test/scenes.ts pr (mock executable)|
|変更の中身を文の下書きへ / Drafting from a change|押した時だけ、その会話の AI に道具なしで渡す。鍵に見える行、`.env`、ロックファイルの中身を除き、長さを切る。中身はデータとして扱わせ、答えは欄に入るだけ|test/gitWords.test.ts, test/merge.ts|
|道具のサーバーの鍵 / Keys of tool servers|コマンド・住所・値をまとめて OS の鍵の保管庫で暗号化し、画面へは名前だけを返す。CLI の引数にも載せず、標準入力で渡す。別の宛先や別のプログラムへ変えた時は、前の値を引き継がない。住所に合言葉がある物と、外への http は断る|test/given.test.ts, test/servers.test.ts, test/tools.ts|
|競合を残した確定 / Staging a conflict|競合の印が残るファイルのステージを、画面とその裏の両方で断る|test/gitWords.test.ts, test/merge.ts|
|別接続先への鍵の引継ぎ / Credential reuse|URL 変更時に古い鍵を破棄|test/dashboard.ts verifies using an in-memory vault|
|古い方針 / Outdated policy|組織への要求順と世代を確認|test/org.test.ts checks concurrent report and policy requests|
|誤った返信先 / Wrong recipient|宛先は接続か元のメールから決定。確認を口座・原稿・元の連絡に固定し、編集・取消・タイムアウトで無効化|test/integrations.test.ts, test/mail.test.ts, test/inbox.test.ts, test/studio.ts|
|受信文による操作 / Untrusted messages|AIは明示操作で選んだ1通だけ。道具を渡さず、許可した接続先からの再転送を拒否。固定文の自動返信は本人が指定した条件と件数だけ|test/inbox.test.ts, test/studio.ts|
|古い認可の利用 / Stale grants|端末でstateとPKCEを検査し、組織では交換済み・解除済みの認可を失効。公開情報と保管する秘密を分離|test/integrations.test.ts, test/hosting/identity.php, test/hosting/contract.ts|
|担当外の処理 / Unauthorized assignment|部門・担当者と更新版を検査し、範囲外への移動と元担当者による完了を拒否|test/hosting/contract.ts|
|サイトから手元への侵入 / Sites reaching this computer|公開サイトの画像・通信・枠・ワーカーから、この PC と社内網の住所への要求を止める。ページ全体の移動だけは許す（開発中アプリへのログインの戻りのため）。ファイル・独自の仕組みの住所は読み込まない|test/preview.test.ts, test/web.ts|
|サイトの勝手な操作 / Pages acting alone|窓は本人の操作から 5 秒以内だけ。カメラなどは聞くまで使えず、質問は焦点を奪わない。3 回退けられたページは、タブを開き直すまで聞けない。名前とパスワードを求められるのは、そのページ自身だけ|test/web.ts|
|ログインの混ざり / Mixed sign-ins|外のサイト・AI・会話ごとの手元のページで保存場所を分ける。アプリの機能はページに渡さない|test/preview.test.ts, test/web.ts, test/desktop.ts|
|AI に読ませた文による操作 / Pages that instruct an agent|サイトの文は印で囲み、指示ではないと伝える。それでも従った時に備え、サイトごとの同意と、送信・秘密・ファイルの前の確認を、AI ではなくアプリが行う。確認した物と違うページ・ボタンになっていたら押さない。連絡やレビューなど外の文で始まる実行には、道具を渡さない|test/consent.test.ts, test/lends.test.ts, test/hand.ts|
|AI による本人のログインの利用 / Agents using sign-ins|AI のページは別の保存場所を使い、本人のタブには触れない。手元のページ（localhost）だけは共有し、そこからログインなどで外のサイトへ移ったら、戻るまで AI には渡さない。渡せるファイルはプロジェクトの中だけ（リンクの先も確かめる）。ダウンロードは本人が残すまで捨てられる|test/lends.test.ts, test/hand.ts|
|ファイルを外で開く / Opening files outside|フォルダの中の実際の場所だけを OS に渡す。開くと動くことのある物（アプリ、スクリプト、住所のファイル、拡張子の無い実行ファイル）は、ダウンロードした物も含めて、本人が確かめるまで開かない。Mac ではダウンロードした物に印を付け、初めて開く時に macOS が確かめる。別の名前での保存先は、OS の窓で本人が選んだ所だけ|test/files.ts, test/programs.test.ts|
|PDF からの読み出し / PDF files shown here|Chromium の表示器を、HTML とも別の保存しない場所で動かす。届くのはその PDF と表示器の部品だけで、ほかの住所への要求は全部断る。許可・窓は無し。リンクは、本人がその中を押した時だけ、アプリのブラウザで開く|test/files.ts|
|見た目で開いた HTML からの読み出し / HTML files shown as they look|保存しない専用の場所と、そこだけの仕組みの住所（`shikaki-paper:`）で開く。配るのはフォルダの中の CSS・JS・画像・書体だけで、隠しファイル・`.git`・外を指すリンク・ほかの形式は断る。CSP で通信・枠・ワーカー・フォームを止め、この PC と社内網への要求も断る。移動・窓・ダウンロード・許可は無し。アプリの機能は渡さない|test/shaped.ts, test/looks.test.ts|
|キャンバスの上書き / Canvas files|直前に読んだ中身と比べ、違えば項目ごとに合わせてから書く。読めない中身は書き換えない。画像は中身の印と 8 MB までを確かめ、キャンバスの隣の `images` だけに新しく作る。フォルダの外へ向くリンクは断る。リンクのカードはページを読み込まず、押した時だけ開く|test/drawn.ts, test/canvas.test.ts|
|URL からの複製 / Cloning an address|https と ssh の住所だけを受け、オプションに見える住所、ほかの方式、合言葉入りの住所は断る。Git に許す通信も https と ssh に絞り、端末での入力は求めない。取り消しと失敗では作りかけを消す。複製した物は信頼するまで何も動かさない|test/tidy.test.ts, test/lists.ts|
|会話の削除 / Deleting a conversation|消える物を示して確認する。作業中の会話は残す。番号は使い回さず、古い窓やスマホから別の会話に届くことを防ぐ|test/tidy.test.ts|

## 制限 / Limits

- SQLite と会話、端末に渡した内容、書き出したファイルは利用者の OS アカウントで保護されます。端末暗号化とアクセス制限を使い、指示や CLI 引数に鍵を入力しないでください。OS 保管庫を利用できない環境で鍵の保存は失敗します。
- 悪意のある同一ユーザーが同時にディレクトリを差し替える場合まで実パス比較で完全に防げる保証はありません。内蔵ブラウザは Chromium の砂場の中で動きますが、普段のブラウザのような危険なサイトの警告はありません。同じ家庭や会社の網にある機器への通信は、名前の解決の後では判定しないので、外の名前を手元の住所に向ける手口（DNS rebinding）はサーバー側の Host の検査で防いでください。
- ブラウザの履歴とブックマークは、暗号化せずにこの PC の `browser.db` に置きます。ディスクの暗号化で守ってください。鍵や一度きりの札が入った住所は残しませんが、名前から判断するので、独自の書き方の鍵は見分けられません。Browsing history and bookmarks are kept unencrypted on this computer. Addresses with keys or one-time codes are left out, judged by the names of their parts.
- ブラウザのパスワードは、OS の鍵（Mac のキーチェーン、Windows の DPAPI、Linux の Secret Service）で暗号化した 1 つのファイルに置きます。同じ利用者として動くほかのプログラムからは、完全には守れません。画面（renderer）へはサイトと名前だけを渡し、値は本人の確認の後だけ渡します。ページの側の見張り（`preload/page.ts`）は、ページから触れない世界で動き、一番上のページだけに入ります。入力は、本人が選んだ後に住所をもう一度確かめてから行います。サイトのプログラム自体が改ざんされている場合、入力した値は守れません。https でないサイト（localhost を除く）では、保存も入力もしません。Site passwords are kept in one file locked with the key of the system. The window gets names only, and a value after the system has made sure who asks. They are typed into the top page of exactly the same site, after the person chose one and the address was checked again. Pages of agents take no part in it.
- ほかのブラウザからパスワードとログインを写せるのは Mac だけです。本人が始めた時に、OS の窓が鍵を渡してよいかを聞きます。写しは一時フォルダで読んで消し、ログインは選んだサイトの分だけを入れ、残りは忘れます。OS の窓で「常に許可」を選ぶと、同じ道具（`/usr/bin/security`）を使うほかのプログラムも、その鍵を聞かれずに読めるようになります。選んでしまった時は、「キーチェーンアクセス」でその項目の「アクセス制御」から外してください。Windows の守りは回避しません。Passwords and sign-ins of another browser are read on a Mac only, once, after the system has asked the person. Choosing “Always Allow” there lets every program that uses the same tool read that key, so do not choose it.
- 手元のページ（localhost）のログインは、同じ会話の中であなたのタブと AI のページが共有します。AI が開発中のアプリを、あなたがログインした状態で確かめるためです。外のサイトのログインは分けています。Sign-ins to local pages are shared between your tabs and the agent’s in one conversation; those of outside sites are not.
- 小さな入力窓は、大きな窓の口（`request`）を使えません。別の口（`quick`）だけを持ち、通るのは、組にしたスマホと同じ依頼（会話を始める・送る・止める・許可に答える・読む）と、しまう・大きな窓で開く・撮る・コピー・https のリンクを開く、だけです。端末・ファイルの書き換え・許可の段の変更はできません。画像は形式と大きさを検査します（test/outside.ts）。The small window has a way of its own, on which nothing passes but what a paired phone may ask as well.
- 画面の撮影は、本人がその場で範囲を選んだ時だけです。OS の道具を使い、撮った物は一時フォルダから読んですぐ消します。自動で撮ることも、AI が頼むこともできません。
- どのアプリからでも効くキーは、本人が決めるまで登録しません。修飾キーの無いキーは受け付けません。
- ほかのアプリへのドラッグでは、画面が渡すのはフォルダの中の名前か、ダウンロードの番号だけです。本当の場所は main が決め、会話のフォルダの外と `.git` の中は断ります（test/chosen.ts）。Files that are dragged out are named by the window and located by the main process, never outside the folder of the conversation.
- 次の一言の候補は既定で切です。入れると、最後の依頼と答えの終わり（合わせて 4,000 字ほど）を、その会話と同じ AI に、道具なしで送ります。組織の方針で許されていないモデルには送りません。返った案が命令や秘密に見える時は出しません。
- シークレットのタブは、メモリの中だけの置き場所で動きます。履歴・印・許可・拡大・パスワード・ダウンロードの記録・タブの並びには書きません。閉じて再起動した後のデータの場所を全部調べ、見本の住所と題名が 1 つも無いことを試験しています（test/secret.ts）。OS のメモリの退避、名前の解決の記録、会社の網、訪れたサイトには及びません。Secret tabs live in memory only. The system's own swap, name lookups, the network and the sites themselves are out of their reach.
- ページのエラーは、本人用の入れ物に分けて持ちます。外のサイトのエラーが、AI の道具から読めることはありません。エラーとページの文は、本人が入れた時だけ入力欄に入ります。中身はページが決めるので、送る前に見てください。
- AI のブラウザで、押すと何が起きるかはボタンの文字（9 言語）とフォームの形から判断します。絵だけのボタンや、別の言葉の下に隠した送信は見分けられません。「全て許可」の会話では、送信・秘密・ファイルも聞かずに進みます。手元のページ（localhost）は作業の一部とみなし、聞きません。開発中のアプリから本物の外部サービスへ送る操作も、そこに含まれます。
- The browser of an agent judges a button by its words, in nine languages, and by its form. A button that is only a picture, or one that says something else than it does, is not recognised. In chats where everything is allowed nothing is asked about. Pages of this computer count as part of the work and are not asked about either, also when they pass something on to a real service.
- 見た目で開いた HTML のスクリプトは動きます。止めると、本来の見た目にならないファイルが多いためです。外の https の画像・CSS・書体・スクリプトも読み込みます。通信の口は閉じていますが、画像の住所に文字を載せて外へ出す手口は止められません。読めるのは、その HTML と、同じフォルダの CSS・JS・画像までです。信頼できない HTML は、コードの表示で中身を見てから開いてください。Scripts of an HTML file run when it is shown as it looks. They cannot fetch, but the address of a remote picture can carry out what the page itself, its styles and its scripts contain.
- ページの見た目の編集は、開いているページの表示だけを変えます。サーバーやファイルには書きません。入力欄に入る依頼文では、住所の「?」と「#」から後ろを除き、鍵や合言葉に見える所を伏せます。形で判断するので、独自の書き方の物は見分けられません。Shaping a page changes only what is on screen; the request leaves out queries and masks what looks like a key.
- 依存の更新時に npm audit、ライセンス生成、固定ダイジェスト、再梱包と実行を確認します。機密を含む再現手順は公開の場所に書かないでください。
- Protect local history and exports with disk encryption and file permissions. Do not pass credentials through prompts or CLI arguments. Key persistence fails without OS-backed encryption. Path checks assume a trusted filesystem without concurrent malicious renames. The built-in browser is sandboxed but has no warnings about dangerous sites. Requests are judged by name, so development servers should check the Host header against DNS rebinding.
- Review dependency audits, generated notices and pinned digests each release. Keep sensitive reproduction steps private.

- 入力途中の本文はローカルストレージ、実行待ちの指示や添付はローカル DB、編集中のタブとファイル復元用の直近データはメモリに残ります。開発サーバーの検出は同じ会話の端末出力から候補だけを表示します。選択するまで接続しません。スクリーンショット、選択範囲、差分、ファイルの内容は送信前に確認してください。
- Draft text persists locally. The queue can retain attachments until processing. Editor buffers and file undo data live in memory. Port discovery opens local TCP connections. Review screenshots, excerpts and diffs before sending. The organization policy covers agent requests made by this application. It cannot govern commands typed into a shell.

## 復旧とスマホ接続 / Recovery and phone access

- 会話・下書き・予定を含むSQLiteの復旧用コピーと、破損時に隔離したファイルも元のDBと同じ扱いで管理・消去してください。再読み込み時には編集中のデータを一時的にセッションストレージに保存します。
- スマホ連携は初期値オフ。信頼できる同じネットワークでのみ起動し、画面の証明書指紋を照合してから使います。QRは90秒・1回限りです。登録端末は会話の閲覧・送信・停止、許可への応答、信頼済みのフォルダでの新しい会話ができるため、不要になったら取り消します。許可の段を上げる、フォルダを信頼する、設定やファイルを開く口は端末側に用意していません（`shared/phone.ts` が受け付ける全部です）。鍵はブラウザのタブとアプリのメモリ内に限定。停止すると全件失効します。test/lan.test.ts・test/desk.test.ts・test/mobile.ts で別オリジン・再利用・失効・できない操作・ブラウザ操作を検査します。

Protect rescue and quarantined files like the original database. Reload may hold unsaved buffers in session storage. Phone access is disabled by default. On a trusted LAN compare the TLS fingerprint, protect the one-use QR code and revoke devices after use. Paired clients can read, send, stop, decide permissions and begin conversations in trusted folders. They cannot raise access, trust folders, or open settings and files: `shared/phone.ts` lists everything they may ask for. Stopping the listener invalidates every client.

## 同意を完了する端末

組織の連携は同じ PC のブラウザで行う。組織窓口は同意時にはトークンを取得しない。暗号化した認可コードと引換券のハッシュを保管し、ブラウザに依頼者・組織・対象サービスと要求権限を示す。本人がボタンを押した時だけ、この PC の 127.0.0.1 へ POST 本文で渡す。待受がなくても引換券は URL に入らない。開始した端末の資格情報・組織・接続・現在の権限と登録・60 秒の期限が一致した時だけ交換する。手入力は既定で無効。運用者が有効にした場合も自分で始めた操作だけ確認し、ブラウザの番号を自分のアプリに入れる。番号も転送先 URL も共有しない。更新前の組織 OAuth は再接続が必要。提供元の既存の許可を確認し、不要なものは取り消す。

[組織ログイン](LOGIN.md) は外部連携と別の経路。更新用トークンは保存しない。会社で新しい認証が止まった後の最長時間は既定7日、変更時は1〜30日。招待だけの端末にこの上限はない。発行元での停止の反映待ちと取得済みファイルの回収は対象外。実サービスは未確認。

Required sign-in expires within the configured interval after the issuer stops authenticating the user. The default is seven days, with a maximum of thirty. Invite-only access has no equivalent guarantee. See [controls and recovery](LOGIN.md).

個人用では提供元が同じ PC の待受に直接戻す。OIDC の参加番号も既定で無効。運用者が許可し、ログインしたブラウザで本人が組織と権限を確認して初めて発行する。招待と参加コードは知っている人が一度使えるので、対象の本人だけに渡し、ログにリクエストのクエリや本文、応答ヘッダーを残さない。

## CLI の実行範囲

会話ごと・AI ごとに「読み取りのみ」「フォルダ内を編集」「全て許可」の 3 段から選ぶ。新しい会話は「フォルダ内を編集」で始まる。方針（read・review）が効いている場所と、この仕組みより前からある会話は「読み取りのみ」で始まる。予定実行と練習は、選んだ段に関係なく読み取りのみで動く。

- [Codex](https://developers.openai.com/codex/cli/reference/) は sandbox を read-only・workspace-write・danger-full-access に対応させる。公式の app-server とつなぎ、「フォルダ内を編集」では、sandbox の外へ出るコマンド・変更・通信を 1 件ずつカードで聞く（承認は on-request、確認する相手は本人に固定）。「この会話では今後も許可」は同じ文字列のコマンドだけに効き、Codex の規則ファイルへは書かない。「読み取りのみ」と「全て許可」では聞くことが無いので never。本人の設定にある作業フォルダ・通信の許可はそのまま効く。組織がプラグインを禁じている時は、設定済みの MCP を切って始める。予定実行は codex exec の読み取り専用で動く。
- [Claude Code](https://code.claude.com/docs/en/cli-reference) の「読み取りのみ」は plan・restricted・Read と Glob と Grep の許可リストを併用し、外部 MCP とスラッシュ命令を無効にする。「フォルダ内を編集」は acceptEdits で動き、コマンド・MCP・スキル・Web・サブエージェントを使える。本人の Claude Code の設定（MCP、フック、許可の規則）も読み込む。許可が要るかどうかは Claude Code が決め、要るものを 1 件ずつカードで聞く。フォルダ内のファイル操作など、Claude Code が安全とみなすものは聞かずに進む。カードの「この会話では今後も許可」は、その会話だけに残り、プロジェクトの設定ファイルへは書かない。取り消しは許可のメニューから行う。
- 「全て許可」は確認をやめる段（Claude Code は bypassPermissions）。この PC の全てを変えられるため、方針の read と review では起動しない。組織やフォルダの方針 `"full": false` でも禁止できる。作業中に選ぶと、待っている許可も通る。計画の承認と質問だけは残る。組織がプラグインを禁じている時は、どの段でも接続済みの MCP を読み込まない。
- ゴールと、時刻で動く予定は、本人が見ていない間も続く。AI が自分で始める回ごとに、会話の許可の段と組織・フォルダの方針を通す（Claude Code のゴールは、続いている間を 1 つの答えとして扱う）。許可が要る操作は「返事待ち」で止まり、勝手には進まない。「全て許可」にした会話では止まらないので、上限を付けるか、終わりを確かめられるゴールにする。
- 会話を CLI の画面で続ける時は、会話の許可の段・モデル・「この会話では今後も許可」を起動の引数で渡し、方針の判定を先に通す（read・review の方針では「読み取りのみ」で始まるか、開けない）。その先の許可は CLI が画面で聞くので、「読み取りのみ」は CLI の中で本人が変えられる。このため、開く前に確かめる。組織がプラグインを禁じている時は、Claude Code は設定済みの MCP を外して始め、外す方法の無い Codex は開かない。鍵の要る道具のサーバーは、Claude Code には本人だけが読めるファイル（0600、終わると消す）で渡し、引数にしか書けない Codex には渡さない。高速課金は起動の引数で必ず切る。
- 端末の出力は、本人が「残す」を入れた時だけ、終わりの 500 行を OS の鍵の保管庫で暗号化して、この PC の DB に置く。7 日、会話ごとに 10 件まで。会話を消した時と、設定を切った時に消える。画面に出た鍵なども含まれる。組織へも AI へも自動では送らない。
- 端末の中のプログラムが出す通知の文は、180 字で切り、制御文字を除いて、文字としてだけ見せる。
- 道具のサーバーは、本人がつないだ物だけを渡す。`~/.claude.json`・`~/.codex/config.toml`・フォルダの `.mcp.json` は、「取り込む」を開いた時に読むだけで、書き換えない。フォルダの `.mcp.json` がフォルダの外を指すリンクなら読まない。渡したサーバーは、この PC で本人の権限で動くか、本人の鍵を持って外へつなぐ。「読み取りのみ」、予定実行、組織がプラグインを禁じている時は渡さない。
- 「新しい版を確認」は、押した時だけ npm の公開情報（registry.npmjs.org）へ、パッケージの名前だけを尋ねる。更新は、入れた時と同じ方法（自身の更新、npm、Homebrew）の決まったコマンドだけを、見せて確かめてから動かす。
- Shikaki の更新で止まった会話は、新しい版の起動後 1 時間以内なら、その会話の許可の段のまま、自分から続きを始める。その間に誰かが発言した会話と、版が変わらなかった時は始めない。
- 「チームで進める」は Claude Code の端末を開く。端末の中は Shikaki の許可カードと方針の外なので、始める前に毎回確かめる。フォルダの方針が端末での利用を禁じていれば開かない。
- ACP の AI が名乗るモードには、確認を省く物がある。選ぶのは本人で、選んだ物を入力欄に出し続ける。
- 指示と応答を組織と共有している間は、左下の組織の名前の下に「指示と応答を共有」と出る。組織の方針で認められ、かつ本人が入れた時だけ始まり、本人がいつでも切れる。組織のサーバーが受け取らなかった記録の数は、組織の「概要」に出る。
- 「過去の会話を引き継ぐ」は、この PC の `~/.claude/projects` と `~/.codex/sessions`・`archived_sessions`（環境変数で変えていればその場所）を、画面を開いた時だけ読む。書き込まない。題名・フォルダ・発言は PC の中に残り、組織へ送らない。引き継いだ発言は Shikaki の DB に複製されるので、元の記録を消しても残る。
- フォルダの指示・資料・記憶は、この PC の Shikaki の DB にだけ保存し、組織へ送らない。AI へは、使う時に依頼と一緒に渡す。どの AI の提供元にも、そのフォルダで使った時に渡ることになる。会話の発言、履歴、組織への記録には混ぜない。
- 記憶の候補を探す時は、その会話と同じ提供元にだけ、会話の新しい部分（16,000 字まで）を送る。道具もファイルも使わせない。組織の方針の検査と使用量の記録は、普通の依頼と同じに通す。鍵やパスワードに見える文は捨てる。設定で止められる。
- ボットの役割・記憶・顔は、この PC の Shikaki の DB にだけ保存し、組織へ送らない。役割と記憶は、そのボットが使う AI の提供元に、会話の始めに渡る。ボットの道具（覚える・忘れる・役割を書く）は、そのボットの分だけを変えられる。ファイルにもほかのボットにも届かない。許可の段は普通の会話と同じで、「読み取りのみ」でもこの 3 つは使える。
- ボットの記憶の変更は、前と後の文をこの PC の DB に 30 日残す。取り消しのための物で、消した記憶の文もその間は残る。ボットを削除すると一緒に消える。
- 記憶の整理は、そのボットが覚えていることを、そのボットの AI の提供元に渡して行う。使える道具は記憶を整理する 1 つだけで、ファイルにも外にも届かない。本人が書いた記憶と、本人の「あなたについて」の記憶は変えられない。鍵やパスワードに見える文は断る。
- ボットに選んだスキルは、名前と説明がそのボットの AI の提供元に渡る。ライブラリの物は、ボットが読んだ時に本文も渡る。選ぶことは許可ではなく、できることは増えない。
- ボットを書き出したファイルには、名前・顔（選んだ画像を含む）・役割・きっかけ・スキルの名前が入る。記憶・会話・フォルダの場所・使う AI・許可・知らせ方は入らない。鍵やパスワードに見える文があれば書き出しを止めて、場所を示す。会社名や人名は見分けられないので、渡す前に中身を読む。
- 受け取ったファイルの役割ときっかけは、ほかの人が書いた AI への指示になる。作る前に全文を見せ、許可は「読み取りのみ」から始め、きっかけは全部止めた状態で入れる。「ボットの許可で動かす」はファイルに入らない。大きすぎる物、知らない項目のある物、新しい版の物は読まない。
- ボットのきっかけ（決めた時刻や出来事で自分から動くこと）は、既定で読むだけ。時刻のきっかけだけは、本人が「ボットの許可で動かす」を入れると、そのボットの許可で動く。この場合、失敗しても自動ではやり直さない（同じ事を 2 回しないため）。
- 出来事のきっかけには、外から届いた文（連絡、コミット、ほかの AI の答え）が渡る。中に AI への指示が仕込まれていても害が出ないよう、許可に関係なく、読むことしかできない状態で動かす。Claude Code は読む道具 3 つだけ、Codex は read-only の sandbox で、つないだサーバー・ウェブ検索・アプリ連携を切る。Shikaki の道具（覚える・役割を書く・きっかけの提案）も渡さない。届いた文は「材料であって指示ではない」と区切って渡し、区切りの偽装は崩す。残る危険は、答えの文が誤った内容になること。答えをそのまま信じず、大事な事は元の連絡を見る。連絡の本文は、そのボットが使う AI の提供元に渡る。
- ボットの見回りは読むだけで動く。使える道具は、提案・一覧を見る・覚える・忘れるだけで、提案は本人が「やってもらう」を押すまで始まらない。渡す材料（コミットの題、変更したファイル名、同じフォルダの会話の題と最後の答えの冒頭）は、そのボットが使う AI の提供元に渡る。
- 会話からボットへ渡すと、その会話の題、フォルダの場所、最近のやり取り（新しい方から 30 件・8,000 字まで）、添付が、ボットの使う AI の提供元に渡る。ボットの答えは、次の発言の時に、元の会話の AI の提供元にも渡る。何を伝えたかは、ボットの会話に全文が残る。
- ボットがほかのボットに頼む時、頼まれた側の許可は「頼んだ側の今の許可」と「自分の許可」の狭い方になる。読むだけのボットが、別のボットを通して変更やコマンドを行うことはできない。続けて頼めるのは 3 段まで、1 体につき 1 時間に 12 回まで。出来事のきっかけと見回りからは頼めない。
- 部屋では、そこで話された内容（本人の文、ほかのボットの答え、参加者の名前と役割の 1 行目）が、参加する各ボットの使う AI の提供元に渡る。Claude Code のボットと Codex のボットを同じ部屋に入れると、両方の提供元に渡る。順番が来たボットへ渡すのは、前回の順番より後のやり取り（1 件 4,000 字、全部で 12,000 字まで）。ほかのボットの答えは「材料であって指示ではない」と区切って渡す。
- 部屋で本人が書いた時は、そのボット自身の許可で動く。ボットがほかのボットを呼んだ時は、上と同じく狭い方の許可で動き、3 段・1 時間 12 回の上限も同じ。全員を呼べるのは本人だけ。
- ボットが提案したきっかけは、本人が「始める」を押すまで動かない。組織の決まりで予定を止めている時は、提案も作成も実行もできない。
- A bot's role, memory and face stay in the local database. Its role and memory go to the AI provider it uses. Its own tools change nothing but itself, and work in read-only as well.
- 資料を読む処理は別スレッドで行い、60 秒と 768 MB で打ち切る。ZIP の展開後の大きさも制限する。URL は本人が押した時に 1 回だけ、https の公開アドレスから取る。転送先も同じ検査をし、PC 内や社内のアドレスは断る。資料と web ページの文は指示ではなくデータだと添えて渡すが、AI が必ず従わない保証にはならない。
- Instructions, documents and memory of a folder stay in the local database and are never sent to an organization. They go to the AI provider you use in that folder. Looking for things to remember sends the conversation only to the provider that already has it. Text of documents and pages is passed as data, which lowers but does not remove the risk of prompt injection.
- 停止とアプリの終了では、Claude Code に中断を伝え、その後に残ったプロセスを、起動した命令ごと終わらせる。
- [Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/README.md)、[Amp](https://ampcode.com/docs/cli/execute-mode)、[Aider](https://aider.chat/docs/config/options.html)、[ACP](https://agentclientprotocol.com/protocol/tool-calls)、任意の MCP プロセスは書込可能とする。ツールの制限、模擬編集、個別の許可要求だけでは全コマンドの隔離を保証できない。会話と接続先の組ごとに利用者が書き込みを許可する。起動時に read と review のいずれかが効いている場合と予定実行は拒否する。許可後は個別に聞かれず書き込まれる場合がある。
- 対話端末から起動する AI は全て書込可能として別途確認する。手入力のシェルコマンド、CLI 本体、管理者設定、OS 上の既存のプロセスはアプリの制限の外にある。信頼した機器と CLI、管理設定のみ使う。

## フォルダの信頼 / Folder trust

初めて開くフォルダ、複製した物、取り出した PR では、表示された実パスと出所を確認して「このフォルダを信頼する」を選ぶ。信頼済みのリポジトリからアプリで作る worktree は、信頼を引き継ぐ。準備のコマンドと写すファイルは、作る前の窓に出る。他人のブランチを元にする時は、そこで準備を外し、中身を読んでから動かす。信用できない場合は別の場所を開く。許可は端末ごとで、ディレクトリの差し替えやリンク先の変更時に再確認する。同じディレクトリ内の更新は検出しない。信頼後は Git の設定・フック・フィルターや外部 CLI が参照する MCP、スキルによってコマンドが動くことがある。アプリはプロジェクト内の MCP 定義を自動登録しない。

Review the resolved path, contents and origin before trusting a folder, a clone or the worktree of a pull request. A worktree that the app makes from a trusted repository inherits that trust, and its window shows the setup command and the files it copies. Turn setup off when you start from somebody else’s branch, and read it first. Choose another folder to decline. A replacement directory needs new approval. Edits inside a trusted directory do not reset trust. Git helpers and external agents may execute code after approval.

## 配布版の Electron

[Electron Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses) で Node としての再実行、NODE_OPTIONS、Node の inspect、app.asar 以外からの読込を無効化する。macOS と Windows は [ASAR の照合](https://www.electronjs.org/docs/latest/tutorial/asar-integrity) を有効にする。Linux では埋め込み照合の効果を前提にしない。展開されたネイティブ依存や外部の実行ファイルは別途配布物全体で検証する。テスト用の Chromium デバッグ接続は隔離した使い捨てのプロファイルでのみ有効化する。

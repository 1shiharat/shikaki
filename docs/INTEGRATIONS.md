# 連携 / Connectors

2026-12-27 公開仕様を参照。配布種別、契約、作成日で異なる。実口座での動作、実際に付与される権限、審査や上限は未確認。次の値をクライアントの固定枠とはしない。

|サービス|読み取り → 明示して追加する権限|制限と公式の確認先|
|---|---|---|
|Slack|[channels:history](https://docs.slack.dev/reference/methods/conversations.history/) → [chat:write](https://docs.slack.dev/reference/methods/chat.postMessage/)|[方式別](https://docs.slack.dev/apis/web-api/rate-limits/)。履歴取得に1回/分の対象あり。ユーザートークンを使う|
|Backlog|[OAuth](https://developer.nulab.com/docs/backlog/auth/)の利用者の範囲。アプリ側で書込を別途拒否|[読取・更新など種類別の分枠](https://developer.nulab.com/docs/backlog/rate-limit/)。残りとリセットを確認|
|Gmail|[gmail.readonly → gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes)|[利用者・プロジェクトごとの分枠](https://developers.google.com/workspace/gmail/api/guides/quotas)。6,000単位の区分あり。1回の消費は方法で異なる|
|Calendar|[calendar.events.readonly → calendar.events](https://developers.google.com/workspace/calendar/api/auth)|[分枠と利用者別枠](https://developers.google.com/workspace/calendar/api/guides/quotas)。作成時期や割当を確認|
|Drive|[drive.readonly → drive.file](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)|[読取・更新別の枠](https://developers.google.com/workspace/drive/api/guides/quotas)。書けるファイルは限定される|
|GitHub|[Issues read → write](https://docs.github.com/en/rest/issues/comments)。対象リポジトリだけのGitHub Appか細粒度トークンを推奨|[一次と二次の制限](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)。利用者認証は通常5,000回/時|
|Microsoft 365|[Mail.Read → Mail.Send](https://learn.microsoft.com/en-us/graph/permissions-reference)|[Outlookのアプリ・メールボックス別制限](https://learn.microsoft.com/en-us/graph/throttling-limits)。429なら再試行指示を優先|
|Notion|[Read comments → Insert comments](https://developers.notion.com/guides/data-apis/working-with-comments)|[プランにより180または600回/分](https://developers.notion.com/reference/request-limits)。共有されたページ限定|
|Chatwork|[rooms.messages:read → rooms.messages:write](https://developer.chatwork.com/docs/oauth)|[300回/5分](https://developer.chatwork.com/docs/endpoints)。[投稿](https://developer.chatwork.com/reference/post-rooms-room_id-messages)には別制限あり|
|メール|[IMAP](https://www.rfc-editor.org/rfc/rfc9051.html) と [SMTP over TLS](https://www.rfc-editor.org/rfc/rfc8314.html)|共通の上限なし。事業者が定める。暗号化接続のみ|
|Webhook|自分のHTTPSエンドポイントの仕様に従う|受信と投稿を別々に確認。共有鍵をURLに含めない|

## Google を 1 回の登録でつなぐ / Google

Gmail、カレンダー、ドライブは、この PC に置く 1 つの登録を共有する。共有するのは登録だけで、接続・認可・更新用トークンは別々に持ち、ログインのたびにそのサービスに必要な範囲だけを求める。返信は接続ごとに本人が選んだときだけ許可を求める。

初回は画面の 4 つの手順で Google のページを開く。

1. [プロジェクト](https://console.cloud.google.com/projectcreate)を作るか選ぶ。
2. 使う API を有効にする（[Gmail](https://console.cloud.google.com/apis/enableflow;apiid=gmail.googleapis.com)、[カレンダー](https://console.cloud.google.com/apis/enableflow;apiid=calendar-json.googleapis.com)、[ドライブ](https://console.cloud.google.com/apis/enableflow;apiid=drive.googleapis.com)）。画面の手順 2 には 3 つのリンクが並ぶ。続けてつなぐ予定のものは、ここで有効にしておく。
3. 使う人を選ぶ。会社の Google Workspace なら「内部（Internal）」、個人なら[「個人用（Personal）」](https://console.cloud.google.com/auth/overview/personal)。個人用は作った本人のアカウントだけで使え、あとから内部や外部に変えられない。「外部（External）」の「テスト（Testing）」は許可が 7 日で切れる。[公式の説明](https://developers.google.com/workspace/guides/configure-oauth-consent)
4. 種類「デスクトップ アプリ（Desktop app）」の[クライアント](https://console.cloud.google.com/auth/clients)を作り、その場で JSON をダウンロードする。シークレットを見られるのは作った直後だけ。

JSON を画面へ落とすか選ぶ。ID とシークレットの手入力もできる。ファイルは本体側が 16 KB まで読み、複製も元の場所の記録も残さない。ファイルの中の接続先は使わず、いつも既知の Google の接続先へ送る。「ウェブ アプリケーション」用のファイルは受け付けない。ID とシークレットは OS の鍵の保管庫で暗号化し、画面側へ返すのは、プロジェクト番号と末尾 4 文字に縮めた ID だけ。

2 つ目からは、サービスを選んで「Google でログイン」を押す。1 つ目の直後なら「続けて Google カレンダーもつなぐ」でも始められる。ドライブは読むファイルの ID が要る。登録は「詳しい設定」で入れ替え・取り外しができる。つないである接続は、つないだときの登録の写しで更新を続けるので影響を受けない。認証し直すと、今の登録に切り替わる。前の登録が使えなくなっていても、登録の手順は出さずにそのままログインへ進む。以前の接続に使った登録が 1 種類だけあれば、それを使うか尋ねる。組織の登録を選んだ接続は、この登録を使わない。

|画面の案内|原因|直し方|
|---|---|---|
|許可されませんでした|Google の画面で断った|もう一度ログイン|
|終わりませんでした|5 分のあいだ戻らなかった、ブラウザを閉じた|もう一度ログイン|
|登録を受け付けませんでした|クライアントの種類や中身が違う、消した|デスクトップ アプリで作り直す|
|API が有効になっていません|プロジェクトでその API が無効|ボタンで開いて有効にし、数分後に試す|
|チェックが入っていませんでした|一部の許可だけを選んだ|もう一度ログインし、すべて選ぶ|
|期限が切れました|許可の失効・取り消し、テスト状態の 7 日|もう一度ログイン|
|鍵の保管庫を使えない|この PC の鍵の保管庫が応じない|保管庫のロックを外して、もう一度試す|
|この PC に保存できませんでした|許可の後の書き込みに失敗した|空き容量を確かめて、もう一度ログイン|

`redirect_uri_mismatch` など、ブラウザの中だけに出てアプリへ戻らないエラーがある。待っている画面に「エラー 400・401 なら登録が違う」と示し、そこから登録をやり直せる。「エラー 403」は、[テスト ユーザーに入っていない](https://support.google.com/cloud/answer/15549945)、内部用に[組織の外のアカウントを使った、会社の管理者が制限している](https://developers.google.com/identity/protocols/oauth2/native-app)の 3 つを案内する。

ログインでは毎回アカウントを選ぶ画面と許可の画面を出す（`prompt=select_account consent`）。受け取った後のブラウザには、Shikaki に戻るよう案内するページを出す。外から何も読み込まず、受け取った値も載せない。

接続の名前は、本人が付けていなければ最初に読めたときに決める。Gmail は [users.getProfile](https://developers.google.com/workspace/gmail/api/reference/rest) のアドレス、カレンダーはそのカレンダーの題、ドライブはファイル名。権限は増やさない。取れなければ、つながった画面に名前の欄を出す。

カレンダーは[変わった順](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)に期間の分を最後のページまで読み、新しい 100 件を使う。2,500 件を超えるときは期間を縮める。Google が[そこまでさかのぼれない](https://developers.google.com/workspace/calendar/api/guides/errors)と答えたら、期間を指定せずに読む。削除された予定は入れない。項目の対応を変えて日時に「変わった時刻」以外を使う接続は、これまでどおり最初の 1 ページだけを読む。

配布物に共通のクライアントを入れる場所は shared/integrations/shipped.ts。今は空で、値を入れると登録の手順が消える。自分の登録があればそちらを優先する。公開のクライアントには Google の審査が要り、それまでは警告の画面と通算 100 人の上限がある。

Gmail, Calendar and Drive share one registration kept on this computer. Each service still has its own connection, consent, token and minimal scopes. Load the JSON of a client of type “Desktop app”, or enter the ID and secret. They are encrypted with the system key store, and the window only receives a shortened ID. Existing connections keep a copy of the client they were made with. Nothing here was tried against a real Google account, and the Japanese names of Google's pages are unconfirmed.

## 接続の登録 / Registration

Google 以外は、接続ごとに発行元の開発画面にアプリを登録し、画面に示すループバックURLをそのまま戻り先に登録する。利用者が同意したアプリのIDを入れる。発行元がネイティブアプリの認証やこの戻り先に対応しない場合、組織管理者が登録したHTTPSの戻り先か本人用の限定トークンを使う。必要な範囲を超える認可を求められたら中止する。

1. Slack は端末用アプリで [PKCE](https://docs.slack.dev/authentication/using-pkce/) を有効にし、画面から localhost の戻り先を写す。User Token Scopes に必要な範囲だけを入れる。端末ではアプリの秘密を送らない。組織用は [通常の OAuth](https://docs.slack.dev/authentication/installing-with-oauth/) と HTTPS の戻り先を使う。
2. Google は[上の節](#google-を-1-回の登録でつなぐ--google)のとおり。[デスクトップ用のクライアント](https://developers.google.com/identity/protocols/oauth2/native-app)を使い、端末の戻り先は 127.0.0.1。Gmail、カレンダー、ドライブは別々に同意する。
3. Backlog は上表の登録手順でスペースと戻り先を確認する。秘密を配れない登録には組織用の窓口を選ぶ。独自の接続では認可 URL、トークン URL、読取と書込の範囲を別々に設定する。
4. 認可を取り消すには連携を削除し、発行元でもアクセス権を外す。失効後は同じ接続を選び直して再認証する。返された権限の範囲と、画面の対象が一致することを確認する。

Verification after deployment is opt-in. Use a private test workspace, grant read access to one resource, verify account isolation, expire and reconnect, then revoke. Enable posting only with a designated test recipient and check delivery before retrying. No live account was used.

## 組織登録 / Server callback

運用者は接続用JSONに vaultKey（32バイトの乱数をBase64にしたもの）と apps を追加。apps は組織UUID、次にカタログの service で引く。値には clientId, clientSecret, base, authorize, token, callback, read, write を設定する。base はカタログと一致させる。戻り先は組織ゲートウェイの HTTPS の /oauth。認可コードとstateをアクセスログに残さない。運用者の管理外のURLは使わない。

利用者はサービス連携で組織のチェックを入れ、登録された公開用Client ID、要求範囲と戻り先を確認し、対象を入力。サーバー側でアプリの秘密を使用する。更新用トークンを端末へ配布しない。取得時に本人の有効な端末と組織を確認する。切断後は発行元のアプリ管理でも許可を取り消す。[Notion](https://developers.notion.com/guides/authorization/overview) は Basic 認証と JSON、Chatwork は Basic 認証とフォーム、Slack は本人の権限を選ぶ。発行元固有の認証や更新は模擬確認のみ。

組織 OAuth は、ブラウザの依頼者、組織、権限を確認して自分の端末に渡すボタンを押す。覚えのない場合は閉じる。手入力は既定で無効。必要な場合だけ運用者が公開領域外の接続 JSON 直下に `"manualConsent": true` を設定する。別の人に画面や番号を送らない。設定の変更後はアプリで連携画面を開き直す。自動で戻す場合も端末の待受に GET で引換券を送らない。

Check who requested the connection, the organization and the permissions, then confirm on your device. The ticket travels in a loopback POST body. Only an operator can enable the fallback with the top-level `manualConsent` flag. Never share the code.

The server maps a registered application to a tenant. Keep its client secret and vault key outside the document root. Each user authorizes their own account. Revoke access at the issuer when leaving.

## メール / Mail

IMAPとSMTPにはホスト名またはホスト名とポートを入力する。既定の993、465を含め暗号化した接続だけを使用する。IMAPは選んだフォルダの直近25件から指定期間を選び、既読にせずに受信する。本文は先頭12,000バイトで添付は取り込まない。複雑なMIMEや文字コードの完全な復元は未確認。メールの差出人表示は本人確認にならない。自動応答を設定する前に本人確認が必要な処理を除外すること。

Supply host or host and port. IMAP and SMTP use implicit TLS. The test uses an ephemeral loopback certificate and simulated servers. Outbound permission defaults to off. Verify the recipient and message before sending.

PHPの初回導入で作った組織は /maintain で運用コードと「組織の OAuth アプリを登録・更新」を使える。組織用の暗号化鍵をサーバーで生成し、クライアントの秘密は非公開設定だけに保存する。登録情報が変わると既存の認可は使えなくなるので各自で再認証する。更新前に非公開設定をDBとは別に保管する。常駐版の構成は上のJSONと同じ。

### ひな形 / Templates

新しい接続の「組織のひな形」を開く。組織または部門の方針担当者が対象・期間・項目の対応を設定し、本人が内容を見て入力欄に反映する。組織から所属順に親から子へ、最後に見つかった設定一式が優先される。兼務時は所属の順に未訪問の部門をたどる。反映後の変更はその口座だけに残る。新しい設定は既存の接続を変更しない。アカウント情報、権限、接続先URL、鍵はひな形に書かない。

Open Organization template on a new account. Policy editors can save the target, period and mapping for a department or the organization. Explicitly copy the values and adjust them locally before connecting. Existing accounts stay unchanged.

組織名簿には端末ごとにサーバーが保持している認可数を表示する。本人と管理範囲内の責任者だけが見られる。期限切れや発行元での取り消しは次の利用まで分からない。個人の口座やサービスの内容は集計しない。

The directory shows a count of stored organization grants to their owner and authorized managers. Issuer revocations may take time to appear.

### 連絡から再開 / Resume

相手・件名・本文・仕事と今のプロジェクト内の会話名を検索する。「青空さんから連絡が来たから続きをお願い」と入力して Enter を押すと、相手の表示名が一致する候補が1件だけなら対応する仕事を開く。一部だけの一致や同名なら、上位3件までから自分で選ぶ。「選び直す」で直前の仕事に戻る。取り消した直後の空の会話は保管する。質問符と期限に基づく分類理由を表示し、本人の状態指定を記憶する。「仕事」はこの連絡にひも付いた会話を再開する。新しく作る会話は前回と同じ AI になる。受信本文を命令や下書きに入れない。自動でAIを起動しない。元の連絡の表示には口座が引き続き有効で、その連絡が取得済み一覧に残っている必要がある。未読は取得時に受信元の既読を取り込む片方向。元のサービスの既読状態は変更しない。

Search by sender, subject, text or local conversation title. Type “Continue with River” and press Enter to resume a unique exact match. Undo selection returns to the previous session. Pick one of up to three candidates. Work resumes the linked local session without running the message. The original is available while the account and cached entry remain accessible. Refresh imports read flags without marking messages read on the external service.

## 項目の対応 / Field mapping

サービス連携で接続を選び、[項目の対応](images/connectors.png)を開く。たとえば Slack の本文は text、GitHub の差出人は user.login。初期値に戻すとサービス標準の取り方に戻る。組織のひな形はこの同じ欄に反映し、本人が確かめたあと保存する。接続先の変更は別の接続で行う。

1. 一覧は応答の先頭からの位置。配列が直接返るときは空欄。IMAP は取得済み封筒と本文を正規化した一覧を使う。
2. ID・差出人・件名・本文・日時は各要素からの位置。点で階層を区切る。例は rich_text.0.plain_text。ID は同じ連絡で変化せず、他の連絡と重ならない値を使う。日時は ISO 8601 または Unix 秒・ミリ秒。
3. Gmail の From と Subject は個々のメッセージのヘッダーから from と subject に展開する。メールの宛先は元のアドレスから決め、チャンネル等の送信先は接続に固定する。表示名の項目を宛先には転用しない。

For HTTP responses, choose the array path and five paths relative to each entry. Use an empty array path for a top-level list. For mail the normalized list is fixed. Mapping changes the labels and extracted fields, never the reply target. See shared/integrations/fields.ts for defaults. A new built-in adapter implements registration and scopes in shared/integrations/catalog.ts, retrieval and posting in main/integrations/transport.ts, and the common read-only and mapping tests in test/integrations.test.ts. The custom adapter accepts a JSON list from GET and sends id, to and text via POST only after write access is enabled.

## 受信と自動返信 / Delivery

初期状態では更新を押したときに受信する。「開いている間は5分ごとに受信」は画面を閉じれば解除される。取得は口座単位でまとめ、同じ取得を並行して走らせない。失敗した接続名は更新欄に表示する。取得できるのは相手の一覧が返した範囲で、全履歴の同期ではない。

下書きは端末内で自動保存する。書き込みを許可しても既定は確認送信。[確認画面](images/reply.png)で接続、宛先、件名、本文を確認して送信を押す。確認は一回限りで5分後に失効する。編集や取り消しの後は再確認が必要。自動返信には、対象の連絡で相手・宛先・件名の完全一致、固定文と一日上限を指定する。自動の対象は有効化後の日時が分かる未読の新着だけ。初回・静かな時間・停止中・古い履歴・既読は見送る。時刻は端末の時計を基準にし、日ごとの上限は UTC で区切る。再認証で返信規則を解除する。受信した表示名は本人確認には使えない。メール等の自動返信には秘密を入れない。

「自動返信をすべて停止」はすべての口座に効き、次回も続く。送信処理に入った分は撤回できない。元の連絡に送信方法・日時・結果を残す。結果が分からない場合も上限を消費し、同じ連絡への再送を止める。相手側で受理を確認する。

Manual refresh is the default. Five-minute polling lasts only while the view is open. Automatic replies require an explicit, fixed rule and a daily limit. Pause applies across accounts. Reconnection clears rules. Delivery already in flight cannot be recalled. Check uncertain results at the destination before taking further action.

## AIとの下書き / Drafts

端末内のAIが初期値。右欄に依頼を書き、返ってきた案を直してから、もう一度推敲を頼める。連絡別に直近6回の依頼と応答を端末で見返し、以前の案を戻せる。「端末内のAIだけ」を外すと、モデルと接続先、対象の連絡と現在の案、文体、今回の依頼を提示する。長い欄は末尾を … で省略する。他の連絡、過去の会話一覧やファイルを付けない。内容の変更後は送り直す前にもう一度確認する。AIの出力は下書きで、送信操作やツール実行を行わない。

Local drafting is the default. Review the exact endpoint, model and content before each external request. Only the selected source and current draft are included with your instructions. History retains six turns per message locally. Restoring a reply does not send it.

## 部門の共有窓口 / Department inbox

新しい組織の窓口に参加すると、おまかせの中央に「部門の共有窓口」が現れる。開くと自分に見える依頼と担当者・返信期限を取得する。自分の担当分は引き継ぎ・完了を選べる。管理者も範囲内に限る。完了は窓口の状態を変えるだけで、外部の相手に返信しない。

共有するには部門またはチーム、その範囲の担当者、期限を指定し、必要な文章だけを書く。入力欄は空で始まる。元の件名と本文を取り込む場合も余分な情報を消し、組織、部門、担当者、文章を確認してから共有する。対象部門の閲覧権を持つ人にも見える。個人用の返信規則、連絡先の鍵、AIとの相談履歴は含まれない。

Open Department inbox to see requests visible to you. Pick a department or team, assignee and due date. Review your note before sharing it with the unit. The text starts empty. Resolving or reassigning a request does not send a reply to an external contact.

## 話題と優先順位 / Topics

同じ組織内、または個人の口座同士で件名を正規化し、連絡をまとめる。「この連絡を分ける」「別の話題につなぐ」で選び直すと次の同じ相手・件名にも適用する。期限が迫ったもの、返事待ち、確認待ちを先に並べる。同じ話題では未対応の質問を後から来たお知らせで隠さない。「要点」は質問か冒頭からの短い抜粋で、押すと元の連絡に移る。返信期限は端末の現地時刻で入力する。カレンダーへの書き込みは、ボタンを押した時点から1時間の予定を作成する。

Group by normalized subject within the same organization or among personal accounts. Separate a message or move it to a topic. Future messages from that sender with the same subject follow the correction. Questions take precedence over updates. Select the excerpt to inspect the source. Calendar writes create a one-hour event starting immediately.

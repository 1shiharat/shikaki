# 組織のログイン / Organization sign-in

個人で使う場合はこの設定もサーバーも不要です。チームには [HTTPS の Gateway](HOSTING.md) を用意してください。Node 版と PHP 版の手順は共通です。PostgreSQL の直結は管理者 1 人用です。Supabase は招待リンクで複数人が使えます。どちらも会社のログインは強制できません。

**実物では未確認です。** Google、Microsoft、その他の発行元は模擬の相手で試験しました。実際のアカウント、管理画面、レンタルサーバーには接続していません。

## 所有者が最初に行うこと

1. 初回案内で「組織に参加する」→「新しい組織を設置する」。設置時の運用コードで所有者を登録します。PHP 版の設置画面で発行された最初のコードは1時間以内に招待欄から使います。コードを知っている人が使えるので、所有者本人が作業してください。
2. フォルダを開き、「組織のログイン」へ進みます。後から設定するときは組織画面の「ログイン設定・承認・端末の管理」を開きます。まだ設定していない間は招待コードだけで参加できます。
3. [設定画面](images/login.png)で使う会社のサービスを選びます。HTTPS 接続で表示される **戻り先 URL** をコピーします。末尾は `/signed-in` です。外部連携の `/oauth` とは別です。画像はローカル HTTP なので登録ボタンが無効です。
4. 下の手順で会社のサービスに Shikaki を登録します。秘密はパスワードと同じように扱い、メールやチャットには貼らないでください。

### Google Workspace

1. [Google Cloud の手順](https://developers.google.com/identity/protocols/oauth2/web-server)に沿って会社のプロジェクトを選択。Google Auth Platform を開きます。初回は「開始」でアプリ名、問い合わせ先、対象、連絡先を設定し、会社内だけなら対象を「内部」にします。
2. 「クライアント」→「クライアントを作成」→「ウェブ アプリケーション」を選び、名前を付けます。「承認済みのリダイレクト URI」にコピーした URL をそのまま追加し「作成」を押します。
3. 表示されたクライアント ID とシークレットを Shikaki の同じ名前の欄に貼り付けます。「会社のドメイン」は `example.org` のように入力します。
4. [Google の本人確認の仕様](https://developers.google.com/identity/openid-connect/openid-connect)に従い、署名された `hd` が会社と一致し、メールが確認済みであることを検査します。メールのドメインも照合します。選択画面の候補は本人確認に使いません。識別には発行元と `sub` を使います。

### Microsoft Entra ID

1. [Microsoft Entra 管理センターでの登録手順](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)に沿って会社のディレクトリを選び、「Entra ID」→「アプリの登録」→「新規登録」を開きます。
2. 名前を付け、アカウントの種類を「この組織ディレクトリのみに含まれるアカウント」にします。「リダイレクト URI」で「Web」を選び、コピーした URL を貼り付けて「登録」します。
3. 「概要」から「アプリケーション (クライアント) ID」と「ディレクトリ (テナント) ID」をそれぞれ写します。どちらもハイフン入りの長い番号です。
4. [証明書とシークレット](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials)→「クライアント シークレット」→「新しいクライアント シークレット」。説明と期限を設定して「追加」します。**値** の列をすぐにコピーして Shikaki のシークレット欄に貼り付けます。期限前に再登録してください。
5. [ID トークンの内容](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)と[検査項目](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation)に従い、会社固有の発行元と `tid` を照合し、`tid` と `oid` で識別します。`common`、メール、表示名での許可はありません。番号に添える「未確認」の名前（`name` または `preferred_username`）は表示専用です。承認前に会社のディレクトリで番号と本人を照合してください。会社のディレクトリに登録されたゲストも含み得るため、対象者を会社側のアプリ割り当てでも絞ってください。

### その他の OpenID Connect

会社の管理者から発行元の HTTPS URL を受け取り、Web アプリとして戻り先を登録します。会社のドメイン、クライアント ID と秘密も入力します。認可コード、S256、秘密をフォームで送る方式、RS256、確認済みのメールと `sub` が必要です。[発行元の案内](https://openid.net/specs/openid-connect-discovery-1_0.html)から認可・交換・鍵の場所を確認します。汎用設定ではすべて発行元と同じホスト、HTTPS 標準ポート、公開 IPv4 が必要です。社内専用アドレス、別ホストへの転送、固定鍵の手入力には対応しません。

## 試しにログインしてから有効化する

- 「所有者が承認」が初期値です。「招待済みの人だけ」では新しい人に有効な招待が必要です。「会社の人はメンバーとして自動参加」では確認済みの人がそのまま参加します。新規参加の権限はメンバーです。管理者の権限は別途、所有者が確認して設定します。
- 「ログインを必須にする」を推奨します。外すと招待だけの参加が可能になり、会社で停止しても、その端末には期限が適用されません。**必須化の前に発行された未取消の端末鍵も再び使えます。** 先に不要な鍵を取り消してください。
- 「試しにログイン」を押し、同じ PC のブラウザで自分の会社アカウントを選びます。組織と本人の表示を見て「この端末に渡す」を押します。自分で始めた覚えがなければ閉じてください。番号、URL、画面を共有しないでください。
- アプリに戻り本人の表示を見て、5分以内に「有効にする」を押します。設定変更には再試験が必要です。秘密は試験開始時に欄から消えます。保存後は再表示できません。他の端末は再ログインしてください。
- 「組織 ID をコピー」で参加者に接続先と一緒に伝えます。招待制なら招待コードを本人だけに伝えます。

招待を使う申請は、受付時に1席を使い、元の招待期限を過ぎても申請から7日間は承認できます。承認時に招待者の権限を再確認します。「所有権を譲る」を使う通常の譲渡では、前任者が出した招待の予約済みの席を後任が引き継ぎます。承認一覧で会社アカウントと招待の宛名を照合し、違う場合は本人に別の手段で確認してください。拒否や期限切れで席は戻りません。更新前から保留中で招待が切れた申請は、拒否して再招待してください。

## 同時にログインする人数が多いとき

未完了のログインは、**1組織につき同じ接続元から32件、全接続元を合わせて128件**までです。接続元は開始時の IPv4 アドレスまたは IPv6 の `/64` で決まります。ログイン済みのセッションと所有者の設定試験は数えません。

- 同じ社内回線で出口を共有し、32人が手続き中に33人目が始めると、その接続元で最も早く始めた人の手続きが無効になります。さらに増えると古い順にやり直しになります。利用開始を数組に分け、前の組が完了してから次の組を案内してください。
- 組織全体が128件で、開始元が32件未満なら、新しい開始は HTTP 429 になります。別の接続元の記録は押し出されません。完了または期限切れを待ち、`Retry-After` に従って再試行します。[毎分の回数制限と中継の設定](HOSTING.md)も確認してください。

## 参加、移行、停止

1. 初回案内または組織画面で Gateway を選び、HTTPS の接続先と組織 ID または招待コードを入力します。「組織のログイン」で方法を確認し、Google、Microsoft または会社のボタンから進みます。
2. 既に参加済みなら元の端末の組織画面からログインします。登録を消すと元の会員との対応が失われます。所有者は申請者を別の連絡手段で確かめ、元の会員番号と照合してから紐付けを承認してください。同じメールでの自動統合はありません。承認後にもう一度ログインします。
3. 会社が新しい認証を止めてから、既存の端末で利用できるのは **既定で最長7日、設定範囲は1〜30日** です。最終確認時に発行された証明の時刻から数え、更新用トークンは保存しません。会社側の停止が反映されるまでの遅れはこの日数に含められません。
4. 直ちに止めるには所有者が「メンバーと端末」から「全端末を停止」を確認します。特定の端末の鍵だけを無効にする場合は「端末を取り消す」を使います。次のサーバー要求から拒否します。既に取得したファイルや端末内のコピーは遠隔消去できません。

### 停止後に端末の連携鍵が残る場合

**退職・紛失で確実に利用を止めるには、Shikaki での停止に加えて、連携先の管理画面で対象者のアプリ認可を取り消し、トークンや API 鍵を無効にしてください。** 共有鍵なら新しい鍵に交換し、引き続き使う人だけに配り直します。連携先で失効を確認してください。

端末は同期で `revoked: true` を受け取ると、その組織の保存済み接続・連携鍵・受信箱を消します。次の場合は端末に鍵が残り得ます。

- 停止後、端末が同期する前に会員を復帰させた場合。古い端末との紐付けが消え、停止通知を受け取れません。
- `recover-owner.php` で所有者を復旧した場合。旧所有者の紐付けが消えるため、旧端末の同期は HTTP 403 になります。403 は組織連携の利用を止めますが、保存した鍵は消しません。
- 別の組織を選択中、または個人利用中の場合。選択していない組織は定期同期されず、切り替えて確認するまで停止が届きません。オフライン中も停止通知は届きません。

## 復帰、発行元の変更、所有者の交代

- 所有者が「メンバーと端末」で会員番号、本人、以前の権限を確認し、「会員を復帰させる」を押して再確認します。権限は戻ります。サーバーは以前の端末鍵や連携を再有効化しません。端末に残る鍵については上の停止手順を確認してください。会社アカウントを登録済みなら組織 ID と同じ本人のアカウントで新たにログインしてください。古い登録がある場合は、未送信分と端末の控えを確認してから登録を外して参加し直します。会社アカウントを登録していない人には、表示された1時間限りの使い切り招待を本人だけに渡します。必須の場合は招待で会社ログインし、所有者が本人確認後に承認します。紛失時は再度停止して復帰させます。
- 発行元を変更すると、元の端末から新しい会社アカウントを申請し、所有者が承認します。以前の発行元に戻す場合は組織 ID からでも申請できます。**以前と同じ会員への再承認**が必要で、自動参加の設定でも別会員には移せません。古い対応は無効になり、識別子のハッシュと元の会員番号の組だけが再割り当て防止のために残ります。
- 退職前の引き継ぎでは所有者が同じ画面で後任の会員番号と端末を確認し、「所有権を譲る」を押して再確認します。後任には有効な端末が必要です。会社ログイン設定済みなら会社ログインした端末が必要です。今の所有者は通常のメンバーになります。退職時は後任が前任者を停止してください。監査記録は `loginRestore` と `loginTransfer` です。

## 障害時の復旧と運用

Gateway 組織では会社ログイン未設定でも、通信断、503、429 の際は、最後に会員資格を確認してから **24時間** まで保存済みの方針で AI を実行できます。端末のログイン期限が先ならそこで止まります。同期で明示的な拒否（403、停止済み）を受けた場合は直ちに停止し、確認に成功するまで再開しません。確認時刻は再起動後も保持します。更新前の端末に時刻がないときは最初に同期してください。

サーバー管理者が非公開の接続ファイルと組織 ID を用意し、サーバー上でのみ次を実行します。事前に組織 ID を安全な場所に控えてください。

```sh
php hosting/private/recover-login.php /path/to/private/connection.json ORGANIZATION_UUID
```

**実行前に不要な所有者鍵をすべて取り消してください。** 残っているどの所有者鍵からも別の発行元を試して有効化できます。所在不明の鍵がある場合は下の所有者交代手順を使います。

1時間、取り消されていない所有者鍵を持つ既存の端末で、ログイン期限を過ぎていても設定確認、試験、再設定ができます。停止済みの鍵や削除した鍵は戻りません。通常の操作は再認証まで閉じたままです。所有者はログイン設定を開き直して期限を確認し、発行元の復旧後または別の信頼できる設定で試験します。成功後の有効化で解除期間が終了します。監査には `loginRecovery` と終了予定時刻が残ります。HTTP からは解除できません。

### 所有者が端末を完全に失った場合

運用者は所属と後任を別経路で確認し、DB の控えを取ります。公開されないサーバーのコンソールでのみ、対象の組織 ID を再確認して実行します。HTTP やアプリからは実行できません。

```sh
php hosting/private/recover-owner.php /path/to/private/connection.json ORGANIZATION_UUID --confirm
```

旧所有者全員を停止し、鍵を無効にして別の所有者を作ります。画面に出る1時間限りの使い切りコードは記録や共有をせず、後任だけに安全に渡します。後任は Gateway の招待コード欄で登録します。会社ログイン設定済みなら、この所有者権限もコード発行から1時間で失効します。**後任が既存の会員の場合**、登録済みの会社アカウントは元の会員に紐付いているため、復旧用の所有者の試験には使えません。別の端末で後任が自分の会員として会社ログインし、有効なセッションを確保します。コード発行から1時間以内に復旧用の所有者が「メンバーと端末」で本人と会員番号を確認し、後任の会員へ所有権を譲渡します。後任が管理画面に入れることを確認し、降格した復旧用会員を停止して監査の `loginTransfer` を確認してください。後任が未登録なら期限内に後任自身の未登録の会社アカウントで設定を試験し、有効化してください。他の会員は再ログインします。未設定なら登録した端末が通常の所有者端末です。紛失・期限切れ時には本人を再確認して同じ手順を繰り返します。監査の `ownerSuspended`、`ownerRecovery` と登録先を照合します。

**復旧後の承認待ちを確認してください。** `recover-owner.php` で所有者を復旧した場合、新しい所有者は旧所有者の招待で予約された席を引き継げません。その招待による保留中の申請は承認できないため、承認一覧で拒否し、新しい所有者が本人を確認して招待し直してください。

PHP 8.2 以上、curl、OpenSSL、Sodium が必要です。接続ファイルと、古い設置で作られることがある隣の `.login-key` ファイルは公開領域外で保護し、DB の控えと分けて保管してください。URL のクエリ、本文、Cookie、応答ヘッダーを記録しないようにします。`/signin` と `/signed-in` を両方とも Gateway に転送してください。

## Setup in English

Personal use requires no sign-in or server. Direct PostgreSQL is for a single administrator. Supabase takes several people through invite links. Neither can enforce company sign-in, which needs an [HTTPS Gateway](HOSTING.md). The instructions apply to both PHP and Node. **Only simulated issuers and local servers were tested. Live services, registration consoles and hosting providers remain unverified.**

1. Choose **Join an organization**, then the operator path. Register the owner using the installation code. For PHP, redeem the initial owner invitation within one hour. Open a folder and choose **Organization sign-in**. Later, open **Manage sign-in, approvals and devices** in the organization panel.
2. Choose the provider and copy the displayed HTTPS return address ending in `/signed-in`. Until sign-in is required, an invitation alone can grant access.

### Google Workspace

1. Open [Google Auth Platform](https://developers.google.com/identity/protocols/oauth2/web-server) in the company project. For first setup, choose **Get started**, enter the app name and contact details, and choose **Internal** for a company-only audience.
2. Open **Clients → Create client → Web application**. Enter a name. Add the copied address under **Authorized redirect URIs** and click **Create**.
3. Copy the client ID and secret into Shikaki. Enter the company domain, such as `example.org`. The signed hosted domain, verified email and email domain must match. The account is identified by issuer and subject. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

### Microsoft Entra ID

1. In the [Microsoft Entra admin center](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app), choose the company directory and open **Entra ID → App registrations → New registration**.
2. Enter a name and allow accounts in this directory only. Under **Redirect URI**, choose **Web**, paste the copied address and select **Register**.
3. Copy **Application (client) ID** and **Directory (tenant) ID** from **Overview** into their respective fields.
4. Open [Certificates & secrets → Client secrets](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials). Choose **New client secret**, enter a description and expiry, and click **Add**. Copy the **Value** immediately. Replace it before expiry.
5. The gateway checks the tenant-specific issuer and tenant ID and identifies a user by tenant and object ID. Limit guest access through app assignments. See [ID token claims](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference) and [claim validation](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation).

### Other OpenID Connect providers

Register the return address as a web application. Enter the HTTPS issuer, domain, client ID and secret. Use a provider supporting discovery, authorization codes, S256, client secret by form, RS256 and a verified company email. Discovery endpoints must use the same public IPv4 host over standard HTTPS. Keys are fetched for each sign-in.

### Activation and approval

Microsoft labels may include an unverified name or username beside the full directory object ID. Verify the ID independently before approving. Names never authorize or link accounts.

An invited application consumes a seat on submission and remains reviewable for seven days, even if the invitation expires. Approval rechecks the issuer’s rights. In a normal ownership transfer, the successor takes responsibility for seats already reserved under the previous owner. Compare the displayed company identity with the invitation recipient and verify discrepancies independently before approval. Rejection or timeout does not return a seat. Reinvite applicants with expired invitations pending from before the upgrade.

Choose owner approval (default), invitation only or automatic company membership. New accounts receive member rights. Keep sign-in required. Click **Test sign-in**, select your account in the browser on this computer and confirm the organization. Close unexpected requests. Never forward codes or links. Check your identity in Shikaki and click **Activate** within five minutes. Edits require a new test. The secret is cleared and never displayed again.

### Concurrent sign-ins

Each organization can have **32 pending sign-ins per source and 128 across all sources**. The source is the IPv4 address or IPv6 `/64` at the start of sign-in. Active sessions and owner setup tests do not count.

- If 32 people sharing one office address are still signing in when a 33rd starts, the oldest attempt from that address becomes invalid. Further arrivals displace the next oldest attempts. Affected users must start again. Stagger onboarding and let each group finish before starting the next.
- At 128 pending sign-ins, a new attempt from a source holding fewer than 32 slots receives HTTP 429. No other source loses a slot. Wait for completion or expiry and respect `Retry-After`. Also check the [per-minute limits and proxy settings](HOSTING.md).

### Joining and suspending members

Give members the gateway address and organization ID or a private invitation. Choose **Organization sign-in** to discover the provider. Existing members should sign in from the original device without deleting the connection. Verify each identity separately before approving a link. Sign in again after approval. Email alone cannot merge accounts.

Once the provider stops issuing valid logins, existing sign-ins can last **up to 7 days by default, configurable from 1 to 30 days**. Provider propagation delays are additional. No refresh token is kept. Optional invite-only credentials have no such bound. Suspend a member to block every device immediately at the gateway, or revoke one device. Local copies cannot be recalled.

**When someone leaves or loses a device, also revoke their app grants, tokens and API keys at each connected service.** Rotate any shared key, distribute the replacement only to remaining users and confirm revocation at the service.

When sync returns `revoked: true`, the desktop clears that organization’s stored connection, integration credentials and inbox. Local keys can remain in these cases.

- Restoring the member before the suspended device syncs removes the old device link before the notice can arrive.
- Owner recovery with `recover-owner.php` removes the previous owner’s device links. Sync then returns HTTP 403. The desktop blocks organization integrations on 403 but retains the keys.
- While another organization or personal mode is selected, the inactive organization does not sync periodically. Its suspension may reach the device only when that organization is selected again. Offline devices also cannot receive the notice.

All gateway memberships allow up to 24 hours from the last successful verification during network failures, 503 or 429, subject to earlier session expiry. Explicit sync denial or suspension blocks execution immediately until verified again. Restarting does not extend the grace period. Older installations must sync once after upgrading.

### Restoration and ownership changes

Turning off the requirement also reactivates unrevoked pre-enrollment keys. Revoke obsolete keys first. In Members and devices, only the owner can confirm a restoration. The server restores prior rights without reactivating old device keys or integrations. Check for retained local credentials as described above. Rejoin with the organization ID and the same identity. Unlinked members receive a one-hour single-use invitation. When required, use it for company sign-in and obtain owner approval. Returning to an old issuer requires approval for the original member only. Check object IDs independently. A hash reservation prevents reassignment.

To hand over ownership, confirm the successor with an active session in the same panel. Company sign-in is necessary if configured. The previous owner becomes a member. Suspend departing members and review `loginTransfer` and `loginRestore` events.

**Revoke unused owner keys first.** Any remaining owner key can activate a different issuer during settings recovery. If locked out with a trusted device, run `recover-login.php` on the server with the private connection file and organization ID. For one hour an existing, unrevoked owner device can inspect and retest sign-in settings even if expired. Normal access still requires authentication. Activation ends recovery. Review the deadline in settings and the `loginRecovery` audit event. Keep the connection file and any adjacent `.login-key` outside the web root and separate from database backups. Forward both sign-in routes and suppress request and response secrets in logs.

If no trusted owner device remains, verify the successor independently, back up the database and run the `recover-owner.php` command above on a private server console only. This suspends all previous owners, invalidates their keys and creates a separate owner. Do not log the output. Deliver the one-use code privately to the successor for registration through the Gateway invitation field within one hour. With company login configured, the rescue session also expires one hour after issuance. For a successor who is already a member, the existing identity cannot test a different owner account. Sign in as the existing member on another device. Within the hour, use the rescue owner’s Members and devices panel to confirm the member ID and active session and transfer ownership. Verify access, suspend the demoted rescue account and check `loginTransfer`. For a new successor, test and activate their unregistered company identity before the deadline. Other members must sign in again. Without company login, registration grants a normal owner device. Repeat after verification if lost. Review `ownerSuspended` and `ownerRecovery` in the audit history.

**Review pending approvals after owner recovery.** Unlike a normal transfer, `recover-owner.php` suspends the previous owners without transferring their reserved invitation seats. Pending applications based on their invitations cannot be approved. Reject those applications, verify each recipient and issue fresh invitations as the new owner.

The desktop uses an external browser and an IP loopback listener following [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252). The gateway uses [S256 PKCE](https://www.rfc-editor.org/rfc/rfc7636) with the provider. It returns a single-use, 60-second receipt by a confirmed POST to the local app, which must independently prove possession of its verifier.

# 組織の管理 / Organization operations

## 最初の15分

起動できるアプリと、空のDBを作れる管理者アカウントを用意してください。以下は既存サーバーを使う場合の目安です。データベースの契約や新規プロジェクトの作成は含みません。機密値を画面写真、シェル履歴、チャットに残さないでください。

### PostgreSQL だけで始める

1. 最初の3分で、管理画面から空のデータベースを1つ作成します。既存のデータベースと分け、スキーマと関数を作れる専用ユーザーで接続できるようにします。アプリが別のPCにある場合はサーバー証明書を検証できる接続先と sslmode=verify-full が必要です。
2. 次の3分で、アプリでフォルダを1つ開き、上端の「組織接続」で PostgreSQL を選びます。接続先 URL に専用ユーザーの接続文字列を入れます。「表を用意」→「接続確認」の順に押し、✓ v1 が出ることを確認します。
3. 次の3分で、組織名、表示名、チームを入力します。最初の所有者は招待コードを空欄のまま「端末を登録」を押します。所有者の表示が出れば登録済みです。直結は管理者1人用です。ほかの人に同じURLを渡さないでください。
4. 残り6分で下の動作確認をします。ほかの端末を追加する場合は Gateway または Supabase を選びます。

### Supabase で始める

管理者が貼るのはトークン 1 つ、参加する人が貼るのは招待リンク 1 本です。Supabase のアカウントを持つのは管理者だけで足ります。公式の Supabase にはまだつないで確かめていません。

1. 「組織」で「組織を作る」から Supabase を選び、[トークンのページ](https://supabase.com/dashboard/account/tokens) を開きます。範囲は使う組織のすべてのプロジェクト、期限は 1 時間か 1 日で足ります。権限は次の 6 つです（表示名は Supabase の画面のまま）。

   | 権限                    | レベル         | 使い道                     |
   | ----------------------- | -------------- | -------------------------- |
   | Organizations           | Read only      | 組織の一覧                 |
   | Projects (account-wide) | Read only      | プロジェクトの一覧         |
   | Organization projects   | Read and write | 新しいプロジェクトを作る   |
   | Project settings        | Read only      | 準備と一時停止の状態を見る |
   | Database                | Read and write | 表と関数を用意する         |
   | API keys                | Read only      | 公開鍵を受け取る           |

2. 新しいプロジェクトを作るか、今ある物を選びます。無料プランで動かせるプロジェクトは 2 つまでです。有料の組織では 1 つ増やすと料金がかかることがあるので、作る前に確かめる画面が出ます。今ある物に足すのは `shikaki` スキーマと関数 `public.shikaki_rpc` の 1 つだけで、ほかの表、データ、ログインの設定は変えません。
3. 準備待ち、表の用意、公開鍵の受け取り、所有者の登録まで自動で進みます。途中で止まっても、もう一度トークンを貼れば続きから進みます。中止しても、できたプロジェクトは消しません。
4. 終わったら「メンバー」で招待リンクを作り、本人だけに渡します。リンクは 7 日間、1 回だけ使えます。持っている人は誰でも参加できるので、パスワードと同じように扱ってください。受け取った人は開くか「組織に参加」に貼り、自分の名前と組織を確かめて参加します。渡す相手を間違えた時は、「まだ使われていない招待」から取り消せます。一覧に出るのは名前、チーム、役割、期限だけで、リンクはもう表示できません。

- **トークン**は保存しません。メモリーにだけ置き、終わった時、中止した時、30 分操作がない時、アプリを閉じた時に捨てます。終わったら Supabase で取り消してかまいません。
- **データベースのパスワード**は乱数で作り、表示も保存もしません。自分で直接つなぎたい時は、Supabase の Database の設定で新しく作り直してください。Shikaki はこのパスワードを使わないので影響しません。
- **service_role や secret の鍵**は使いません。一覧に混じって届いても、読む時に捨てます。
- **守り方**: 公開鍵で呼べるのは関数 1 つだけで、表は直接読めません。関数は端末の鍵か招待コードを毎回確かめ、どちらも無ければ何も返さず何も作りません。ログインなしで使えるのは、この方法で作った組織の招待と端末の鍵だけです。同じプロジェクトに Supabase Auth の組織があっても、その招待はログインなしでは使えません。最初の所有者は、トークンで入れた 1 時間・1 回きりの開始コードで登録します。データベースに置くのはどれもハッシュだけです。呼び出しの回数は Supabase の側の制限に任せています。鍵と招待コードは推測できない長さの乱数です。
- **無料プランの一時停止**: 約 1 週間使わないと止まります。Supabase でプロジェクトを開いて「Resume project」を押すと再開します。止まっている間の利用量は各 PC が保管し、再開後に送ります。
- **表を新しくする**: 組織名のメニューの「別の組織に参加」→「組織を作る」→ Supabase でもう一度トークンを貼り、同じプロジェクトと組織を選ぶと、表と関数だけを今の版に合わせます。同じ画面で、この PC を所有者として登録し直すこともできます。この更新で、利用量を日ごとにまとめた表が加わり、今ある記録もまとめ直します。
- **所有者の PC をなくした時**: 別の PC で同じ画面を開き、トークンで所有者として登録します。次に「メンバー」で、なくした PC を登録解除します。所有者はほかの所有者を解除できますが、自分は解除できないので、所有者は必ず 1 人残ります。解除した端末が作った未使用の招待も一緒に取り消します。
- **リンクを開くアプリの登録**: Mac ではアプリが、Windows ではインストーラーが `shikaki://` を登録します。Windows の実機ではまだ確かめていません。開けない時は、リンクを「組織に参加」に貼れば同じです。

#### 手で用意する場合（詳しい設定）

Supabase Auth のメールとパスワードで登録した組織は、これまでどおり動きます。新しく作る時は「詳しい設定」を開きます。

1. 管理者がプロジェクトにメールとパスワードで入れる利用者を用意します。プロジェクト URL、公開鍵、移行用の PostgreSQL 接続文字列を区別します。
2. 接続先 URL（末尾の /rest/v1 は不要）、公開鍵、メール、パスワードを入れます。管理者だけが「移行専用 PostgreSQL URL」に証明書検証付きの接続文字列を入れ「表を用意」を押します。SQL エディターから server/legacy 全文を実行しても構いません。
3. 「接続確認」で ✓ v1 を確かめ、組織名、表示名、チームを入れて「作成」を押します。ほかの人は自分のログインと、所有者が発行した招待コードを使います。招待コードなしで登録すると別の組織になります。
4. 同じプロジェクトをトークンの方法でも使えます。この方法で作った組織の登録や招待のしかたは変わりません。先にトークンだけで使い始めたプロジェクトでは、ログインした利用者も、招待か開始コードなしには組織を作れません。

### 動作確認と集計

- 組織画面を閉じ、AI を 1 つ選び、短い依頼を送信します。フッターの送信項目と待ち件数を確認し、待ちが0になったら用途の候補を1つ選びます。組織接続で回数が1増え、用途が反映され、単価がない時に不明と表示されれば成功です。失敗時は接続先と「監査記録」を確認し、再送まで30秒待ちます。
- 費用のグラフは選択期間と直前の同日数を比較します。来月は直近30日の日平均×来月の日数、今月の予算警告は当月の日平均×当月の日数です。見込みは組織全体で、検索条件には連動しません。利用初期の推計は過小になり得ます。5回以上のうち失敗が20%以上のAIとモデルを知らせます。30日利用のない登録端末（取り消し・閲覧者を除く）を表示します。未使用の判定には30日以上の保存が必要です。
- Gateway の GET /v1/usage に閲覧端末の鍵を Authorization の Bearer として送ると、本文を含まない rows、spent、version を返します。別連携用には閲覧者専用の招待を作り、連携側で十分長い乱数の device を生成し、POST /rpc の register に invite と一緒に渡して登録します。鍵は連携側の秘密保管庫に置き、不要になったら端末を取り消します。外部接続は必ず HTTPS に限定します。

### 試験範囲

空の専用クラスタに authenticated ロールを用意し、TEST_DATABASE_URL を指定してビルド後に node test/setup.ts を実行します。作成権限が必要です。ランダム名のDBを2個順に作り、移行・確認・所有者登録・同期・集計・招待・登録・失効を検査し、作成したDBだけを削除します。Supabase の認証と HTTP 層はローカルの代替です。トークンと招待リンクの経路は test/keyed.test.ts、test/founding.test.ts、test/supabase.ts が、Management API の代替と本物の PostgreSQL で確かめます。公式環境と初見の人の所要時間は未確認です。

### Quick start

Allow about 15 minutes with an existing empty database. Open a folder and choose Organization. For solo PostgreSQL, enter a dedicated connection URL with verified TLS, migrate and check for v1. For Supabase, choose Create an organization, then Supabase, and paste an access token with the six permissions listed above; an expiry of one hour is enough. Shikaki makes a project or adds its own schema and one function to an existing one, fetches the public key and registers you as owner. The token stays in memory and is dropped at the end, and the random database password is neither shown nor stored. You can reset it at Supabase. Everyone else opens or pastes one invite link, which works once within 7 days and needs no Supabase account. Unused invites are listed without their links and can be withdrawn. If an owner loses a computer, register another one as owner with a token and revoke the lost one. Owners can revoke each other but never themselves. Invites of organizations that use Supabase Auth still require a sign-in, even in the same project. Organizations that use Supabase Auth keep working and are set up under Details. None of this has been tried against the real Supabase yet. Try a local README search, wait for delivery and mark the latest useful outcome. Confirm the change in the overview. The next-month projection uses the last 30 UTC days. The gateway exposes GET /v1/usage for a registered bearer device. Use a dedicated viewer over TLS and revoke when no longer needed. The local rehearsal uses two fresh databases with a simulated Auth and HTTP layer for Supabase.

## 構成

推奨構成は Node と PHP CLI を含む Gateway と PostgreSQL 17 です。引き継ぎ、スキル・ツールの配布、組織 OAuth を共通のスキーマ 2 で提供します。既存の直結版の表とは独立しています。直結版の利用者を自動で移しません。新しい組織で試し、既存環境を保持してください。

1. サーバーで Node 24 と Docker Compose v2 を用意。独立した長い乱数を SHIKAKI_PG_PASSWORD と SHIKAKI_BOOTSTRAP に設定。SHIKAKI_CONFIG はソースや公開領域の外の未使用の絶対パスにします。設定は履歴に残さず秘密管理機能で渡します。
2. 初回だけ `node server/compose.mjs` で専用の接続ファイルを作り、DB とは別に保管。コンテナの node（UID 1000）にのみ読み取りを許可します。`docker compose config --quiet`、`docker compose up -d --build` を実行します。ホストの待受は 127.0.0.1:8787 で DB は公開しません。外部接続には HTTPS とサイズ・回数制限を設定したリバースプロキシを用意します。
3. 下記の所有者登録後、SHIKAKI_BOOTSTRAP を外して `docker compose up -d --force-recreate gateway`。組織 UUID に対応する apps を[登録手順](INTEGRATIONS.md)に従って接続ファイルへ加え、鍵を保持したまま再作成します。DB 利用者の秘密を変える際は DB 本体と接続ファイルの両方を変更します。

### Compose の前に中継を置く

**外部に開く前に接続元を確認してください。** 中継のアドレスが `limits.trustedProxies` にないと、その中継を通る全員が1つの接続元に数えられます。外からログイン用の入口に既定の毎分120回の要求が届くだけで、次の集計期間まで全員のログインが HTTP 429 で止まります。要求が毎分続けば、新規ログインも再ログインも繰り返し止まります。

[同梱の compose.yml](../compose.yml) では `db` と `gateway` が既定のブリッジネットワークに参加します。ホスト上の Caddy や nginx の転送先は `127.0.0.1:8787` です。`gateway` コンテナから見た直前の接続元は別の IP になることがあります。次のコマンドでネットワーク名とブリッジのゲートウェイ IP を調べます。

```sh
docker inspect --format '{{range $name, $net := .NetworkSettings.Networks}}{{println $name $net.Gateway}}{{end}}' "$(docker compose ps -q gateway)"
```

1. たとえば表示が `shikaki_default 172.18.0.1` で、その IP から中継の通信だけが届く場合、ホストの `SHIKAKI_CONFIG` が指す既存の JSON に `"limits":{"trustedProxies":["172.18.0.1"]}` を加えます。既存の `limits` があればその中に統合し、DB 設定や `vaultKey` を保持してください。Compose がこのファイルを `/run/secrets/connection` として読み込ませます。
2. 中継で利用者の実際の IP を `X-Forwarded-For` に設定し、`docker compose up -d --force-recreate gateway` で設定を反映します。Cloudflare を経由する場合は [中継の信頼範囲と検証手順](HOSTING.md) も確認してください。
3. 隔離した検証環境で一時的に `limits.logins` を `1` にし、再作成後の同じ60秒枠内に、中継経由で `GET /signin?state=probe` を回線 A から2回、出口 IP の異なる回線 B から1回送ります。IPv6 では異なる `/64` を使います。無効な試験値なので、期待する応答は **403 → 429 → 403** です。B も429なら枠が分かれていません。元の上限に戻し、再作成してください。

**実環境では未確認です。** 同梱構成に固定のサブネットや中継サービスはありません。上の IP は候補の例です。Docker の環境やネットワークの再作成で変わり得るため、設定後は必ず回線を分けて確認してください。

### 端末の登録

1. デスクトップの組織接続で Gateway、URL、初期管理用の鍵を入力し、接続確認をします。Gateway は起動時に表を用意します。必要なら管理者が「表を用意」を再実行します。
2. 組織名、表示名、チームを入れて登録すると所有者になります。メンバー用に表示名、チーム、役割を決め招待コードを発行します。接続先がこの PC だけを指す時（localhost など）は、ほかの人から開ける https の URL を入れるとリンクになります。コードだけも渡せます。初期管理用の鍵は渡しません。招待は7日有効で一度限りです。
3. 参加者は同じ接続先と招待コードで登録します。役割と名前は招待側が指定します。端末 ID ごとに秘密を発行し、サーバーはハッシュだけを保存します。切断はローカル鍵と未送信分を消します。紛失時には管理画面で登録解除します。所有者端末の復旧には管理者による DB 操作が必要です（トークンで用意した Supabase の組織は[上の手順](#supabase-で始める)で戻せます）。単独所有者が切断する前にバックアップを取ります。
4. メンバーは自分の端末分を、閲覧者は組織集計を表示します。閲覧者は組織接続中の実行不可。管理者は利用者を招待・解除し方針を変更できます。管理者の招待・解除は所有者のみです。

PostgreSQL 直結は単独管理者専用です。リモートでは `sslmode=verify-full` を使います。Supabase では、トークンで用意した組織は公開鍵と端末鍵だけで関数を 1 つ呼びます。Supabase Auth で登録した組織は、認証 JWT と端末鍵に紐付いた同じ関数を呼びます。トークンと管理 URL は保存しません。RLS と実行権限は [SQL](../server/legacy) を参照。版 1 以外を検出したらバックアップし、対応版のアプリと移行を確認してください。破壊的な自動変換はしません。

## 集計と共有

「アーティファクト」の共有は、利用記録の同期とは別の操作です。送信者が宛先と版を確認して送信すると、Gateway はその版の本文と名前、形式、版番号を引き継ぎのデータとして保存します。利用記録に会話本文を含めない設定でも、明示して共有した内容は相手に届きます。利用記録の保存期間を短くしても、受け取った人のコピーは消えません。組織の共有を使う場合は、送受信するアプリと Gateway の両方を対応版に更新してください。

**同期が成功しても集計に入らない記録があります。** 受け付けた時点でサーバー時刻より5分を超えて先の記録は除外されます。端末の時計が進んでいる場合は自動時刻合わせを確認してください。また、実行時に権限があっても、未送信のまま閲覧者へ変更され、同期時点で実行権限がなければ、その記録は集計されません。除外分は端末に件数だけが表示され、同期成功後は自動で再送されません。

- 利用量カードを氏名、チーム、番号、モデル、日付などで検索し CSV に書き出せます。日付と月の境界は UTC。プロジェクト番号は端末ローカルです。月額は判明した金額の合計です。未知を含む行の費用は不明になります。
- 許可リストはカンマ区切り、空は制限なし。月の警告・上限は USD で0が無効。価格の例は `{"OpenAI/model-id":[1.25,5]}`、百万入力・出力トークンの順です。新規取り込み時点の単価を使います。端末は直近の方針と判明済み月額で判定し、並行実行や障害時には上限超過があり得ます。端末で直接起動した外部プログラムの監視は行いません。
- 指示・スキルは共有テキスト、プラグイン・テーマは共有 URL として参照できます。自動適用しません。配布物を別途検証し設定から取り込みます。
- 初期状態は本文なし。組織の方針と本人の両方が承諾したときのみ指示・応答の各先頭16,000文字を含めます。本文へ貼り付けたファイルや応答中のコードも該当します。本人が解除すると保留中の本文を消し、組織が解除するとサーバー上の当該組織の本文も消去します。
- PostgreSQL・Supabase の直結を更新する場合は、バックアップ後に管理者が「表を用意」を再実行して同期関数を更新してください。閲覧者の記録や形の悪い記録が混じっても、現在の権限と方針が返ります。除外した記録は件数だけ表示します。停止済み端末の同期には停止の通知だけを返し、端末は通知を受け取るとその組織の端末鍵と受信箱を消去します。[停止しても連携鍵が端末に残る場合](LOGIN.md)も確認してください。
- 同期時の障害ではローカルに保留し30秒間隔で再試行します。イベント UUID が重複を防ぎます。保存期間は既定90日、操作・同期時に期限を過ぎた利用記録を削除します。監査ログは別管理です。定期的に pg_dump でバックアップし、別環境で復元を試します。停止は `docker compose down`。ボリュームは保持します。

## English

Use independent random SHIKAKI_PG_PASSWORD and SHIKAKI_BOOTSTRAP values. Set SHIKAKI_CONFIG to a new absolute path outside the checkout and web root. Run `node server/compose.mjs` once. Back up this file including the vault key separately. Allow the container user (UID 1000) to read it. Remove the bootstrap variable and recreate the gateway after registration. To start, run `docker compose up -d --build`. PostgreSQL has no published port. Put the loopback gateway on port 8787 behind TLS with request size and rate limits. Check connectivity and register the first owner with the bootstrap secret. The gateway migrates on startup. Issue one-use, seven-day invitations per device. Never share database or bootstrap credentials. Revoke lost devices. Back up before disconnecting the sole owner. Disconnect removes the local credential and pending events. Owner recovery requires database administration.

### Reverse proxies in front of Compose

**Check the client address before allowing external traffic.** If the proxy is missing from `limits.trustedProxies`, everyone behind it counts as one source. Just 120 external requests to sign-in endpoints in a minute can exhaust the default allowance and block everyone’s sign-in with HTTP 429 until the next window. Repeated traffic can keep blocking new and returning users.

The [bundled compose.yml](../compose.yml) attaches `db` and `gateway` to the default bridge. A host running Caddy or nginx forwards to `127.0.0.1:8787`. The container may see the bridge gateway as its immediate peer. Check the network name and gateway IP with this command.

```sh
docker inspect --format '{{range $name, $net := .NetworkSettings.Networks}}{{println $name $net.Gateway}}{{end}}' "$(docker compose ps -q gateway)"
```

1. For example, if the output is `shikaki_default 172.18.0.1` and only proxy traffic can arrive from that address, merge `"limits":{"trustedProxies":["172.18.0.1"]}` into the existing JSON at `SHIKAKI_CONFIG` on the host. Preserve other limits, database settings and `vaultKey`. Compose mounts the file at `/run/secrets/connection`.
2. Set `X-Forwarded-For` to the actual client IP at the proxy. Run `docker compose up -d --force-recreate gateway`. See [proxy trust and verification](HOSTING.md) for Cloudflare and other configurations.
3. In an isolated test deployment, temporarily set `limits.logins` to `1` and recreate the gateway. Within one fresh 60-second window, send `GET /signin?state=probe` through the proxy twice from network A and once from network B. Use distinct public IPv4 addresses or different IPv6 `/64` networks. The test state is invalid. Expect **403 → 429 → 403**. A 429 from B means the quotas are still shared. Restore the original limit and recreate the gateway.

**The live proxy path is unverified.** Compose specifies no fixed subnet or proxy service. The example IP is a candidate. Repeat the two-network check after network changes.

### Usage and synchronization

Sharing an artifact is a separate action from syncing usage. When the sender reviews a version and sends it to a recipient, the gateway stores its body, title, format and version number in a handoff. Explicitly shared content reaches the recipient even when transcript collection is off. Reducing usage retention cannot remove a recipient’s copy. Update the sender, recipient and gateway to versions that support artifact sharing.

A successful sync can still exclude events. An event timestamp more than five minutes ahead of server time at receipt is skipped. Check automatic time synchronization on the device. If someone becomes a viewer before sync, their pending events are excluded from the totals even for work done before the role change. The desktop shows the skipped count and does not automatically resend those events after a successful sync.

For an existing direct PostgreSQL or Supabase installation, back up the database and rerun the migration as administrator to update the sync function. Sync returns current access and policy even when it skips invalid or unauthorized events. Only the skipped count is displayed. A revoked device receives only a revocation notice and clears local credentials and inbox data for that organization on receipt. See [when local credentials can remain](LOGIN.md).

Direct PostgreSQL is for a solo administrator. Require verified TLS remotely. At Supabase, an organization made with a token is called with the public key and the key of a device only. One that uses Supabase Auth adds its sign-in. Neither the token nor a migration URL is stored. Roll back through a tested backup if schema versions diverge.

Members see their own device, viewers can read organization totals, administrators can invite and revoke ordinary users, and owners manage administrators. Filter the UTC report and export CSV. Prices use provider/model keys with USD per million input and output tokens. Unknown costs remain unknown. Monthly limits use known synchronized costs. Offline or concurrent activity can exceed them. The policy controls managed runs and does not police external shells.

Share instructions and skills as reference text and extensions as reviewed links. Prompt and response collection requires both parties to opt in. Each field is capped at 16,000 characters. Pasted files may be included. Opting out clears pending content. Disabling collection for the organization clears stored content. Failed uploads retry every 30 seconds by UUID. Usage expires at the next sync or operation after the retention period, 90 days by default. Audit records are separate. Back up with pg_dump and rehearse restoration. Stop with `docker compose down` to preserve the volume.

![組織の利用量と送信項目 / Local PostgreSQL test with synthetic data](images/organization.png)

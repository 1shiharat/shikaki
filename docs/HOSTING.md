# 共用サーバー / Shared hosting

2026-12-27 に確認したエックスサーバーの公開資料。契約先での動作は未確認。

- [PHPの切替](https://www.xserver.ne.jp/manual/man_program_php_ver.php) には8.2～8.5を含む。PHP 8.2以上、PDO mysql、HTTPS が必要。
- [データベースの仕様](https://www.xserver.ne.jp/manual/man_db_spec.php) と[提供バージョン](https://www.xserver.ne.jp/support/faq/service_db_version.php)にある MariaDB 10.11 は対象。旧 MySQL 5.7 と MariaDB 10.5 は対象外。外部から直接DBに接続できるかとDB同時接続の具体的な上限は資料内で確認できなかった。設計上、外部DB接続は不要。
- [容量の目安](https://www.xserver.ne.jp/support/faq/service_db_capacity.php)は1DBあたり5GB。[負荷による503](https://www.xserver.ne.jp/support/faq/service_hp_trouble_503.php)にも注意。大規模な台帳は専用環境を推奨。
- [Cronの設定](https://www.xserver.ne.jp/manual/man_program_cron.php)と[.htaccessの編集](https://www.xserver.ne.jp/manual/man_server_htaccess.php)の案内がある。個別のディレクティブの許否は設置時に確認する。

## 導入 / Install

1. Node 24 でリポジトリから `npm run hosting` を実行。out/hosting.operator.txt は手元の安全な場所に残す。サーバーへ送らない。専用の空のDBを作り、そのDBだけの作成・読み書き・削除権限を用意。
2. ドメイン専用の公開ディレクトリ直下に public の**中身**を配置し、その公開ディレクトリと同じ階層に private を置く。隠しファイルも含む。private は PHP だけが読み書きできるようにする。公開ルート内への設置は拒否される。アクセスログに本文を収集しない。HTTPSを有効にしキャッシュを切る。
3. HTTPSでルートを開き、手元の運用コード、パネル記載のDBホスト・名前・ユーザー・パスワード、組織と自分の表示名を入力。接続・表作成・登録を実行。表示された招待コードを1時間以内にデスクトップの Gateway で使用。URLは /rpc を付けない。登録後の再利用と導入画面の再表示は拒否される。
4. 未認証でルートと /private/connection.json と /connection.json が拒否されることを別のブラウザで確認。公開別名、シンボリックリンクや他ドメインの公開先も点検する。招待した端末から報告・撤回を試す。サーバーの制限を超えないよう利用者数を増やす前に応答と使用量を確認。
5. 更新前に利用を止め別途DBの控えを取る。新しいPHPと静的ファイルだけ差し替える。/maintain で運用コードを入れて控えと更新を実行。失敗時にはデータを戻す。手動復元は RESTORE と入力し直前の控えで全組織を置き換える。追加表は残る。大きなDBは[オフライン移行](DATABASES.md)を使う。

Keep the adjacent out/hosting.operator.txt offline. Upload only the contents of public to the HTTPS document root and put private beside that root. Enter the operator code and database details on the installation page. Redeem the owner invitation within one hour. Verify denied access to private files. Back up before changing files. Use /maintain during downtime. The desktop never needs the database password. No live hosting provider was tested.

## 常駐版 / Persistent gateway

Node 24 と同じホストにPHP CLIとPDOドライバーを用意。`npm ci` と `npm run build` 後、公開領域外に置いた[接続用JSON](DATABASES.md)のパスを SHIKAKI_CONFIG、設置者だけの乱数を SHIKAKI_BOOTSTRAP、SHIKAKI_BIND を 127.0.0.1 に設定し `node dist/server/index.js` を実行。認証情報は引数に入れない。TLS終端の後ろだけで運用する。管理者の初回登録後は起動時に移行が不要なら SHIKAKI_BOOTSTRAP を外す。常駐窓口は PHP 版と同じ実装を使い、接続ファイルがなければ起動しない。

## 小分けの処理 / Background work

認証済みの呼び出しでも期限切れの掃除、利用集計の照合、予定の受け渡しが進む。呼び出しがない時にも進めるには、パネルで使用中のPHP CLIの絶対パスと private/cron.php の絶対パスを指定し毎分起動する。常駐版では SHIKAKI_CONFIG を同じファイルに設定。端末が受け取るまで予定の通知はサーバー側に残る。実行は担当者の端末から行う。

Run private/cron.php with PHP CLI every minute if available. Otherwise authenticated traffic advances maintenance. A quiet server may deliver scheduled items late.

## 組織でログインを必須にする / Require sign-in

[所有者向けの設定と復旧手順](LOGIN.md)に従い、Google Workspace、Microsoft Entra ID または OpenID Connect を設定する。PHP では .htaccess を含めて更新し、Node の前段では /signin と /signed-in を同じ窓口に転送する。設定前には招待だけで参加できる。直結は強制できない。

Use [organization sign-in](LOGIN.md) for both gateways. Update the PHP rewrite rules and forward both sign-in paths. Require sign-in before distributing invitations.

## 旧版の手入力での招待 / Legacy manual invitation

未設定のときは /login を案内しない。有効化は運用者だけが行う。公開領域外の接続JSONの oidc に次を設定する。PHP curl と OpenSSL が必要。

- issuer, authorize, token は信頼する発行元の HTTPS URL。clientId, clientSecret, publicKey は自組織登録の値と RS256 検証用の公開鍵 PEM。鍵の更新時は入れ替える。callback は HTTPS の /callback と完全一致させる。
- tenant は参加先の組織UUID、inviter は対象の units に招待する権限だけの専用端末の登録鍵。domain は小文字。管理するドメインの _shikaki のTXTレコードに shikaki= と issuer + / + clientId + / + tenant の SHA-256 の小文字16進表現を続けて設定。
- この OIDC 経路は参加コードの手入力専用。運用者が oidc 内に `"manualConsent": true` を明記した場合だけ有効。/login を自分で開き、本人確認後に依頼者、組織、自分のメールアドレス、権限を確認して表示ボタンを押す。5分限りの参加コードを自分の Gateway に入力する。覚えのない依頼は画面を閉じ、誰にも番号を渡さない。URLや認可コードをログに出さない。再参加の禁止は発行元の利用者無効化も併用する。公開鍵を固定し、単一audかつIDトークンに確認済みメールがある組織用。実IdP・公開DNSは未確認。

Legacy manual enrollment requires explicit `oidc.manualConsent`. Only request the one-use code from the same browser after checking the inviter, organization, email and membership. Never forward it. This setting is independent of manual OAuth.

[OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) と [OAuth Security BCP](https://www.rfc-editor.org/rfc/rfc9700.html) を参照。

## 週次の通知 / Weekly summary

初期状態では送信しない。組織の所有者と設置者が宛先を確認し、非公開の設定ファイルの summaries に組織IDをキーとして actor（現在の所有者の端末ID）と url（送付先の固定HTTPS URL）を設定した場合に限る。ブラウザから送り先を指定できない。自分たちで管理する宛先だけを登録し、鍵をURLに含めない。cron.php で前週月曜から日曜の UTC 日次集計を組織全体の1行にまとめる。少数抑制後に残らなければ送らない。個人名・本文・内訳は送らない。

同じ週の二重送信を避けるため送信前に監査に記録し、失敗時は標準エラーに通知する。到達は監査だけでは確定しない。受け手で Idempotency-Key を照合し不明時は画面の期間とCSVで再確認する。無効化は設定の当該項目を外す。受け手の実環境への送信は未確認。

Configure summaries per organization in the private operator file only after confirming the fixed HTTPS receiver and current owner ID. The CLI cron sends one suppressed aggregate for the last complete UTC week. Delivery is at most once. Reconcile ambiguous outcomes with the receiver before taking further action.

## nginx と回数制限 / nginx and request limits

専用の TLS サーバーの server ブロック内に設定する例。サーバー証明書、FastCGI ソケット、公開ルートは環境に合わせる。上位の location 設定で別の PHP ファイルを実行できないことを確認する。private ディレクトリと運用コードへの alias は作らない。クエリを含むログを残さない。

```nginx
root /srv/shikaki/public;
access_log off;
client_max_body_size 4m;
location = /setup.css { try_files $uri =404; }
location ~ ^/(?:index[.]php|rpc|v1/usage|maintain|login|signin|signed-in|oauth|callback)?$ {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root/index.php;
    fastcgi_param HTTPS on;
    fastcgi_pass unix:/run/php/php-fpm.sock;
}
location / { return 404; }
```

### 回数制限 / Request limits

両窓口とも60秒ごとに集計し、超過時に HTTP 429 と Retry-After を返す。登録済み端末の RPC と利用状況取得は組織と端末の利用者 ID ごとに数える。登録、ログイン、無効な資格情報などは接続元ごとの別枠。IPv6 は /64 ごとにまとめる。接続元の表が満杯なら最初の項目を外す。Node はプロセス内で集計し、端末の失効は毎回 RPC 側で確認する。PHP は private/rates を排他更新し、壊れた場合は集計を作り直す。バックアップからは除外する。

公開領域外の接続 JSON にある `limits` の既定値を示す。件数は正の整数。Node では設定変更後に再起動する。

```json
{"limits":{"device":600,"anonymous":600,"logins":120,"totalLogins":12000,"peers":4096,"trustedProxies":[]}}
```

`device` は認証済み端末、`anonymous` は未認証の接続元、`logins` は接続元ごとのログイン要求、`totalLogins` は全体のログイン要求、`peers` は接続元表の件数（最大16,384）です。本人確認の前に接続元の枠を確保し、確認できたら枠を返します。同じ集計期間内は端末の枠を直接使います。枠が尽きると初見の端末は次の期間まで待ちます。認可は毎回確認します。

組織ログインは `startLogin`、`/signin`、`/signed-in` の3回を数えます。`/login` も同じ枠を使います。既定は接続元ごとに毎分120回、全体で毎分12,000回です。[未完了のログインの上限](LOGIN.md)は別に適用されます。Node 版は6件実行中に最大24件を受付順に最長2秒待たせます。回数超過は429、混雑や DB 障害は503で、どちらも `Retry-After` を返します。

Both gateways count requests in 60-second windows. The first lookup reserves an anonymous slot. A verified device gets that slot back and uses its own allowance for the rest of the window. Every RPC still checks access. Each company sign-in uses three requests (`startLogin`, `/signin` and `/signed-in`). `/login` shares that quota. Defaults are 120 per source and 12,000 in total per minute. [Pending sign-ins](LOGIN.md) have a separate limit. Node runs six workers and queues up to 24 requests in order for at most two seconds. Respect `Retry-After` on 429 for limits and 503 for overload or database failures.

### 中継の信頼範囲と確認手順

**未設定だと、同じ中継を通る全利用者が1つの接続元として扱われます。** 外からログインの入口に毎分120回の要求が続くと、既定の枠が毎分埋まり、全員がログインできなくなるおそれがあります。前段でも要求の大きさ・回数・同時接続数を制限してください。

- `trustedProxies` には、実際の接続元を保証できる中継の IP だけを個別に指定します。窓口は直前の接続元が信頼済みのときだけ `X-Forwarded-For` を右からたどり、最初の未指定 IP で止めます。IPv4 は1アドレス、IPv6 は同じ `/64` で1枠です。ネットワーク全体を信頼せず、中継を迂回して接続できないようにします。
- ホスト上の Caddy や nginx が直接利用者を受ける場合、外から渡されたヘッダーを破棄し、実際の接続元を設定します。Cloudflare 経由では、まず Cloudflare から自分の配信元への接続を認証し、直通を遮断します。その上で管理下の中継が検証した利用者 IP を `X-Forwarded-For` に設定します。Shikaki 自身は `CF-Connecting-IP` を読みません。
- [同梱の Compose](../compose.yml) では `127.0.0.1:8787` はホストの待受先です。`docker inspect --format '{{range .NetworkSettings.Networks}}{{println .Gateway}}{{end}}' "$(docker compose ps -q gateway)"` で既定のブリッジのゲートウェイ IP を調べます。たとえば `gateway` がその中継からの通信だけを `172.18.0.1` から受けるなら、ホスト側の `SHIKAKI_CONFIG` の JSON に `"limits":{"trustedProxies":["172.18.0.1"]}` を統合します。別のコンテナから `gateway:8787` に直接転送する構成なら、その中継コンテナの実際の IP を使います。`127.0.0.1` を指定するのは、窓口から見ても直前の中継がその IP の場合だけです。
- **Docker と実際の中継を通した動作は未確認です。** IP は固定されていません。[Compose の設定](SERVER.md)を参照し、ネットワークや中継を作り直した後も確認してください。

**検証環境だけで行う確認**

1. 元の値を控え、`limits.logins` だけを一時的に `1` にします。Compose では `docker compose up -d --force-recreate gateway` で反映します。前段のキャッシュを切り、窓口に要求が届くことを確認します。
2. 同じ60秒枠内に中継経由で `GET /signin?state=probe` を回線 A から2回、別の出口 IP の回線 B から1回送ります。IPv6 では異なる `/64` を使います。実際の認証情報は不要です。
3. **A の1回目は403、2回目は429、B は403** が期待値です。403は無効な試験値が窓口まで届いた印です。B も429なら直前の IP とヘッダーの設定を確認します。A の2回目が429でなければ、反映先と集計期間を確認します。確認後は必ず元の値に戻して再反映します。

### Proxy trust and verification

**All users behind an unlisted proxy count as a single source.** At the defaults, 120 external requests per minute to the sign-in endpoints can consume that shared allowance every minute and prevent everyone from signing in. Limit request size, rate and concurrency at the edge too.

- List only the exact IPs of proxies you control in `trustedProxies`. The gateway starts with its immediate peer and follows `X-Forwarded-For` from right to left only while each hop is trusted. It stops at the first unlisted IP. One IPv4 address or one IPv6 `/64` counts as a source. Restrict direct access and avoid trusting entire networks.
- When Caddy or nginx accepts clients directly, replace incoming forwarding headers with the actual client IP. With Cloudflare, authenticate the Cloudflare connection to your origin and block direct access first. Have the trusted proxy set `X-Forwarded-For` to the verified visitor address. Shikaki does not read `CF-Connecting-IP` itself.
- In the [bundled Compose configuration](../compose.yml), `127.0.0.1:8787` is the host listener. Run `docker inspect --format '{{range .NetworkSettings.Networks}}{{println .Gateway}}{{end}}' "$(docker compose ps -q gateway)"` to find the default bridge gateway IP. If `gateway` sees only the proxy at `172.18.0.1`, merge `"limits":{"trustedProxies":["172.18.0.1"]}` into the host’s `SHIKAKI_CONFIG` JSON. A proxy container forwarding directly to `gateway:8787` needs its own container IP listed instead. Use `127.0.0.1` only if the gateway actually sees its trusted peer there.
- **The live Docker and proxy path is unverified.** Addresses can change. See [Compose setup](SERVER.md) and repeat the check after recreating the network or proxy.

**Check in an isolated test deployment**

1. Record the original limit. Temporarily set only `limits.logins` to `1`. For Compose, apply it with `docker compose up -d --force-recreate gateway`. Disable caching and confirm requests reach the gateway.
2. Within one fresh 60-second window, request `GET /signin?state=probe` through the proxy twice from network A and once from network B. Use distinct public IPs or different IPv6 `/64` networks. No credentials are needed.
3. Expect **403, then 429 on A and 403 on B**. The invalid test state causes the 403. If B also gets 429, check the immediate peer IP and forwarded header. If A’s second request misses the limit, check the active configuration and time window. Restore the original limit and reapply the configuration.

### 同期応答と端末の動き / Sync responses and desktop behavior

| Condition | HTTP | Retry-After | Desktop | 端末の処理 |
|---|---:|:---:|---|---|
| malformed | 400 | no | probe | 記録を保留し、記録なしで一度だけ権限と方針を再確認 |
| denied | 403 | no | block | 同期で再確認できるまで実行と組織連携を止める |
| unavailable | 503 | yes | grace | 保存した鍵や記録を維持し、期限内だけ継続 |
| limited | 429 | yes | grace | 保存した鍵や記録を維持し、期限内だけ継続 |
| revoked | 200 | no | erase | 停止・退職が明示されたら実行を止め、該当組織の連携鍵と受信箱を消去 |

通信断は503と同じ扱いで、猶予は最終確認から24時間か端末期限の早い方まで。記録単位の不備は400にならず、同期応答に除外件数だけを添える。再確認で以前の拒否を解除できるのは成功時だけ。

A malformed request triggers one empty sync to refresh policy while preserving queued data. Connectivity loss follows the 503 rule. Grace ends at session expiry or 24 hours after verification, whichever comes first. Only successful verification clears a denial. Individual invalid events are skipped and counted in a successful sync.

# 組織の保存先 / Organization storage

2026-12-27 参照。下限は実装の対象範囲。提供元のサポート期限とは別。サポート期間内の更新版を選ぶ。

|PDO|対象|実際に試した版|確認先|
|---|---|---|---|
|pgsql|PostgreSQL 14以上、UTF8|17.12|[各版の期限](https://www.postgresql.org/support/versioning/)|
|mysql|MySQL 8.0以上|8.4.4|[LTS](https://dev.mysql.com/doc/refman/8.4/en/mysql-releases.html)・[InnoDB索引長](https://dev.mysql.com/doc/refman/8.0/en/innodb-limits.html)|
|mysql|MariaDB 10.6以上|11.4.14|[版の方針](https://mariadb.org/about/#maintenance-policy)・[JSONの違い](https://mariadb.com/docs/server/reference/data-types/string-data-types/json)|

下限未満はDDL前に拒否。utf8mb4_bin と InnoDB を指定し、日本語などは値に保持。索引は固定形式のASCIIで最長176文字。UTCの日とミリ秒、JSONテキストで揃える。APIで認証後、組織の行をロックし更新する。権限はサーバーで確認するため、DBの接続情報は運用者だけが持つ。従来のPostgreSQL直結とSupabase用スキーマは別系統。Supabase は招待リンクで複数人が使える。PostgreSQL 直結は管理者1人用。

## DB間の引っ越し / Offline transfer

新方式のサーバー間専用。書き込みを止める。公開領域外に dsn, user, password のJSONを所有者のみで用意。例は dsn が mysql:host=localhost;dbname=studio または pgsql:host=localhost;dbname=studio。出力にも個人情報が含まれるため鍵と同等に保護する。

```sh
cd hosting/private
php transfer.php /private/source.json export /private/snapshot
php transfer.php /private/target.json upgrade
php transfer.php /private/target.json import /private/snapshot
php transfer.php /private/target.json export /private/verified
cmp /private/snapshot /private/verified
```

Stop all writers first. Import requires an empty destination. Compare counts and the entire re-export before switching traffic. The SHA-256 footer detects damage, and does not authenticate the source. Keep the source until acceptance. The test in test/hosting/storage.php resets only dedicated shikaki_test databases.

## 集計の復元 / Rebuild

停止中に控えを取り、CLIで `php hosting/private/transfer.php /path/to/connection.json rebuild` を実行する。利用記録を500件単位で読み、日次集計を組織ごとに1トランザクションで再計算する。途中で失敗した組織には前の数字が残る。成功した組織を含め何度でも実行できる。元の記録の保存期限を越えた項目は復元できない。

Take a backup and pause traffic. Run the rebuild command above as the database operator. The command replaces daily counters from retained raw events. Transactions commit per organization. Compare reports before resuming service.

## 隔離して試験する / Reproduce the storage suite

**専用 DB の表を削除して作り直す。** 運用データのある環境では実行しない。Node 24、Electron の画面を開ける環境、PHP CLI と PDO の pgsql・mysql、curl、sodium を用意する。3 種類の DB をそれぞれ専用の Unix ソケットで起動し、各サーバーに UTF8 または utf8mb4 の空の shikaki_test と、その中だけで表や索引の作成・削除と読み書きができる試験利用者を用意する。

TEST_PDO_DIR はリポジトリ外の所有者専用ディレクトリを指す。次の 3 ファイルをモード 0600 で作り、dsn、user、password の 3 つの文字列を持つ JSON オブジェクトを入れる。下表の絶対パス、ポートと利用者情報は試験環境に合わせる。PostgreSQL はソケットの親ディレクトリを指定する。

|ファイル|dsn の例|
|---|---|
|pg.json|pgsql:host=/tmp/test-db/pg;port=5432;dbname=shikaki_test|
|mysql.json|mysql:unix_socket=/tmp/test-db/mysql.sock;dbname=shikaki_test|
|maria.json|mysql:unix_socket=/tmp/test-db/maria.sock;dbname=shikaki_test|

npm run build の後に npm run test:hosting を実行する。ログイン試験では openssl コマンドでローカル試験専用の証明書を作成する。3つの DB と両窓口の組み合わせごとにデスクトップから模擬の発行元を使う。移行と DB 間の転送、導入時の画面、2 つの窓口を通した権限、再集計、週報、予定、認証の順に検査する。試験終了後に専用サーバーを停止する。大規模計測だけは別 DB を新規に作る権限が要るため [手順](PERFORMANCE.md) を別にしている。

Use three disposable socket-only servers and an empty shikaki_test on each. Set TEST_PDO_DIR to a private directory containing the three JSON files above with dsn, user and password. Run npm run build followed by npm run test:hosting. The login suite needs the openssl command with -addext to generate a temporary local certificate. It runs the desktop against a simulated issuer for both gateways on all three engines. The suite drops tables. Never use a production database or secrets. The scale benchmark requires separate database creation privileges.

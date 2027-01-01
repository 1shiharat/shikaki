# 自分のサーバー / Persistent gateway

## 最初の管理者になる

先に [個人版](personal.md) を開いておく。最初は同じPCで、外から接続できない状態で試す。

1. Node.js 24、npm、PHP 8.2 以上の CLI、[対応するDB](../DATABASES.md) を用意。php -m で PostgreSQL なら pdo_pgsql、MySQL と MariaDB なら pdo_mysql があることを確認。DBの管理画面で新しい空のDB studio と、そのDBだけを読み書きし表と索引を作成・変更・削除できる利用者を作る。
2. 組織 OAuth を使う場合は [連携設定](../INTEGRATIONS.md) の vaultKey と apps も追加する。アプリのソースや公開フォルダの外に connection.json を作り、自分だけが読める権限にする。下の例の利用者とパスワードを置き換える。MySQL 系なら dsn の先頭の pgsql を mysql に替える。

```json
{"dsn":"pgsql:host=localhost;dbname=studio","user":"DB_USER","password":"DB_PASSWORD"}
```

3. ソースのフォルダで npm ci と npm run build を一度実行する。次は bash の例。管理用に新しく作った十分に長いランダムな鍵を非表示の入力欄に入れる。DBパスワードとは別にする。

```sh
export SHIKAKI_CONFIG=/private/connection.json
export SHIKAKI_BIND=127.0.0.1
read -rs SHIKAKI_BOOTSTRAP
export SHIKAKI_BOOTSTRAP
node dist/server/index.js
```

4. 設定 → 接続先を追加・切り替え → Gateway。接続先 URL は同じPCなら http://127.0.0.1:8787 。「接続確認」で ✓ v1 を確認。初期管理用の鍵、組織名、表示名を入力して「端末を登録」。所有者として組織名が見える。失敗したら接続ファイルの絶対パス、DBの権限、ドライバーを確認する。
5. Ctrl+C でサーバーを止め、unset SHIKAKI_BOOTSTRAP を実行してから node dist/server/index.js で再起動。ほかの端末にはHTTPSのリバースプロキシを用意し、組織から発行した招待コードとURLだけを渡す。DB情報は共有しない。本文の共有は既定で無効。運用前に[控えと復元](../DATABASES.md)を練習する。

## First owner

Start the [personal app](personal.md). Use Node 24, PHP CLI 8.2+ and the PDO driver matching your [database](../DATABASES.md). Create an empty studio database and a dedicated user with data and schema permissions only there. Save the example JSON outside the repository and web root, readable only by the service user. Replace the values, choosing mysql instead of pgsql for MySQL or MariaDB.

From source run npm ci and npm run build. Use the bash commands above with the absolute path to your file. Enter a fresh random bootstrap key when prompted. In Settings → Add or switch connection → Gateway, check the local URL above, enter the key, organization and display names, then Register device. Verify the owner role. Stop with Ctrl+C, unset SHIKAKI_BOOTSTRAP and restart Node. Put HTTPS in front before inviting others. Share only the URL and an invitation. Rehearse a backup and restore before production.

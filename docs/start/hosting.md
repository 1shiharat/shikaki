# 共用サーバー / Shared hosting

## 常駐プログラムを置けない場合

実際の契約サーバーは未確認。以下はローカル再現と[提供元の仕様・確認項目](../HOSTING.md)を分けて読むこと。PHP 8.2 以上、PDO、HTTPS、公開フォルダの外に書き込み可能な領域が必要。

1. [個人版](personal.md) を用意し、管理パネルで専用の空のDBと利用者を作る。DB名、ホスト、ユーザー、パスワードを手元に控える。MySQL 8 または MariaDB 10.6 以降なら画面では mysql を選ぶ。
2. 手元に Node.js 24 を用意し、ソースのフォルダで npm run hosting を一度実行。生成先と同じ階層にある out/hosting.operator.txt が運用コード。これは手元に残す。作り直すときは別の空き先を npm run hosting -- 新しいフォルダ名 で指定する。
3. 専用ドメインの公開フォルダに public の中身を隠しファイルも含めて置く。private は公開フォルダの隣。公開フォルダ内には置かない。権限を絞り、公開フォルダから private にリンクしない。
4. ドメインの先頭を HTTPS で開く。運用コード、DB情報、組織名、表示名を入力して導入する。失敗したらPHPの版、書き込み権限、DBの名前の接頭辞を確認。表示された管理者の招待コードを控え、別の画面で先頭と /private/connection.json と /connection.json が開けないことを確認。公開されていれば使用を止め、配置の修正と鍵の交換を行う。
5. 1時間以内にアプリで設定 → 接続先を追加・切り替え → Gateway。URL 欄にドメインの先頭を入力し「接続確認」。✓ v1 が出たら招待コードだけを足して「端末を登録」。運用コードやDBの鍵は入れない。組織の所有者になっていることを確認。
6. 更新前には利用を止める。DBの控えを別に取り、/maintain を運用コードで開いて控えと更新を実行。復元は現在のデータを置き換えるので、事前に練習用のDBで試す。[cron と更新の詳しい案内](../HOSTING.md)も参照。

## No permanent process

Live hosting is unverified. Check [provider limits](../HOSTING.md), PHP 8.2+, PDO, HTTPS and private storage outside the web root. Create a dedicated empty database and user. From the source folder run npm run hosting locally with Node 24. Keep out/hosting.operator.txt offline. Upload the contents of public including hidden files to the document root and put private beside it.

Visit the HTTPS root. Supply the operator code, database details, organization and display names. Choose mysql for MySQL or MariaDB. Save the invitation and check that the installer and both paths in step 4 are denied. Stop and rotate exposed credentials if any are readable.

Within one hour, open Settings → Add or switch connection → Gateway. Enter the site root, check for ✓ v1 and register using only the invitation. Verify the owner role. For upgrades stop writes, back up independently and use /maintain with the operator code. Test recovery on disposable data first.

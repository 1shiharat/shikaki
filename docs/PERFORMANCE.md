# 性能 / Performance

2026-12-26 23時台に再測定。macOS arm64、16 GB、Node 24、Electron 44、専用 HOME の開発ビルド。経過は ms。起動順や OS キャッシュで変動するため、1 回ずつの観測をそのまま掲載する。テスト中の外部推論・通信なし。

|観測点|0.1 改修前|0.2 1回目|0.2 2回目|目安|
|---|---:|---:|---:|---:|
|会話1万件を保存した状態から最初の発言表示|1340.1|1315.9|806.7|6000 未満|
|Git を押して5,000行追加の最初の行が見えるまで|338.4|302.8|287.3|2000 未満|
|追加行の DOM 数|5001|21|21|100 未満|
|5万ファイルと index.ts の一覧初回表示|141.1|208.0|206.3|2000 未満|
|一覧の DOM 数|2000|30|30|100 未満|
|10セッションに一斉送信して実行が終わるまで|280.5|111.7|104.0|1000 未満|
|描画側の20msタイマー最大間隔|184.6|67.0|66.1|300 未満|

旧版の一覧は先頭2,000件で切れていた。現在は別スレッドで全件を読み取り並べ替え、表示領域だけ描画する。初期表示は遅くなった。旧差分はヘッダーも追加行に数えていた。最大間隔は起動後に計測し、スクロール確認前までの値。フレームレートや OS の停止を測る指標ではない。10並列はローカルの名前検索。10個の大規模モデルは起動していない。

## 再現 / Reproduction

- `npm run stress` は専用の一時プロジェクトで上表の負荷を作り、画面応答・描画数・10件の結果と末尾 file-49999.txt の到達を確認する。非同期判定が終わる前に時間を記録する問題を修正し、旧版と現行を再測定した。10件の実行中表示がなくなった時点で計時を止め、10件すべてに該当ファイル名を含む回答があることを別途検査する。読み出し中の同じフォルダを共有する前は305.5 ms と328.3 ms だった。終了時に試験データを削除する。
- `npm run perf` は別条件で20,011メッセージ、100万文字応答、2,001会話。今回の履歴取得 p95 は0.53 ms、表示795 ms、検索35 ms、描画80発言と18会話。目安は30 ms、6000 ms、1000 ms、80発言以下と50会話以下。
- Baseline uses the previous implementation and the same fixture as scripts/stress.cjs, with the store import pointing to the old source. Both versions await completion over IPC and check ten actual responses. The old version omits the virtual list checks and scroll to the last file. Timings measure visible content and event loop gaps in a dedicated Electron profile. The larger directory is now fully accessible. The extra up-front work includes a worker, sorting and transfer. The concurrency check runs local searches only.

## 負荷試験 / Interactive load

macOS arm64、専用プロファイルで npm run build 後に node scripts/stream.cjs。1万会話を登録し、最初の会話に1万発言を追加。初回の状態要求から表示フレームまで96.1ms、絞り込み2.8ms、空の会話への切替58.0ms、1万発言への復帰62.7ms（目標各200ms）。Electronのプロセス起動は含めない。pi 互換の模擬プロセス10本を同時に起動し、各20msごとに2,001文字を160回出力。実キー60回の input イベント時刻から次の描画フレームまで p95 8.0ms、最大23.5ms（目標50ms）。OSの物理キー遅延は含めない。出力長と入力欄の全文字数も検査する。

Run the stream script on a quiet machine after building. Limits cover first content after the initial state request, filtering, switching, and input events through the next animation frame.

復旧用コピー導入後の同条件は初回97.3ms、絞り込み3.8ms、切替65.4 / 66.7ms、入力60回 p95 9.0ms、最大23.2ms。node scripts/stress.cjs の5万1ファイルでは表示212.5ms、差分5千行287.6ms、20msタイマーの最大間隔72.4ms。ページング先の末尾ファイルまで操作した。

node --expose-gc scripts/soak.cjs は時刻を1分ずつ8時間分進め、480回の予定実行を完了。毎時GC後のヒープ（KiB）は10587、10563、10566、10568、10573、10587、10600、10599。各回の残存実行と質問は0、2時間目からの増分36KiB。対象はNodeの実行・予定処理で、Electron全体を8時間放置した値ではない。

node --test test/recovery.test.ts は実SQLiteの容量上限と破損、復帰時の時刻飛び、模擬CLI終了コード13を使う。node test/crash.ts は専用アプリの二重起動を拒否し保存確認後にSIGKILLして直後に再起動。先頭末尾空白・改行・絵文字を含む本文と下書きの完全一致を検査する。入力が保存処理に届く前の電源喪失、2ファイル同時破損、物理ディスク枯渇時の新規保存は保証しない。

### 梱包前の再測定 / Release check

- 空き不足時の再試行を変更した後、`npm run stream` 相当を再実行。初回93.6ms、絞り込み2.8ms、切替60.4 / 69.5ms、10並行時の入力60回 p95 8.1ms、最大22.7ms。
- `npm run soak` 相当の480回で毎時10687、10662、10666、10667、10672、10687、10695、10700 KiB。2時間目から38 KiB増。短縮試験で大きな増加は観測されなかった。長時間利用でのリークがない証明にはならない。
- recovery.test 4件。開始時のトランザクション失敗と出力書込時の失敗を同じ処理で再現し、空きが戻ったとき実行は1回、空白・改行・絵文字を含む入力と出力が各1件で完全一致。書けなかった出力の末尾は同じプロセスが生きている間だけ再試行できる。crash.ts は未保存印が付いた新しい下書きと古いDBの競合も再現した。

Reproduction uses Node 24 after building. Run `node --test test/recovery.test.ts`, `node test/crash.ts`, `node --expose-gc scripts/soak.cjs`, and `node scripts/stream.cjs` separately. Storage retry retains the unwritten tail in memory and does not replay the agent. Unacknowledged data cannot be guaranteed after power loss.

最終の `node scripts/stress.cjs` ではプロセス起動込み992.9ms、5,000行差分312.4ms、50,001ファイル240.3ms、検索10件146.6ms、20msタイマー最大間隔77ms。差分21行・ファイル30行を描画し、会話10件を同時に操作。上記の会話初回計測とは測定開始点が異なる。

## 組織の運用 · 2026-12-27

同じPC上の実DB、ループバック、開発ビルド。専用Electronの管理者画面を押して数値を表示し、その後「部門」を押して該当の部門名を表示するまで。判定後2フレームを含む。最初の組織同期と検算のAPIを済ませた状態。端末の鍵保管は試験用に差し替えた。共用相当はPHP 8.4で64MiB・10秒制限、常駐版はNodeとPHP CLI。実ホストの回線遅延・CPU共有・同時アクセスは未確認。

|組織とDB|窓口|管理ホーム ms|部門統計 ms|
|---|---|---:|---:|
|5人・1部門・50件 MariaDB|PHP|56|42|
|同上|常駐|109|83|
|5,000人・3段・1,000万件 PostgreSQL|PHP|148 / 429 / 134|133 / 375 / 133|
|同上|常駐|629 / 222 / 179|751 / 175 / 174|

合成した各人の2,000件を今期1,500件・前期500件に分け、異なる2日、50の末端部門、2版の手順で測った。生の行を1,000万件数えてから再集計した。PostgreSQLでは投入153.73秒、再計算72.09秒、集計行1万件。今回の分布での値で、期間やプロジェクトの組み合わせが増えれば集計行も増える。明細の全件表示やDBの冷起動は含めない。初期の試験は部門選択時に古い表示を拾ったため破棄し、部門名を照合して計り直した。前版には同じ部門画面がない。

再現は使い捨ての Unix ソケットDBに限る。TEST_PDO_DIR の設定とDB作成権限を準備し、空き55GiB以上で順に実行する。大量投入の間は他の試験を重ねない。pg を maria にすると MariaDB、large を small にすると5人になる。

```sh
php -d memory_limit=64M test/hosting/scale.php pg large
php -d memory_limit=64M test/hosting/scale.php pg replay
node test/hosting/measure.ts pg
php test/hosting/scale.php pg drop
```

最後の操作はこの試験が乱数の名前で新規作成した専用DBを削除する。測定を中断したときも同じ手順で片付ける。個人画面は scripts/stream.cjs で初回93.6 → 105.6 → 92.9ms、入力最大22.7 → 25.9 → 23.3ms。

### MariaDB · 3段・5,000人・1,000万件

投入90.9秒、再計算114.13秒。前表と同じ分布・手順で各3回。うち改善前の常駐版ホーム1回は目標を超えた。月次の費用を繰り返し読み直していたため、当日分までの合計を組織別に保存し、日付・日次集計・部門・配分の変化で再計算する。閲覧の権限と予算の停止は都度判定。複合索引の範囲を明示し、日次の取得を250行から1,000行に変更。統計の応答自体は毎回新しく集計する。

|窓口|管理ホーム 改善前 → 後 ms|部門統計 改善前 → 後 ms|
|---|---|---|
|PHP 64MiB・10秒|214 / 175 / 181 → 102 / 132 / 132|176 / 165 / 223 → 91 / 99 / 141|
|常駐|229 / 254 / 1277 → 446 / 434 / 162|217 / 250 / 855 → 308 / 167 / 183|

常駐版の初回2件は改善前より時間がかかった。負荷の変動を含み、常時1秒以内を保証する計測ではない。1,000万件のDBは専用領域で試験した。小容量の共用DBに収まるかは別途確認が必要。

## 0.4.0 · 個人利用の再測定

一覧に必要な7列を選び、検索が空のときは題名とフォルダ名を連結しないよう変更。scripts/stream.cjs は1万会話、選択中の1万メッセージ、模擬プロセス10本の出力中に60文字を入力する。初回は描画側の chat-start から chat-ready まで。単位は ms。

|観測点|変更前|変更後1|変更後2|変更後3|
|---|---:|---:|---:|---:|
|初回表示|119.8|180.9|120.9|134.6|
|検索|7.2|3.0|10.4|24.3|
|切替|67.3|49.8|44.7|46.5|
|元の会話へ戻る|69.3|48.0|47.3|49.3|
|入力 p95|9.3|9.0|8.7|7.7|
|入力の最大|25.7|18.0|16.5|20.9|

切替と入力の最大値は3回とも短縮した。初回は前段の93.6msと今回の変更前を上回った。各200ms未満、入力最大50ms未満の基準は満たした。初回のばらつきの原因は未特定。

scripts/stress.cjs は各1回。変更前 → 変更後は起動1106 → 1089ms、5,000行の差分303 → 282ms、50,001ファイル210 → 332ms、10件の同時実行125 → 161ms、タイマー最大間隔65 → 71ms。描画した差分21行、ファイル30件。全10件の結果と末尾ファイルを確認した。ファイル表示と同時実行は前回より遅かった。

Three runs met the interaction thresholds. Switching was quicker. Initial rendering varied and was slower than the earlier sample. The file and concurrent search timings each represent a single run.

SQLiteの型検査を入れた後、3DBをすべて停止した状態で同じ scripts/stream.cjs をもう1回実行した。初回103.5ms、検索2.6ms、切替42.7ms、元の会話へ復帰45.4ms、入力60回の p95 は8.3ms、最大16.2ms。OSの負荷条件が違うため型検査の効果とは判断していない。

## 初回の仕事を受け入れるまで

macOS arm64 で `TEST_OFFLINE=1 node test/introduction.ts` を実行。時刻は起動要求、最初の選択肢の表示、依頼直前、受け入れボタン表示、承認後のカード消去で取得した。ローカルモデルとエンジンは準備済みで、ブラウザの通信を止めて実際の推論を確認した。全画面再撮影時の 1 回の観測値を示す。

|内蔵モデルの経路|秒|
|---|---:|
|起動から最初の選択肢まで|0.558|
|小さな変更を依頼して結果が出るまで|1.795|
|起動からファイル作成と承認まで|2.553|

主要操作は「一人で使う」「フォルダを開く」「信頼する」「小さな変更」「受け入れる」の 5 つ。Playwright で各ボタンを Enter で操作した。フォルダ選択ダイアログには専用フォルダを自動で返した。実際には OS の選択と確定、読み取り、判断の時間が加わる。未導入のモデル取得、外部 CLI の導入・認証、組織設置は別工程。3 分の目標に対して、初見の人の所要時間は未測定。

AI なしはローカル一覧、ログイン前・単一・複数・再開は代役のプロセス、参加はローカルの PHP/MySQL、運用者は Node/PostgreSQL を使用。上限は模擬イベントと応答で検証した。

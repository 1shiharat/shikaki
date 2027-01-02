# 使い方 / User guide

Windowsの導入と任意モデルの持ち込みは[導入手順](WINDOWS.md)をご覧ください。

## 最初の 1 回

1. [一人で使う](images/welcome.png) を選びます。[検出結果](images/detect.png) で Claude と Codex の状態を確認します。未導入・旧版なら導入コマンドをコピーして、内容を確認してから端末で実行します。未ログインなら本人が公式 CLI の手順でログインし、再確認します。確認できない CLI は状態不明と表示します。
2. [AI がない場合](images/no-ai.png) は内蔵モデルの欄から取得するか、検証可能な対応ファイルを持ち込みます。エンジンのないソース版では README の準備を先に行います。AI が 1 つも無い間は送信できず、「AI をつなぐ」から設定へ進めます。
3. 自分のフォルダを選ぶか、一時フォルダに作った見本を使います。表示した場所と上位リポジトリを確認してから信頼してください。見本は終了後に消して構いません。
4. [最初の仕事](images/first-task.png) で AI と依頼を選びます。内蔵モデルは直下の隠し項目を除いた最大 12 件の名前を参考にします。外部 CLI はフォルダ内を読む場合があります。どの依頼も専用の会話で始まります。
5. [結果の確認](images/accept.png) で、証拠に表示された一覧と提案を照らし合わせます。「読むだけ」は承認を記録します。「小さな変更」「調べて書く」では受け入れたときだけ SHIKAKI-NOTES.md または連番付きの新しいファイルを作ります。既存ファイルは置き換えません。不要な提案は受け入れず、会話を閉じてください。再起動しても同じ会話で続けられます。「もう出さない」を選んだ後は、設定の「初回案内をやり直す」を検索してください。

組織に入る場合は [参加画面](images/invitation.png) で送信項目を確認し、受け取った接続先と組織 ID または招待コードを入力します。[組織のログイン](LOGIN.md) で会社のアカウントを確認してフォルダを開き、「スキル・ツールの配布」で組織のスキルや手順を確認し、組織の画面で最初の仕事を受け取ります。運用者は「新しい組織を設置する」から [設置方法](HOSTING.md) を選び、接続確認、登録、ログインの設定と試験、チームへの招待、方針の設定へ進みます。個人なら組織への接続は不要です。

自分たちでサーバーを置かずに始めるなら、「Supabase で組織を作る」で、アクセストークンを 1 つ貼ります。プロジェクトを選ぶか新しく作ると、データベースの用意から所有者の登録まで進みます。トークンは保存しません。できたら「メンバー」で招待を作り、リンクを本人だけに渡します。リンクは 7 日間、1 回だけ使え、使われる前なら取り消せます。会社のログインを必須にする時は [HTTPS の Gateway](HOSTING.md) を使ってください。

## 登録と切り替え

- [AI アカウント](images/ai-accounts.png) で提供元を選び、種類・名前・色を決めて保存します。CLI は追加した行で接続確認を行い、公式ログインに進みます。API は送信先を先に設定し、表示された URL を確認してから登録ごとに別の鍵を保存します。送信先変更では登録を作り直してください。
- [入力欄の選択](images/ai-switch.png) は会話に適用されます。「上位の設定を使う」でフォルダ、親の作業ツリー、全体の既定、この端末のデフォルトの順に戻ります。進行中の依頼と開いた端末は元の登録で続きます。次の依頼、予定の開始、新しい端末にはその時点の選択が効きます。登録を変えたら履歴を送らず、新しい入力として必要な要約だけを書きます。
- 仕事用限定を有効にすると「この端末のデフォルト」も使えません。種類は本人の申告です。組織は許可する種類を設定できます。アカウントに関して報告に含むのは種類だけです。端末は任意のシェル命令を実行できるため、別の CLI の手動起動や上書きまでは防げません。
- 今日、月曜からの今週、今月の Shikaki での呼び出しを端末の時刻で表示します。失敗した呼び出しも含みます。端末で手入力した依頼や他アプリの利用は含みません。費用は実行結果の USD 表示で、精算額とは異なる場合があります。欠けた値は空欄または「—」です。
- **残りの使用量**　カードに、枠ごと（5 時間、今週、Claude Code の Fable、Antigravity のモデル群など）の残りと回復時刻が出ます。この画面を開いた時と答えの後に読み直し、右下の矢印でも読み直せます。25% 以下で色が変わり、10% 以下で「残りわずか」と出ます。Claude Code、Codex、Antigravity、Hermes、Kilo、Amp が対象で、ほかの CLI は出せない理由を出します。対応 API は、応答に含まれた値です。
- **ブラウザが開かない時**　ログインを待つ間のカードから、公式のページを開く、アドレスをコピーする、コードを入れる、の 3 つで進めます。途中でやめられます。
- 低残量通知を切っても、上限に達した表示は残ります。回復時刻を確認し、制限が戻るまで待ちます。用途を変えるときは自分で登録を選びます。制限の回避や他人との共有はできません。[公式情報と未確認の範囲](AI_ACCOUNTS.md) を参照してください。
- 「登録を外す」は元に戻せます。「置き場ごと消す」は専用設定、保存した API 鍵、ローカル集計を削除します。会話と OS の鍵束や既存の控えは残ります。登録を失った選択先は別の登録を指定するまで停止します。

## 会話と開発

- 左上で「チャット」「おまかせ」「開発」を切り替えます。「開発」の一覧はリポジトリごとに作業ツリーと会話をまとめ、変更数と先行・遅れを出します。「動き」に替えると、返事待ち・実行中・未読・最近の順に全フォルダの会話が並びます。
- **フォルダの画面**　「開発」の一覧でフォルダ名を押すと開きます。新しい依頼、作業ツリー、会話、指示・資料・記憶と、端末・課題と PR・コマンドの設定がまとまっています。開閉は名前の左の矢印です。
- **フォルダを足す**　左上のフォルダの印から、開く・URL から複製（https か ssh）・新しく作る・フォルダの中のリポジトリをまとめて足す、を選びます。フォルダを一覧に落としても足せます。複製した物は、信頼するかを聞いてから使います。
- **一覧を整える**　会話の「…」か右クリックで、複製・未読に戻す・消す、を選びます。⌘（Windows は Ctrl）や Shift を押しながら選ぶと、まとめてしまう・消す、ができます。Esc で終わります。消すと発言・下書き・予定は戻せません。フォルダのファイルと AI の CLI の記録は残ります。作業中の会話は消えません。
- **並び順**　一覧の上の印から、フォルダと会話の並び（新しい順・名前・手で並べる）と、行に出す物を選びます。リポジトリの行はドラッグか、Option（Alt）+ 上下の矢印で動かせます。
- **状態とメモ**　作業ツリーの右クリックから、これから・作業中・確認待ち・止まっている・完了、とメモを付けられます。この PC の中だけに残ります。
- フォルダ行の ＋ は会話を追加します。実行中の送信は順番待ちに入り、× で削除できます。停止ボタンで現在の応答を中断します。アプリ終了後は履歴を復元します。中断されたプロセスは再実行せず、未着手のキューは再開します。予定を使うときはアプリを開いておきます。
- 読み取り専用のまま変更の案だけが返ったときは、入力欄の上の「編集に切り替えて進める」を押します。書き込みの確認が出るので、フォルダを見て許可します。未ログイン・利用上限・通信・CLI が見つからない失敗は、原因と次の操作をカードに出します。
- ファイルを変えた応答の下に「変えたファイル」が出ます。差分を開くか、時計の印からその依頼の前の状態へ戻せます。戻す前に、戻る・消えるファイルと、後から変えたファイルを一覧で確認します。
- Enter で送信、Shift+Enter で改行。各発言の分岐ボタンでそこまでを新しい会話に複製します。虫眼鏡は本文検索、下矢印は Markdown 保存です。古い履歴は80件単位です。プロバイダー変更後や分岐後は直近16件までをテキストの文脈として使います。ネイティブ ID での再開は CLI とサーバーの機能に依存します。
- クリップから5件まで、各2 MB以下のテキストまたは PNG・JPEG・WebP を選べます。画像は Codex、対応 API、画像を扱える ACP へ。添付内容はキューの処理後に破棄し履歴には名前を残します。ファイルの引用や貼り付けは指示本文になります。
- ファイル欄で UTF-8 を編集します。保存前に外部の変更を検出した場合は開き直します。Git 欄でステージ済みの変更があればその内容だけを、なければ追跡中の全変更をコミットします。新規ファイルには一覧の ＋ を使います。新規 worktree は空のフォルダを選択します。PR は認証済みの gh が必要です。
- 会話の右に作業エリアを開きます。変更・ファイル・端末・ブラウザ・PR・検索・成果物・仕事を同じタブ列に並べ、左右 2 つに分けられます。並びと幅は会話ごとに保存し、再起動後も戻ります。端末は会話ごとに複数開け、タブを替えても動き続けます。再接続は直近15万文字を再生し、アプリ終了時に終わります。ブラウザは外のサイトも手元のページも開き、会話ごとにいくつでもタブを持てます。要素を選ぶと入力欄に引用します。注釈を書き足して送信します。
- Cmd または Ctrl と K でコマンド、N で新規、F で検索、J で端末、E でファイル、G で Git、U で予定、コンマで設定。設定で文字を変更できます。Esc でパネルを閉じます。通知は任意です。
- 入力欄のカレンダーから [この会話の予定](images/chat-schedule.png) を開き、追加を押します。一度だけ、繰り返し、間隔から選びます。繰り返しは複数の曜日を選べます。曜日を選ばなければ毎日です。時刻は端末の現地時刻です。
- 「予定・履歴」から [予定の管理画面](images/schedule.png) を開きます。対象の会話と AI を確認し、依頼内容を入力します。平日、毎日、毎週月曜のいずれかと時刻を選び、次の実行日時を確認して「実行を予約」を押します。一度だけなら端末の現地日時を選べます。分単位の間隔、5欄の cron と時刻帯にも対応します。停止中の遅延が1分を超えたときは既定で飛ばし、チェックすると一度だけ追いつきます。再試行を考慮し、副作用を繰り返しても安全な作業に使ってください。
- 会話の接続先やモデルが予約時と違うと実行を見送ります。[予定の警告](images/schedule-model.png)にある「戻す」で会話を予約時のモデルに戻します。新しく登録する予定では推論の強さも一緒に戻ります。既にスキップされた回は再開されません。前回の結果を確認して、必要なら管理画面から手動で実行してください。予定の下書きはアプリを閉じるまで、会話ごとに入力欄と管理画面で別々に保持します。

## モデル・作業タブ・共有

- 入力欄の[モデル名](images/model-picker.png)から、接続先とモデルをまとめて検索できます。対応する接続先では推論の強さや登録アカウントを選べます。実行中や送信待ちの変更は、キューが空になるまで保留されます。候補に出るモデルでも契約や CLI の版によって使えないことがあります。
- ファイルと[成果物](images/artifact.png)は作業エリアの同じタブ列に開きます。タブはドラッグでの並べ替えと固定ができます。予定や設定は専用画面で開きます。「戻る」で元の作業に戻ります。
- **HTML を見た目のまま直す**　HTML のファイルを開いて「見た目」を選ぶと、ページと同じ操作で直せます。変えた所だけが元の文に入り、ほかの行、字下げ、コメントには触れません。⌘S（Windows は Ctrl+S）で保存します。スクリプトが作った部分は、ファイルに場所が無いので直せません。画像は、プロジェクトの中の物に差し替えられます。AI がファイルを書き換えると、表示も新しくなります。あなたも直していた時は、「読み直す」か「上書き」を選べます。
- **キャンバス**　作業エリアの「＋」か、ファイルのメニューの「新しいキャンバス」で作ります。付箋・図形・線・手書き・画像・プロジェクトのファイルを、好きな所に置ける面です。
  - **置く**　何も無い所をダブルクリックするとメモになります。下の道具か、キー（N メモ、T 文字、R 四角、O 円、D ひし形、C 線、P ペン、E 消しゴム、V 選ぶ、H 動かす）で選べます。画像は貼り付けるか落とします。ファイルは左の一覧から落とします。
  - **つなぐ**　カードの横に出る丸から、つなぎたいカードまで引きます。何も無い所で放すと、つながった新しいメモになります。⌘Enter（Windows は Ctrl+Enter）でも、隣に続きのメモを足せます。
  - **動かす**　トラックパッドかホイールで移動、⌘ を押しながらで拡大と縮小、⇧1 で全体です。動かす間は、ほかのカードと端がそろう所で止まります。Alt を押すと止まりません。複数を選ぶと、そろえる・等間隔・グループ（⌘G）が使えます。
  - **AI と使う**　「会話に添える」で、選んだ物か全体を会話へ渡します。頼むと AI が同じファイルを直し、変わった所が光ります。同時に描いていても、両方の変更が残ります。⌘Z で戻るのは、あなたがした事だけです。
  - **保存**　描くと自動で保存します。公開の形式 JSON Canvas（`.canvas`）なので、対応するほかのアプリでも開けます。ペンの線と図形の種類はこのアプリの追加なので、ほかのアプリでは出ないか、普通のカードに見えます。
- 回答のコード欄から「成果物」を押すと、その部分だけをこの会話に保存します。編集して保存するたびに版が増えます。1会話で200件まで、本文は1件につき32,000 UTF-16コード単位までです。多くの絵文字は2単位と数えます。HTML の表示は安全な要素に限り、スクリプトを動かしません。
- 保存した版の「共有」で本文を確認します。組織の Gateway に接続していれば相手を選び、確認してから送信できます。受け手は「ファイル」→「成果物」→「自分に共有されたもの」からコピーを開きます。名前・形式・版番号・本文を渡します。以後の変更は同期されません。同じ会話で再度開くと手元のコピーを表示します。送信者は成果物の一覧で受取状態を確認し、[受取前の共有を取り消せます](images/share-cancel.png)。取り消しても配信済みのデータを消すことはできません。個人利用では JSON を書き出し、相手が同じ画面で取り込めます。ファイルには本文がそのまま含まれます。
- 「設定」→「プラグイン」で機能と権限を確認して追加します。「テーマ」では配色の見本から選び、文字・余白や端末の色も調整できます。余白を動かすと、一覧やカードの詰まり具合がその場で変わります。初期値と違う項目には戻すボタンが出て、「読みやすさ」の「初期値に戻す」は文字サイズ・余白・書体をまとめて戻します（色はそのまま）。組織の管理者は「組織管理」の「部署・メンバー・権限」から所属や権限を変更します。
- 1人を選ぶと現在の役割と所属が表示されます。複数人を選ぶとどちらも「変更しない」が初期値です。「所属を置き換える」を選んで部署を空にすると選択した全員の所属が外れます。保存前に[対象者ごとの変更](images/members-confirm.png)を確認します。窓口も部分更新に対応した版に更新してください。

## 日々の作業

- **会話**　入力末尾に @ とファイル名の一部を入れ、候補を選ぶと本文を添付します。/ から新規会話、検索、分岐、書き出し、各作業欄を呼び出せます。上下キーで選び Tab または Enter で実行します。下書きの文字は会話ごとにこの端末に保存します。添付は再起動後に付け直してください。
- **答えの一部を選ぶ**　答えの文を選ぶと、上に小さな帯が出ます。「引用」は選んだ所を入力欄に入れます。「指摘」は一言を添えて、入力欄の上にためます。いくつでも（20 件まで）ためて、次の送信で一緒に渡せます。ためた指摘は、その場で書き直す、印を押して元の所を見る、× で消す、ができ、アプリを閉じても残ります。「これを頼む」は選んだ文だけをすぐ送ります。
- **発言の目盛り**　依頼が 3 つ以上ある会話では、右端に 1 本ずつ目盛りが並びます。乗せると依頼と答えの始まりが見え、押すとそこへ移ります。↑↓・Home・End でも選べます。幅が狭い時は隠れ、「…」の見出しの一覧から移れます。
- **次の一言の候補**　「設定」→「テーマ」→「動作」で入れます（はじめは切）。答えの後、入力欄が空なら次の依頼の案が薄く出ます。Tab か → で入り、送る前に直せます。Esc で消えます。答えのたびに、その会話の AI へ会話の終わりの部分を小さな依頼として送るので、利用枠を少し使います。Claude Code と、鍵でつなぐ AI で使えます。
- **ほかのアプリへドラッグ**　ファイルの一覧、答えの中のファイル名、変更したファイル、ダウンロードの一覧から、Finder やほかのアプリへそのまま落とせます。変更のカードの見出しをつかむと、まとめて 20 件まで渡せます。
- **小さな入力窓**　「設定」→「ショートカット」の「どのアプリからでも」でキーを決めると、ほかのアプリの上に小さな入力窓が開きます。フォルダを選んで Enter で送ると、新しい会話が始まり、答えをその窓で読めます。続けて頼むことも、許可に答えることもできます。「Shikaki で続ける」で大きな窓に移ります。Esc でしまうと、書きかけは残ります。何も書いていなければ、ほかの所を押した時に自分でしまわれます。
- **画面の一部を撮る**　入力欄の「＋」か、小さな入力窓の四角い印から、範囲を選んで添付します。窓は撮る間だけ隠れます。Mac では初めに「画面収録」の許可が要り、許可した後はアプリを開き直します。Windows では OS の切り取りを使うので、画像がクリップボードにも残ります。Linux では使えません。
- **閉じても続ける**　「設定」→「テーマ」→「動作」の「メニューバーに置く」（Windows は「通知領域に置く」）を入れると、ウインドウを閉じても作業と予定が続きます。印のメニューから開き、終了します。終了では、保存していない変更があれば聞きます。「作業中はスリープさせない」は、AI が答えている間だけ PC を起こしておきます。裏で動くコマンドやサーバーの間は働きません。どちらも、はじめは切です。
- **並行作業**　左の会話の … または右クリックから改題、固定、退避、分割を選びます。分割中は両側で送信できます。右の会話の上の ⇤ を押すと、中央の会話と場所が入れ替わります。枝の印から新しい作業ツリーを作ると、分岐元・名前・最初の依頼・AI を選んですぐ会話が始まります。複数の AI に同じ依頼を別々の作業ツリーで出せます。片付けでは、未コミットの変更・送っていないコミット・会話の数を確認してから消します。ブランチは残ります。パレットの「次の作業ツリーへ」「前の作業ツリーへ」で、一覧の順に移れます（「ショートカット」でキーも決められます）。
- **使った量**　入力欄の AI の名前の左の輪を押すと、AI が覚えていられる量の残りと、この会話で使ったトークンの合計が出ます。
- **準備・起動・テスト**　会話の見出しの ▷ から、そのリポジトリの 3 つのコマンドを登録して動かします。最初は候補が出るので、押すと入ります。テストが失敗したら「AI に渡す」で、コマンドと出力の最後が入力欄に入ります。起動すると、開いたポートをそのまま横のブラウザで見られます。準備のコマンドを決めておくと、新しい作業ツリーでは準備が終わってから最初の依頼を送ります。`.env` のように Git が追わないファイルも、選んだ物だけを写します。登録はこの PC だけに残ります。
- **課題と PR**　開発の一覧で、リポジトリの行の PR の印を押すと、レビュー待ち・自分の PR・開いている PR・課題が並びます。数字はあなたのレビューを待つ PR の数です。課題は「この課題を始める」で、本文が最初の依頼に入り、読んで直してから始めます。PR は「AI にレビューしてもらう」か「作業ツリーに取り出す」で別のフォルダに開きます。中身を信頼するまで何も動かず、AI は読み取りのみで始まります。課題から始めた会話で PR を作ると、`Closes #番号` が下書きに入ります。GitHub の公式コマンド `gh` とそのログインを使います。
- **過去の会話**　左の一覧の時計の印、コマンド一覧、最初の画面から「過去の会話を引き継ぐ」を開くと、この PC に残る Claude Code と Codex の会話が新しい順に 300 件まで出ます。読み込み元・作業フォルダ・検索で絞り、選ぶと右で中身を確かめられます。「引き継いで続ける」は 1 件を開き、チェックを付けるとまとめて入ります。元の記録は読むだけで、続きは複製に書きます。長い会話は新しい 300 発言までです。元のフォルダが無い会話は、続けるフォルダを選びます。その場合、AI は記録の続きではなく、会話の内容を受け取って始めます。
- **フォルダの画面**　会話の題の横にあるフォルダ名の札、左の一覧のフォルダのメニュー、コマンド一覧から開きます。指示を書き、資料を置き、覚えていることを見る場所です。そのフォルダで使うどの AI も、これを知った状態で始まります。会話の本文には混ざりません。資料は、ファイルを落とす（テキスト、Markdown、HTML、PDF、Word、PowerPoint、Excel。1 つ 25 MB まで）、公開されている https のページを読む、メモを書く、答えの下の「資料に入れる」の 4 通りで増やせます。保存するのは文字だけです。資料を押すと、AI に渡る中身をそのまま確かめられます。量が多い時は、冒頭と、依頼に近い部分だけを渡します
- **記憶**　会話が 90 秒休むと、その会話の AI が残す価値のあることを探し、会話の上に候補を出します。選ぶまでは覚えません。フォルダごと、または設定の「記憶」で、聞かずに覚える（「守ること」だけは必ず聞く）か、使わないかを選べます。使えるのは Claude Code と API の会話で、その AI の使用量に数えます。ほかの AI の会話では、「覚えて」と書いた文だけが候補になります。どのフォルダでも伝える自分のことは設定の「記憶」にあり、ほかの AI が覚えていることも移せます
- 指示・資料・記憶を変えると、続いている会話にも次の依頼から伝わります。「/」で始まる依頼には何も足しません
- **キュー**　順番待ちの項目から編集、先頭への移動、削除を行えます。稲妻（⌘⏎）は、Claude Code と Codex なら作業を止めずに伝え、次の区切りで読まれます。長いコマンドは裏へ回ります。途中で伝えられない AI では、現在の実行を止めて先に実行します。停止した後は、残りの依頼を送らずに保留します。「続けて送る」で再開します。既に行われたファイル変更は残ります。作業内容や権限を確認してから許可してください。
- **声で話す**（macOS）　入力欄が空の時、送信の場所に波形のボタンが出ます。押すと聞き取りが始まり、話し終わると送られ、答えは読み上げられます。聞き取りも読み上げもこの PC の中だけで行い、音は保存しません。読み上げている間は聞きません。「さえぎる」か Esc で止めると、すぐ続けて話せます。コード・表・URL は読まず、長い答えは途中で画面に任せます。許可や質問は、声で知らせるので画面で答えてください。文字で送った時も読み上げます。声・速さ・読み上げの有無は、マイクの隣の ⌄ で選べます。別の会話へ移る、PC をロックする、作業が無いまま 5 分声が無い、のどれかで終わります。初回は、マイクと音声認識の許可を macOS が聞きます。文字だけを入れたい時は、今までの音声入力（マイクのボタン）を使ってください
- **差分**　ファイルを選択し、分割ボタンで横並びと統合表示を切り替えます。変更済みテキストでは @@ の行や各変更行の ＋ でステージし、ステージ済み側の − で戻します。新規と削除はファイル単位です。変わらない所は「変わらない 54 行」を押すと 20 行ずつ開き、空白の印を押すと空白だけの変更を隠します（隠している間は行単位のステージができません）。吹き出しから、対象の行と注釈を会話へ渡せます。Shift を押しながら別の行の吹き出しを押すと範囲になります。
- **競合**　競合したファイルを選ぶと、ぶつかった箇所が並びます。箇所ごとに、自分・相手・両方から選ぶか（キーの 1・2・3）、鉛筆で書くか、AI に合わせてもらいます。AI の案は枠に入るだけで、「これを使う」を押すまで決まりません。途中でも保存でき、全部決めて保存するとステージまで進みます。競合の印が残ったファイルはステージできません。
- **文の下書き**　コミットの説明と PR の題・説明の横の ✨ を押すと、その会話の AI が、ステージした変更とこれまでの書き方を読んで下書きします。送るのは差分の要点だけで、鍵に見える行、`.env`、ロックファイルの中身は除きます。元の文には「元に戻す」で戻せます。
- **履歴**　ファイルの「…」から「このファイルの履歴」を開くと、改名の前まで含めて、コミットごとの差分を見られます。「行ごとの最後の変更」は、画面に見えている行の横に、だれがいつ変えたかを出します。押すとその変更が開きます。
- **PR**　変更タブでコミットし、そのまま push して PR を作れます。push は自分で押したときだけ行います。PR タブではチェックの再読込と再実行、準備完了への変更、マージができます。行の吹き出しに書いた指摘は、手元に溜まります。直してから「GitHub にまとめて送る」を押し、宛先を確かめると、1 件のレビューとして GitHub のそれぞれの行に付きます。ほかの人の指摘は「行への指摘」に並び、返信、解決、AI への受け渡しができます。落ちた検査は、記録の印で落ちた所だけを読み、AI に渡せます。PR が読んだ後に更新されていたら、送らずに知らせます。認証済みの gh が必要です。
- **ファイル**　名前、本文、宣言行の検索は先頭100件です。画像と Markdown を表示できます。置換の前後は編集器の取り消しで確認し、保存は Cmd/Ctrl+S。… でタブの操作とファイル操作を選びます。新規 Markdown は作業場所直下に作成します。保存済みテキストのゴミ箱移動と新規作成は同一アプリ実行中に10操作まで戻せます。復元先が使用中なら停止します。未保存のファイルや成果物がある場合、[終了時の確認](images/quit.png)ですべて保存・破棄・戻るを選べます。過去の版は閲覧だけなら未保存には含みません。保存に失敗すると終了を中止します。
- **ブラウザ**　「＋」か見出しの地球の印から開きます。上の欄にアドレスか、調べたい言葉を入れます（検索に使うサイトは設定で選べます）。動いている開発サーバーは候補に出ます。候補は端末に出たローカル URL から取り出し、稼働状況は判定しません。
  - **タブ**　`⌘T` で足し、`⌘W` で閉じ、`⌘⇧T` で戻します。別タブのリンクは隣に開き、ログイン用の小窓もタブとして開いて、終わると元のページに戻ります。再起動してもタブとログインは残ります。使っていないページは 8 つを超えると休ませ、タブを選ぶと履歴ごと戻ります。
  - **サイトの求め**　カメラ、マイク、位置情報、通知、コピーした内容の読み取り、画面の共有は、サイトが使おうとした時に聞きます。「今回だけ」「いつも」「今後も断る」から選び、アドレスの左の印か設定でいつでも取り消せます。
  - **保存した物**　`↓` の印に出ます。止める、再開、開く、フォルダで見る、ができます。
  - **そのほか**　`⌘L` でアドレス、`⌘F` でページ内の検索、`⌘+` `⌘-` `⌘0` で大きさ（サイトごとに覚えます）、`⌘P` で印刷。「…」から PDF で保存、消音、開発者ツール。右クリックで、リンクを新しいタブで開く、画像を保存、選んだ文を会話に入れる、など。
  - **アドレスの候補**　打ち始めると、開いているタブ、動いている開発サーバー、前に見たページ、ブックマークから候補が出ます。よく打つ住所は最後まで補われ、続けて打てば消えます。↑↓ で選び、Enter で開き、⌘Enter（Windows は Alt+Enter）で新しいタブに開きます。Shift+Delete で、その候補を履歴から消します。検索サイトの候補も出すには、最初の 1 回、打った言葉を送ってよいかを聞きます。送るのは検索の言葉だけで、アドレス、長い番号、鍵のような文字は送りません。設定の「ブラウザ」でいつでも変えられます。
  - **ブックマーク**　アドレスの右の ☆（⌘D）で付けます。名前とフォルダを決められます。アドレスの下の列は ⇧⌘B で出し入れします。一覧では、ドラッグか Alt+↑↓ で並べ替え、名前とアドレスを直し、消した物は「元に戻す」で戻せます。HTML に書き出すと、ほかのブラウザでも読めます。
  - **履歴**　⌘Y（Windows は Ctrl+H）で、開いたページを日ごとに見て、言葉で探します。1 件ずつ、または直近 1 時間・今日・全部をまとめて消せます。AI のページ、開けなかったページ、ログインの鍵が入ったアドレスは残しません。
  - **パスワード**　サイトにログインすると、うまくいった後で、保存するかを上のカードで聞きます。次からは、名前かパスワードの欄を押すと、その下に保存した名前が出ます。選んだ時だけ入ります（↓ と Enter でも選べます）。アドレスの右の鍵の印からも入れられます。サイトの入口で名前とパスワードを聞かれた時（Basic 認証）も覚えられます。
    - **入れる所**　保存した時と同じサイト（https か、この PC の localhost）だけです。似た名前の別のサイトには出ません。
    - **見る・直す**　「…」か設定の「パスワード」で探し、直し、足し、消します。値を見る時とコピーする時は、Touch ID か Mac のパスワードで本人かを確かめます。コピーした値は 1 分で消えます。Windows と Linux では、この確認に対応していないので、値は見られません（入力には使えます）。
    - **CSV**　Chrome・Safari・Firefox・1Password・Bitwarden などが書き出した CSV を、「ほかのブラウザから取り込む」の「ファイルから」で読めます。読んだ後、元のファイルをゴミ箱に入れられます。Mac では書き出しもできます。
    - **AI**　AI のページでは、保存も入力もしません。AI が使っている間のページにも出ません。
  - **ほかのブラウザから取り込む**　設定の「ブラウザ」か、ブックマークの一覧から始めます。Chrome・Edge・Brave・Arc・Vivaldi・Chromium のブックマークと直近 90 日の履歴を、1 回だけ写します。元のブラウザは変えません。始めるまで、ほかのブラウザのデータには触れません。Mac では、パスワードとログインも写せます。始めると Mac の窓が、元のブラウザの鍵を使ってよいかを聞くので、「許可」を押します（「常に許可」は選ばないでください）。ログインは、写すサイトを 1 つずつ選びます。選んだサイトは、あなたのタブでログインした状態で開き、AI のページには入りません。Windows と Linux では元のブラウザがパスワードを守っているので、元のブラウザで CSV に書き出して読みます。Safari と Firefox は、書き出したブックマークの HTML を選びます。
  - **AI に使わせる**　Claude Code と Codex の会話では、「このページを開いて確かめて」「このサイトで空きを調べて」のように頼むと、AI が横のブラウザで開く・読む・押す・入力する・撮る・ファイルを渡すまでを行います。AI のページには「AI のページ」の印が付き、あなたのタブには触れません。外のサイトのログインも別なので、必要なサイトでは AI のページであなたがログインします。手元のページ（localhost）だけは、同じ会話のあなたのタブとログインを共有します。
    - **聞くこと**　初めてのサイトは、見る時に 1 回、押したり書いたりする時に 1 回聞きます。「この会話で許可」か「このサイトをいつも許可」を選べ、設定の「ブラウザ」で取り消せます。送信・購入・削除、秘密の欄への入力、ファイルを渡す時は、毎回聞きます。手元の開発サーバーでは聞きません。
    - **止める**　AI が操作しているページをあなたが押すか打つと、そこで AI は待ちます。「AI に返す」で続きます。会話の停止で、途中の操作も止まります。
    - **聞かない場合**　「全て許可」の会話では、送信や秘密の欄も含めて聞きません（あなたがページを取り上げた時だけは待ちます）。「読み取りのみ」では、開いて読むことだけができます。
    - **限界**　送信かどうかは、ボタンの文字とフォームの形から見分けます。絵だけのボタンのように見分けられない物は、聞かずに押すことがあります。大事なサイトでは、見るだけを許可してください。別のサイトを埋め込んだ枠の中は読めません。
    - **使えない会話**　ほかの AI、レビュー、連絡をきっかけに動く実行、時刻で動く予定、この機能より前に始めた Codex の会話。設定の「ブラウザ」で全部を止められます。
  - **残るデータ**　外のサイトのログインと、開いたページの履歴（90 日）、ブックマーク、暗号化したパスワードはこの PC に残ります。手元のページのログインは会話ごとに分けます。設定の「ブラウザ」で消せます。組織へは送りません。
  - **シークレットのタブ**　「＋」のメニューか ⇧⌘N（Windows は Ctrl+Shift+N）で開きます。履歴・ログイン・許可・拡大の記憶・ダウンロードの一覧は残らず、最後のシークレットのタブを閉じると消えます。AI からは見えません。リンクの右クリックからも開けます。保存したファイル、付けたブックマーク、自分で会話に入れた文は残ります。訪れたサイトや会社の網からは、アクセスが見えます。
  - **ファイルが変わったら読み直す**　手元のページで「…」から入れます。会話のフォルダのファイルが変わると、ページを読み直します。入力欄に書きかけがあれば読み直さず、上に知らせを出します。AI が操作している間は、終わるまで待ちます。`node_modules`・`.git`・記録・データベースの変化は数えません。読み直すたびにサーバーがファイルを書く場合は、3 回で自動的に止めます。
  - **ページのエラー**　手元のページがコンソールにエラーを出すと、アドレスの右に数が出ます。押すと中身が見え、1 つずつか全部を入力欄に入れられます。送るまでは AI に渡りません。
  - **訳してもらう**　「…」の「このページを訳してもらう」で、ページの文をファイルとして添え、頼む文を入力欄に入れます。文を選んで右クリックすると、その所だけを頼めます。送ると、その会話の AI に文が渡ります。ページの上に訳を重ねる機能はありません。
  - **ページに注釈を付けて、まとめて頼む**　⇧⌘E（Windows は Ctrl+Shift+E）か、アドレスの右の印で始めます。クリックで要素、ドラッグで範囲を選ぶと、その場に欄が出ます。指示を書いて ⌘↵ で保存すると番号が付き、ページを移ってもたまります。Shift を押しながら選ぶと、対象を足せます。手書き（D）、消しゴム（E）、画像の添付、見た目の調整もできます。L で一覧を開き、「まとめて会話へ」を押すと、注釈と切り抜き画像が入力欄に入ります。まだ送りません。⇧⌘D は、今の画面を静止画にして書き込みます。Esc で 1 つずつ戻ります。書きかけはそのページで待ち、アプリを終えると消えます。PDF では範囲と手書きが使えます。添付は 1 通 20 枚までです。画像を読めない AI には、文だけ送るかを聞きます。見た目の編集とは同時に開きません。
  - **見た目を直して頼む**　アドレスの右のペンの印を押すと、右にエディターが出て、ページの上で直接試せます。要素を選んでドラッグで動かし、端をつまんで大きさを変えます。エディターでは、位置・大きさ・余白と並び・文字・塗り・線・影・画像を変えます。数値の欄には、式（`100 / 3`）や単位（`2rem`）も書け、`+10%` は今の値の 10% 増しになります。空にすると元の値に戻ります。最大の幅などを外すのは × です。文字はダブルクリックで書き直せます。Shift を押しながら選ぶと、複数をまとめて変えられます。Alt を押すと、ほかの要素との間隔が出ます。⌘Z（Windows は Ctrl+Z）で 1 操作ずつ戻り、「元と比較」で変える前を見られます。「変更を確認」で中身を見て会話に添えると、どの要素をどう変えたかが入力欄に入ります。送ると AI がソースに反映します。ページそのものは変わらないので、読み直すと元に戻ります。ページが移った後は、変えた内容を戻せませんが、会話には添えられます。シークレットのタブでも使えますが、会話に添えた依頼文は会話に残ります。
  - **画像と要素**　画像に機密情報が写り込んでいないか確認し、注釈と一緒に入力欄へ添付します。上の「画面の大きさを並べて見る」で、同じページを PC（1440 × 900）とスマホ（390 × 844）で並べます。画面は 3 つまで、見出しから大きさを選ぶか、幅と高さを決め、向きも変えられます。どれか 1 つでリンクを開くか動かすと、ほかも同じ所へ移ります。スクロールは見出しのメニューで別々にできます。カメラは並べたまま 1 枚に撮り、要素を選んだ時は、どの大きさで見た物かも入力欄に書きます。並べ方は会話ごとに残ります。スマホの大きさでは、サーバーにもスマホと名乗ります。指での操作やスマホ専用のブラウザの違いまでは再現しません
- **文字の装飾**　入力欄では `**太字**`、`*斜体*`、`` `コード` ``、`- 箇条書き` などが、その場で形になります。言葉を選ぶと小さな帯が出ます。選んで ⌘B で太字、⌘I で斜体です（Windows は Ctrl）。Shift+Enter で改行すると箇条書きが続き、空の行でもう一度押すと終わります。AI に届くのは、打った文字そのままです。
- **表示と命令**　Cmd/Ctrl+B で一覧の表示を切り替えます。パレットで会話名、ファイル名、命令を検索できます。Cmd/Ctrl と数字は会話、編集器内ではタブを選択します。広い画面では境界をドラッグするか、境界にフォーカスして左右キーで調整し Enter で戻します。狭い画面では作業欄を閉じると会話に戻ります。

## おまかせ

- 「設定」→「サービス連携」でメールやチャットをつなぎます。保存した直後に 1 回読み、読めた件数か失敗の理由を出します。返信を送れるかどうかは接続ごとに選びます。
- Google は最初の 1 回だけ、画面の手順に沿って登録し、ダウンロードした JSON を渡します。次からは「Google でログイン」だけで、Gmail・カレンダー・ドライブをつなげます。使うサービスの API は、それぞれ有効にしてください。登録の種類は「デスクトップ アプリ」です。「テスト」のままだと 7 日ごとにログインが切れます。Gmail の接続にはアドレスが名前として付きます。別のアカウントは「サービスを追加」からもう一度つなぎます。
- **AI に頼んでつなぐ**　「サービス連携」かおまかせで「AI に頼んでつなぐ」を押し、届けたい物を書きます（例:「Slack で自分宛てに来た物」）。AI が、登録してある MCP サーバーの道具から合う物を探します。動かす前に、使う道具と渡す値をカードで見せます。「試す」を押すと見本が並び、「つなぐ」を押すと、決めた間隔でおまかせに届きます。読むだけで、返信は元の画面でします。鍵は会話に書かず、専用の欄に入れます。見本の中身は、選んだ AI に渡ります。使える AI は Claude Code と API のサービスです。ログインが要る MCP サーバーには、まだつなげません。サーバーや道具が変わって止まった連携は、「試す」で見本を確かめると保存できます。届いた連絡は残ります。
- 届いた連絡は、質問・依頼の言い回し・近い期限があるものだけを「対応必要」に入れます。判定は端末内の規則で行い、本文を AI へ送りません。返事を求めている文には印が付きます。違うときは状態の表示から変えられ、選んだ状態が優先されます。
- 返信は、どう返すかを一言書いて Enter を押すと AI が下書きします。Claude Code が使えればそれを選び、なければ API か端末内の AI を使います。Claude Code にはファイルも道具も渡さず、空の場所で文章だけを書かせます。送る内容は毎回確認でき、連携と AI の組み合わせごとに次からの確認を省けます。
- 「確認して送る」で宛先と本文を見てから送ります。送信か「完了」を押すと次の連絡へ進み、完了は「元に戻す」で取り消せます。スヌーズ、返信期限、静かな時間、決まった文面の自動返信も選べます。

## 仕事を渡す

- 作業エリアの「仕事」で、やること・確認の記録・成果をまとめます。記録を 1 つ以上付けると成果を確認に回せます。
- 組織に参加していれば「仕事を渡す」で相手と確認する人を選びます。変えたファイルは最初から入ります。Claude Code の会話なら「会話から書く」で、現状・決めたこと・未解決の下書きを作ります。送るのは窓に書いてある文章とファイル名だけです。
- 渡した仕事は「仕事」の下に、相手と「受け取り待ち・作業中・確認待ち・完了」で残ります。受け取られる前なら取り消せます。受け取った人には、その内容が入力欄の下書きとして開きます。
- 組織に参加していない場合は、ファイルに書き出して相手に渡せます。

## AI

内蔵モデルの取得元は [Qwen](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF) と [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13721) です。テキスト専用で、指示と履歴の末尾約10 KB、生成上限768トークンです。軽量モデルには誤りがあります。提案を読んで試験してください。内蔵モデル自体にツール実行やファイル操作の権限はありません。

「AI 接続」で CLI の確認を押すと版を読み取ります。ログインを機械的に確認できないものは端末で確認します。会話で使うモデルを候補から選んで保存します。一覧にないモデルは ID を一つずつ追加できます。選択をすべて外して保存すると自動に戻ります。入力欄の上の帯で、AI に許すことを「読み取りのみ」「フォルダ内を編集」「全て許可」から選びます。「フォルダ内を編集」の Claude Code は、許可の要るコマンドや道具を 1 件ずつカードで聞きます。「この会話では今後も許可」を選ぶと、同じものは聞かれなくなり、あとから許可のメニューで取り消せます。Codex はこのフォルダの中を変えられ、外側の変更と通信は 1 件ずつカードで聞きます。「全て許可」は確認なしでこの PC の何でも実行できるので、信頼できる依頼だけに使ってください。入力欄で「/」を打つと、Claude Code のスキルと命令も候補に出ます（読み取りのみの時は使えません）。予定実行は読み取りのみです。その他の CLI と ACP・MCP は確認なしで変更やコマンド実行が可能です。会話の接続先ごとに書き込みを許可した場合だけ起動します。read・review と予定実行では使えません。端末の AI も確認後に起動します。

API では完全なエンドポイントとモデル ID を設定します。同じ URL なら空欄で既存の鍵を保ちます。別の URL へは引き継ぎません。鍵だけを削除するには専用のボタンを使います。Google、Vertex AI、Bedrock の URL の `{model}` は実行時に置換します。Azure の RESOURCE と Vertex の PROJECT は書き換えてください。Vertex は短期アクセストークン、Bedrock は Bearer または AWS 署名用の JSON（accessKeyId、secretAccessKey、任意の sessionToken）です。期限切れ時は更新します。Ollama・LM Studio は別途ローカルサービスが必要です。

汎用 ACP と MCP は信頼した実行ファイルと1行1引数で登録します。MCP は `*` を送るとツール一覧、`{"name":"tool","arguments":{}}` 形式で個別呼び出しになります。内容と許可要求を確認してください。MCP の質問には要求された JSON で回答します。

### タブの整理

- **タブを探す**　⌘⇧A（Windows と Linux は Ctrl+Shift+A）か、作業エリアの右上の「⌄」で一覧が開きます。名前・フォルダ・サイトの名前で絞り込み、↑↓ と Enter で開きます。最近閉じたタブも、ここから戻せます。
- **分ける**　タブを右の端へ落とすと左右に、下の端へ落とすと上下に分かれます。タブの右クリックの「左右に分割」「上下に分割」でも同じです。後から向きを変えるには、同じメニューの「上下に並べる」「左右に並べる」。境目はドラッグか、矢印キーで動かします。
- **すぐ開く**　「＋」の隣のボタンで、端末とキャンバスを 1 回で開けます。枠が狭い時は「＋」の中だけに出ます。「＋」には、この PC に入っている AI の CLI を端末で始める項目もあります（確認の後に始まります）。
- **行き来する**　パレット（⌘K）に「直前のタブ」「タブの履歴を戻る・進む」「同じ種類の次・前のタブ」「次・前の端末のタブ」「会話の一覧へ移る」があります。設定の「ショートカット」でキーを決められます。最初はどれも空です。
- **名前を付ける**　タブをダブルクリックします。自分で付けた名前には点線が付き、マウスを重ねると元の名前も出ます。タブが並び切らない時は、続きのある側の端がぼけます。その上でホイールを回すと横へ動きます。
- **まとまり**　タブを右クリックして「まとまりを作る」。⌘ を押しながらクリックすると複数を、Shift なら間を全部選べます。名前と 8 つの色を付けられます。名前の部分を押すと畳み、もう一度押すと開きます。タブをドラッグすると出し入れでき、名前の部分をドラッグすると丸ごと動きます。名前の部分の右クリック（または F2）で、名前と色を変える、反対側へ移す、まとまりを解く、全部閉じる。
- **配置**　一覧の下の「今の配置を残す」で、開いているタブ・左右の分け方・まとまりを、名前を付けて残します。同じリポジトリなら、別の会話や作業場所（worktree）でも、同じ一覧から選ぶと戻ります。未保存のファイル、動いている端末、シークレットのタブ、AI のページは、配置に無くても閉じずに残します。ほかのタブは「最近閉じたタブ」に入ります。戻した直後なら、知らせの「元に戻す」で前の並びに戻せます。残せるのは、リポジトリごとに 20 個までです。端末の中身は残りません。

### ファイル

- **CSV の表**　CSV と TSV は表で開きます。セルを選んでそのまま打つか、改行・ダブルクリックで直します。範囲を選ぶと、下に合計が出ます。右クリックで、行と列の追加・削除、並べ替え、会話への引用。Excel などとの間で、範囲のコピーと貼り付けができます。⌘（Windows と Linux は Ctrl）と Z で戻せます。直していないセルの書き方は変えません。上の「<>」で文字のままの編集に切り替わります。
- **Word・Excel・PowerPoint**　文字と表だけを表示します。直せません。図や書式は「既定のアプリで開く」で見てください。古い形式（.doc、.xls、.ppt）と、パスワード付きの物は読めません。
- **PDF**　ページのまま表示します。検索、拡大、印刷は、表示の中のボタンとキーで行います。上のボタンで、文字だけの表示に切り替わります。
- **Markdown**　上に書式の道具が出ます。もう一度押すと外れます。⌘ と B・I、⌘ と Shift と X・E・K でも使えます（この間、左の一覧を開閉する ⌘B は効きません）。画像は貼り付けるか落とすと、隣の `images` フォルダに入ります。
- **行への指摘**　文字を選ぶと「引用」と「指摘」が出ます。指摘は入力欄の上にたまり、次の依頼と一緒に、ファイル名・行番号・選んだ文字が送られます。
- **外で開く**　ファイルの右クリックと「…」に、「既定のアプリで開く」「フォルダで見る」「別の名前で保存」があります。開くと動くことのある物は、先に確かめます。

### 端末

- **分割**　端末の右上の道具か「…」から、左右・上下に 8 枚まで分けられます。⌘D で右、⇧⌘D で下（Windows と Linux は Ctrl+Shift+D と Alt+Shift+D）。`exit` した端末の枠は閉じます。
- **枠の操作**　境目はドラッグか矢印キーで動かし、ダブルクリックで半分に戻します。⠿ をつまむと、ほかの枠の上下左右へ移せます。⌥⌘ と矢印で隣の枠へ、⌘[ と ⌘] で前後の枠へ移ります。⇧⌘⏎ でその枠だけを大きく表示し、もう一度押すと戻ります。「枠の大きさをそろえる」は、もう一度押すと元の大きさに戻ります。Windows と Linux では、隣へは Ctrl+Alt+Shift と矢印、前後へは Alt+Shift+[ と ]、大きくするのは Alt+Shift+Enter です。
- **見え方**　選んでいない枠は少し薄くなります。割合は「テーマ」の「端末」で決めます。0% で同じ濃さになります。
- **会話へ渡す**　端末の文字を選ぶと、すぐ上に「会話へ」が出ます。押すと入力欄に入り、送る前に書き足せます。右クリックと、⌘（Windows と Linux は Ctrl+Shift）と改行でも同じです。
- **見た目**　⌘ と `+`・`-`・`0` で文字の大きさを変えます。「テーマ」の「端末」で、大きさ、カーソルの形、点滅を決めます。
- **知らせ**　見ていない端末が終わった時と、中のプログラムが呼んだ時（ベルや通知の合図）に知らせ、タブに印を付けます。見ると消えます。同じ設定で切れます。
- **前の出力**　「端末の出力をこの PC に残す」を入れると、終わりの 500 行を暗号化して 1 週間、会話ごとに 10 件まで残します。端末のメニューの「前の出力」で読み、会話へ渡し、消せます。画面に出た鍵なども含まれるので、既定では残しません。切ると、残した物も消えます。

### 同じ会話を CLI の画面で続ける

Claude Code と Codex の会話は、チャットの代わりに、その AI の CLI の画面で続けられます。CLI だけにある命令や表示を使いたい時に使います。

- **開く**　入力欄の `>_` か、会話の「…」、コマンド一覧（⌘K）から開きます。ショートカットは設定の「キー」で決められます（初めは空です）。同じ会話の続きなので、AI は前の話を覚えています。
- **使う**　キーの操作は CLI のままです。別の会話へ移っても動き続け、左の一覧に印が出ます。その間に届いた依頼は、チャットに戻るまで待ちます。
- **端末を並べる**　上の分割のボタンで、CLI の横や下に端末を開けます。CLI が終わっても、並べた端末は残ります。
- **戻る**　「チャットに戻る」か、CLI の中で `/exit`・`/quit`。CLI で話した分がチャットに入り、続きをそのまま頼めます。CLI の中で `/clear` や `/new` を使うと、戻った後は新しい方の続きになります。
- **開けない時**　作業中、答えを待つ質問がある、裏の仕事やゴールが動いている、AI がまだ知らない会話（写したばかり、別の AI の答えだけがある）では、理由を知らせます。ボットと部屋の会話、ほかの AI では使えません。
- **違い**　CLI の画面では、許可はカードではなく CLI の中で聞かれます。「読み取りのみ」の会話も CLI の中で本人が許すと変更できるので、開く前に確かめます。鍵の要る道具のサーバーは Codex には渡さず、渡していない物を上に示します。Shikaki だけの道具（AI のブラウザなど）は動きません。

### 道具のサーバー（MCP）

「AI 接続」の「道具のサーバー（MCP）」で一度つなぐと、Claude Code・Codex・ACP の AI が、どの会話でもその道具を使えます。

- **追加**　サーバーの説明にある JSON、`claude mcp add` や `codex mcp add` の行、アドレスを貼り付けます。読めた中身を見てから足します。手で書くこともできます。
- **取り込む**　Claude Code、Codex、開いているフォルダの設定で見つけた物を写します。元のファイルは変えません。
- **入切と編集**　スイッチで切ると、次の依頼から渡しません。保存した鍵は二度と表示せず、空欄のまま保存すると元の値を保ちます。別のプログラムや別の宛先へ変えた時は、入れ直しが要ります。
- **この会話で使える物**　会話のメニューの「使える道具とスキル」に、つながり方、道具の名前、「/」で頼めることが並びます。つながらない物があると、入力欄の上に数が出ます。押して理由を見て、つなぎ直せます。
- 「読み取りのみ」の会話と、組織の決まりでプラグインを止めている時は渡しません。SSE で話すサーバーは Codex では使えません。

「新しい版を確認」を押すと、Claude Code と Codex の最新の版の番号を npm の公開情報に尋ねます。更新は、動かすコマンドを見せて、確かめてから行います。その AI が作業中は更新しません。Shikaki 自身の更新で止まった会話は、新しい版が起動した時に続きから始まります。

### スキル

決まった手順や書き方をまとめて、AI に渡す物です。「設定」→「ライブラリ」で作り、直します。

- **作る・直す**　`SKILL.md` と、いっしょに使うファイルをフォルダの形で持ちます。保存するたびに版が残り、「履歴」で差分を見て、前の版へ戻せます。戻しても、新しい版として残ります。
- **取り込む**　フォルダ、zip、公開の GitHub、この PC の Claude Code・Codex・Antigravity から取り込めます。コマンドや動くファイルが入っていると、全部を見せてから聞きます。
- **会話で使う**　入力欄の「＋」か「会話で使う」で札が付き、その依頼と一緒に渡ります。編集・再送信・↑ で前の依頼を戻すと、札も戻ります。長すぎて AI が読めない時は、送る前に知らせます。
- **この PC の AI へ入れる**　Shikaki の会話で使うだけなら要りません。端末などで AI を直接使う時に、そのフォルダへ写します。更新と削除は Shikaki が置いたファイルだけで、あなたが足した物には触れません。同じ名前のフォルダをほかのスキルが使っている時は、別の名前で入れるか、代わりに入れるかを選びます。
- **戻す**　入れ替えた時に場所をゆずった物は「残してある物」に並びます。「戻す」を押すと、今そこにある物が代わりに残ります。
- **組織で使う**　スキルを提案し、承認されると全員に届きます。同僚が先に新しい版を出していたら、送る前に知らせ、両方の変更を合わせられます。組織へ送れるのは文字のファイルだけで、合計 6 万字までです。

## English

Choose **On my own**, check the [available agents](images/detect.png) and try a temporary folder. Inspect the trust prompt before proceeding. With a local model, choose **Small change**, compare the proposal against the file list and accept it to create a new note. Read-only tasks record approval without creating a file. Without any AI, choose **Connect an AI** first. Return to the same chat after a restart or search settings for **Restart introduction**.

For teams, review the disclosure before entering a gateway address and organization ID or invitation. Use [organization sign-in](LOGIN.md) to verify your work account. Check Skills and tools, then open the first assignment. Operators can choose a deployment, check the connection, set up and test sign-in, invite members and set policies.

Without a server of your own, choose **Create an organization at Supabase** and paste one access token. Pick a project or make a new one, and the database and your registration as owner are set up. The token is never stored. Then make invites under People and give each link to one person. A link works once within 7 days, and you can withdraw it before it is used. To require company sign-in, use an [HTTPS Gateway](HOSTING.md).

In **AI accounts**, choose a provider and label each registration. Use the CLI’s own sign-in or a separate API key. Chat selection takes precedence over folder, parent worktree and global defaults. New requests and terminals use the new selection. Send a summary yourself if needed. Work-only folders reject personal and unclassified PC defaults. The organization receives only the account category as account metadata. Usage covers Shikaki calls on this device, excluding terminal activity. Weeks start on Monday. Missing values are unknown. Never share accounts or rotate to bypass limits. Unregister to keep recoverable settings. Deleting storage leaves chats and OS keychain entries intact.

Open a trusted directory. Use ＋ for parallel chats. Enter submits and Shift+Enter inserts a line break. Sending during a turn queues the next prompt. Remove a pending item with × or interrupt the active turn. The fork icon copies history through that message. The header offers search, Markdown export, files, Git, terminal and local preview. Use Alt-click in preview to quote an element and add your note before sending. The editor checks for concurrent changes. Git commits only the index when changes are staged. An empty index selects all tracked changes. Stage new files using ＋. Choose an empty folder for a new worktree. PR checks require an authenticated gh CLI.

Cmd/Ctrl+K opens commands. Defaults for chat, search, terminal, files, Git, schedule and settings are N, F, J, E, G, U and comma. Customize in settings. The two PTYs survive closing a panel and end at app exit. Threads and waiting turns survive restarts. In-flight processes are interrupted. History pages contain 80 messages. A new provider receives up to 16 recent messages when native resume is unavailable.

Use the [calendar in the composer](images/chat-schedule.png) to schedule a single task, repeat on selected days or set an interval. With no days selected, a repeating task runs daily. Times here are local to your device.

Open [Schedule](images/schedule.png) to manage tasks and view their history. Check the model, enter the task and choose weekdays, daily or Mondays and a time. Check the next runs before scheduling. You can also pick a local date and time for a single run, an interval in minutes or five-field cron with an IANA zone. Missed runs over a minute late are skipped or coalesced into one run. Leave the app running for timely dispatch. Failures retry after 30 and 60 seconds. Use idempotent tasks.

Changing the provider or model skips scheduled runs. Use Restore in the [schedule warning](images/schedule-model.png) to return the chat to its scheduled model. Newly created schedules also remember the reasoning effort for this action. Check the last result and manually run a missed task if needed. Restoring the model does not replay skipped runs. Each chat keeps separate drafts for the composer and the scheduling page until the app closes.

The built-in model is a small text-only assistant. It uses up to about 10 KB of input and generates up to 768 tokens. Review its output. It cannot read your files or run commands. Quote files or attach up to five files of 2 MB each. PNG, JPEG and WebP need a compatible API, Claude Code, Codex or an ACP agent. The queue discards attachment bytes after execution.

In AI providers, check installed CLIs, select models or add individual IDs and sign in through each CLI as needed. Choose what the AI may do in the bar on top of the composer, next to the folder and the branch: **Read only**, **Edit this folder** or **Allow everything**. While editing, Claude Code asks about each command or tool that needs permission. **Allow in this chat** remembers one for this conversation, and the same menu takes it back. Codex may change this folder only. **Allow everything** never asks and can change anything on this computer, so keep it for requests you trust. Type / to use the skills and commands of Claude Code. Scheduled runs only read. Other CLIs, ACP and MCP can write or run commands without prompting. Enable writes for that connection in the conversation first. Read and review policies and scheduled runs block them. Interactive AI terminals also require explicit consent. API profiles take a full endpoint, a model ID and an optional key. A blank key preserves the saved key only for an unchanged URL. Use the clear button to remove it. Replace RESOURCE for Azure and PROJECT for Vertex. Keep the model placeholder. Vertex uses an access token. Bedrock accepts a bearer token or AWS credentials JSON. Renew temporary credentials yourself. Ollama and LM Studio require their local services.

Select a trusted executable for ACP or MCP with one argument per line. For MCP send an asterisk to list tools, then a JSON object with name and arguments. Review the permission card. Respond to structured questions with JSON.

### Models, workspace tabs and sharing

- Click the [model name](images/model-picker.png) in the composer to search across providers. Select an account or reasoning level where available. Model changes wait for active and queued turns to finish. Availability depends on your plan and CLI version.
- Files, changes, terminals, the browser, pull requests, search, [artifacts](images/artifact.png) and Work share one row of tabs beside the chat. Drag or pin them, or split the area in two, side by side or one above the other. The layout is kept per chat and survives a restart. Schedule and Settings open on separate pages. Back returns to the workspace.
- **Lists and folders**: the folder button clones an address, makes a project or adds every repository inside a folder; dropping folders works too. Right-click a chat to duplicate, mark unread or delete it, or hold ⌘/Ctrl or Shift to pick several. Drag repositories, or use Option/Alt with the arrows, and choose the order above the list. A worktree takes a status and a note that stay on this computer.
- **Canvas**: “+” in the work area makes a canvas for notes, shapes, lines, drawings, pictures and project files. Double-click to write, pull the dot beside a card to connect it, and add the selection to the chat to have the agent work on the same file. Both sides can draw at once. It is saved by itself as JSON Canvas (`.canvas`), which other programs open, too; pen strokes and kinds of shapes are additions of ours.
- **Marks while you write**: `**bold**`, `*italic*`, `` `code` `` and `- lists` take shape as you type. Select words for a small bar, or press ⌘B for bold and ⌘I for italic (Ctrl on Windows). Shift+Enter continues a list, and once more on an empty item ends it. The AI receives exactly the characters you typed.
- **Notes on a page**: press ⇧⌘E (Ctrl+Shift+E) in the browser, then click an element or drag over a region and write what should change. ⌘↵ keeps the note under a number. Notes gather across pages, and **Hand over together** puts all of them with their pictures into the input without sending. Draw with D, erase with E, open the list with L, and take a still with ⇧⌘D. What you began waits on its page until the app quits. A message holds up to 20 attachments.
- **Shape a page or an HTML file**: the pen beside the address lets you move, resize, rewrite and restyle elements of the page you see. “Add to chat” turns what you changed into a request for the agent; the page itself stays as it is. For an HTML file choose “Look”: only what you changed is written into the file, and nothing is saved until you save.
- Choose Artifacts on a code block to save a copy in this chat. Each save creates a version. A chat holds up to 200 artifacts, each limited to 32,000 UTF-16 code units per version. Many emoji count as two units. HTML previews render a limited set of elements without scripts.
- Open Share on a saved version. With an organization gateway, select a recipient and review the content before sending. The recipient can open a copy under Files → Artifacts → Shared with me. It includes the title, format, version and body. Later edits stay local. Reopening in the same chat reuses your copy. Senders can check the status and [cancel a pending share](images/share-cancel.png) in Artifacts. Cancellation cannot erase data already delivered. In personal mode you can export and import JSON containing the full text.
- Selecting one person shows their current role and memberships. For multiple people, both fields default to no change. Replacing memberships with an empty list removes all memberships for the selected people. Review the [changes per person](images/members-confirm.png) before saving. Update the gateway to a version supporting partial role and membership updates.
- Review permissions in Settings → Plugins. Compare theme previews and adjust typography, spacing and terminal colors in Theme. Organization administrators can manage membership and roles in Departments, people and roles.

### Daily workflow

- Use @ at the end of a draft to attach a file. Start with / for commands. Select with arrows, then Tab or Enter. Text drafts persist locally per thread. Reattach unsent files after restarting.
- The clock in the chat list, the command palette and the first screen open “Bring in past chats”: up to 300 recent chats of Claude Code and Codex on this computer. Narrow them by source, folder or search, and select one to look inside. Continue one, or check several to bring them in together. The original records are only read, and what follows is written to a copy. Long chats keep their latest 300 messages. When the original folder is gone, choose another one; the AI then starts from what was said.
- **Folders**: the chip with the folder name beside the title of a chat, the menu of a folder in the list, and the command palette open its page. Write instructions, add documents, and see what is remembered. Every AI you use there starts with it, and it stays out of the text of your chat. Documents can be dropped in as files (text, Markdown, HTML, PDF, Word, PowerPoint, Excel; up to 25 MB each), fetched from a public https page, or written as a note; “Save as a document” under an answer adds that answer. Only the text is kept. Press a document to see exactly what an AI gets. With many documents, an AI gets the beginnings and the passages that fit the request.
- **Memory**: after a chat rests for 90 seconds, its AI looks for things worth keeping and offers them at the top of the chat. Nothing is kept until you choose it. Each folder and Settings > Memory can keep them without asking, except rules, or turn this off. Claude Code and API connections can do this, and it counts toward their usage. In other chats, only a request that asks to remember something becomes an offer. Settings > Memory holds what concerns you in every folder, and can take over what another AI knows about you.
- A change to instructions, documents or memory reaches a running chat with your next request. Requests that start with / are sent as they are.
- The conversation menu renames, pins, archives or splits chats. Both panes accept prompts. Create a worktree from the branch icon: pick a base, a name, the first request and one or more agents, and each one starts in its own worktree. Removing a worktree first lists uncommitted changes, unpushed commits and chats. The branch stays. Edit or promote queued prompts with their controls. The lightning button (Cmd/Ctrl+Enter) tells Claude Code or Codex at once without stopping it; it reads the note at its next step, and long commands move to the background. An AI that cannot be told midway is stopped, and the new request goes first. After you stop a turn, the remaining requests are held until you choose to send them. Existing side effects remain.
- **Setup, start and test.** The ▷ button above a conversation sets and runs three commands per repository. Suggestions come from its files. When a test fails, **Hand to AI** puts the command and the end of its output into the input. A server that starts can be opened beside the conversation. With a setup command, the first request of a new worktree waits until the setup is done, and the files you chose, such as `.env`, are copied there. The commands stay on this computer.
- **Issues and PRs.** In Develop, the pull request button on a repository lists reviews that wait for you, your own pull requests, the open ones and the issues. The number counts the reviews. **Start on this issue** puts its text into the first request, where you can read and change it. A pull request opens in a folder of its own: nothing runs until you trust it, and the AI starts with read access. A pull request made from an issue suggests `Closes #n`. This uses the official `gh` command and its sign-in.
- In Git select a file and toggle split view. Use ＋ beside a hunk or line of modified text to stage it, then − in the index to undo. Stage new and deleted files as a whole. Unchanged lines open twenty at a time, and the space button hides changes of spaces alone. The speech bubble quotes a line into the chat, or a range with Shift.
- **Conflicts** open place by place: keep your side, theirs or both (keys 1, 2 and 3), write the lines, or ask the AI, whose answer is only used once you take it. A file with conflict markers cannot be staged.
- **History.** The menu of a file lists its commits, across renames, and shows who changed each visible line last. The sparkle next to a commit message or pull request asks the AI of the chat for a draft from the staged change. Lines that look like keys, `.env` and lock files are left out.
- Commit, push and create a pull request from the Changes tab. A push only happens when you press it. In the pull request tab, refresh or rerun checks, mark it ready and merge. Notes on lines wait on this computer until you send them as one review, which puts each at its line. Read, answer and settle what others said, or hand it to the AI together with the log of a failed check. Nothing is sent when the pull request changed in the meantime.
- File, content and declaration searches show up to 100 results. Use the editor to preview Markdown, view images, replace text, undo changes and save with Cmd/Ctrl+S. The file menu manages tabs, creates Markdown at the project root and moves saved text to the OS trash. Undo and redo cover ten file operations per session while the app is running. When quitting with unsaved files or artifacts, [choose to save all, discard, or go back](images/quit.png). Viewing an older version without editing it does not count as an unsaved change. A failed save stops the exit.
- On macOS you can talk with a conversation: the waveform button stands where the send button is while the input is empty. Your words are recognized and the answers are read by this computer alone, and no sound is kept. It does not hear while it reads; “Interrupt” or Esc stops the reading. Code, tables and addresses are left to the eyes. The talk ends when you go to another conversation, lock the computer, or stay silent for five minutes while nothing is at work.
- The browser opens any site beside the chat, in as many tabs as you like, and keeps you signed in. With Claude Code and Codex, the agent can open, read and use pages of its own there, with sign-ins of its own. It asks before it first looks at a site and before it first uses one. It asks each time before it sends, buys, deletes, fills in a secret or hands over a file, except on this computer’s own pages and in chats where everything is allowed. Touch its page and it waits until you give it back. What a button does is judged by its words and its form, so a button that is only a picture may be pressed without a question. Candidates come from local URLs printed in this session’s terminals. Review captures for sensitive information before attaching. “Compare screen sizes” shows the same page as a computer and as a phone, up to three screens, with sizes to choose or type. Links and scrolling go together, the camera takes all of them in one picture, and a chosen element says on which size it was seen. Phones are told apart by size and by the name they give to servers. Touch and the differences of phone browsers are not reproduced.
- The arrow above a conversation at the side swaps it with the one in the middle. The palette also has the next and the previous worktree. The ring beside the name of the AI shows what it can still keep in mind and the tokens the conversation has used.
- Search the palette by command, thread or filename. Cmd/Ctrl+B toggles the sidebar. Cmd/Ctrl+digits select threads or editor tabs. Drag the divider or use the arrow keys and Enter to reset it. On narrow screens, close the active panel to return to chat.

- **Tabs**: Cmd/Ctrl+Shift+A finds any open or recently closed tab. Drop a tab on the right edge to split the area side by side, or on the lower edge to place one half above the other; the menu of a tab does the same and turns the direction later. Buttons next to “+” open a terminal or a canvas at once. Double-click a tab to name it; a name of your own has a dotted line. The palette has the last used tab, back and forward through tabs, and the next tab of the same kind or the next terminal. They take keys of your choice in the settings. Hold tabs together under a name and a color: right-click a tab, or choose several with Cmd/Ctrl and Shift first. Press the name to put the group away, drag it to move all of it. “Save this layout” in the same list keeps the open tabs, the split and the groups under a name; any conversation or worktree of the repository can restore it. Files that are not saved, running terminals, private tabs and pages of the agent stay open, and Undo brings back what was there before.
- **Files**: a CSV opens as a table that you change cell by cell; only the cells you change are written anew. Word, Excel and PowerPoint files show their text and tables, PDF files their pages. Markdown has tools for formatting, and pasted pictures go into `images` beside the file. Choose lines in any file to quote them or to comment on them; comments wait above the input and go with your next message. The menu of a file opens it in its usual app, shows it in its folder, or saves a copy.
- **Terminals**: choose text and press “To the chat” to put it into the input. ⌘ with +, − or 0 changes the size of the text (Ctrl+Shift on Windows and Linux); the cursor and more are under Theme. A terminal out of sight that ends, rings or notifies tells you and marks its tab. Keeping the output for after a restart is off until you turn it on, encrypted, and limited to a week. Split a terminal with ⌘D and ⇧⌘D (Ctrl+Shift+D and Alt+Shift+D), up to eight in one tab. Drag the bars between them, take one by its handle to put it on another side, press ⇧⌘⏎ (Alt+Shift+Enter) to enlarge one, and make them even from the menu. Programs keep running wherever they are moved.
- **The same chat in its CLI**: a Claude Code or Codex chat can go on in the screen of its own CLI, from `>_` next to the input. The agent knows what was said before, and what you say there comes back into the chat when you choose “Back to the chat” or leave with `/exit` or `/quit`. Requests that arrive meanwhile wait. Permissions are asked in the CLI instead of on cards, and a read-only chat asks first, because you can allow changes there. Servers that need a key are not given to Codex, and tools only Shikaki has do not work there.
- **Tool servers (MCP)**: connect one once under AI connections and Claude Code, Codex and ACP agents can use it in every chat. Paste what the server documents, take over the settings of Claude Code, Codex or the folder, or write it by hand. Keys are encrypted and never shown again. “Tools and skills” in the menu of a chat shows what is connected and tries again. Read-only chats get none.
- “Check for new versions” asks the npm registry for the latest version of Claude Code and Codex. An update shows its command and asks first. Chats that an update of Shikaki stopped go on in the new version.

### Inbox and handovers

- Connect mail or chat services in Settings. A new connection is read once right away, so you see the number of messages or the reason it failed. Messages with a question, a clear request or a near deadline go to **Action needed**. This is decided by rules on your computer, without an AI, and your own choice always wins.
- **Ask an AI to connect it**: in Connections or the inbox, say what should arrive, such as “messages to me in Slack”. The AI looks through the tools of your MCP servers and shows each call before it runs. Press **Try it** to see samples and **Connect** to have them arrive at an interval. It only reads. Keys go into a field of their own, never into the conversation. Samples reach the AI you chose. This works with Claude Code and API services. Servers that need a sign-in are not supported yet.
- Say in a few words how to answer and press Enter. Claude Code writes the draft when it is available, otherwise an API or the model on this computer. It receives no files and no tools and runs in an empty folder. You see exactly what is sent, and can skip that check later for each pair of service and AI. Nothing goes out before you confirm the recipient and the text.
- When an answer only proposes a change because the chat is read-only, use **Switch to editing and go ahead** and allow the write. Below an answer that changed files you can open the diff or return to the state before that request.
- In **Work**, collect the request, the evidence and the result. **Hand over** starts with the changed files, and a Claude Code chat can draft the current state, decisions and open points. Only the text in that window is sent. The Work tab then shows whether your colleague has picked it up.

## AI ごとの機能 / What each AI brings

入力欄の「＋」と、モデル名の中にまとめています。その AI が持つ物だけが出ます。

| 機能             | Claude Code         | Codex                   | 始め方                                                                                                                                       |
| ---------------- | ------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 先に計画を立てる | ○                   | ○                       | 「＋」から。計画を許可すると、そのまま実行へ進みます                                                                                         |
| ゴール           | ○                   | ○（使う量の上限も付く） | 「＋」か `/goal`。どうなれば終わりかを書きます。入力欄の上に進みが出て、休止・再開・取り消しができます                                       |
| レビュー         | ○                   | ○                       | 「＋」か `/review`・`/code-review`。未コミットの変更、ブランチとの差、コミット、言葉から選びます。「直してもらう」は入力欄に下書きを入れます |
| ワークフロー     | ○                   | —                       | 頼むと、始める前に手順を見せます。段階と担当ごとに中身を読めます                                                                             |
| 時刻で動く予定   | ○                   | —                       | 「5 分ごとに確かめて」と頼みます。Claude Code が動いている間だけ有効です。アプリを閉じても残す予定は、カレンダーの印から作ります             |
| 答え方・担当     | ○                   | —                       | モデル名の中。担当には `.claude/agents` の物も出ます                                                                                         |
| チーム           | ○（端末の中）       | —                       | 「＋」から。Claude Code の試験的な機能です                                                                                                   |
| 推論の深さ       | max・ultracode まで | max・ultra など         | モデル名の中。ultracode と ultra は、何人もの担当を使うので使用量が大きく増えます                                                            |

- Claude Code が「読み取りのみ」の時は、命令と道具を渡していないので、上の多くは使えません。「フォルダ内を編集」に切り替えます。
- 停止を押すとゴールも休みます。アプリを閉じた時も休み、「ゴールを再開」を押すまで動きません。
- ほかの AI（ACP）は、名乗ったモデル・モード・設定・命令がそのまま出ます。モードによっては、許可の聞き方も変わります。OpenCode で確かめました。ほかの物は未確認です。
- 有料のクラウドレビュー（`ultrareview`）は、一覧に出しません。使う時は端末から、費用を確かめて始めてください。

**English.** The + next to the input and the model name hold what each AI brings along; only what the chosen one offers is shown. _Plan first_ shows a plan and changes nothing until you approve it. A _goal_ says what has to be true at the end: the agent goes on round after round, its progress stays above the input, and stopping or closing the app lets it rest until you resume it. A _review_ reads uncommitted changes, the difference to a branch, one commit or whatever you describe, and lists its findings with their place. Claude Code also has workflows, moments at which it goes on by itself while it runs, ways of answering, agents of your own from `.claude/agents`, and teams, which are experimental and work in a terminal. Efforts such as _ultracode_ and _ultra_ bring in many agents and use far more. Read-only Claude Code has no commands or tools, so most of this needs _Edit in folder_. Agents that speak ACP show the models, modes, settings and commands they name; this was checked with OpenCode only. The paid cloud review `ultrareview` is left out of the list on purpose.

## ボット / Bots

左の一覧の「ボット」から作ります。ボットは、名前・顔・役割・記憶を持つ AI です。毎回説明しなくても、自分の役割と前に決めたことを知った状態で始まります。Claude Code・Codex のほか、OpenCode・Antigravity・Gemini CLI・Cursor・GitHub Copilot などの CLI、API の鍵を入れたサービス、手元の Ollama でも動きます。

- **動かす AI**　作る画面の「動かし方」で選びます。AI によって、できる事が違います。
  - Claude Code と Codex は、すべて使えます。
  - OpenCode は、決めた時刻や出来事で動く時は読むだけです。
  - そのほかの CLI は、決めた時刻や出来事では動きません。見ていない間、読むだけに抑えられないためです。
  - API と Ollama は、フォルダのファイルを見られず、コマンドも使えません。覚えることと、ほかのボットへの依頼はできます。道具を使えるモデルが必要です。
  - Amp・Aider・Crush・Mistral Vibe では作れません。

- **役割**　作る時に見本から選ぶか、自分で書きます。空のままなら、最初の会話でボットが聞きながら書きます。「これからは〜して」と話すと、役割も書き直します。前の版へ戻せます。
- **記憶**　決まったことや好みを、会話の中で自分から覚えます。覚えた時は会話に 1 行出ます。「役割と記憶」で、直す・消す・書き足すができます。鍵やパスワードは覚えません。
  - 記憶の右上の時計で、変更の履歴が開きます。誰がいつ何を変えたかを 30 日分残し、1 回分ずつ元に戻せます。そのあとさらに変わった物は、戻さずにそのままにします。
  - 「記憶の整理」で、重なりをまとめ、終わったことを外します。毎日か毎週の時刻を決めるか、「今すぐ整理」を押します。あなたが書いた物は変えません。結果はその場で戻せます。
- **使うスキル**　「役割と記憶」の右で選びます。Shikaki のライブラリの物と、AI が持っている物が並びます。合う仕事の時に読んで従うよう伝えるだけで、ほかのスキルを止める物ではありません。
- **会話**　1 つの「いつもの会話」と、話題ごとの別の会話を持てます。上の名前の横で切り替えます。普通の会話の一覧には混ざりません。
- **動かし方**　AI・モデル・許可・仕事場のフォルダを選びます。フォルダの指示と記憶も読みます。
- **頼まれごと**　長くかかる仕事や、あなたの返事を待つ仕事の一覧です。頼むことを上の欄に書くと、専用の会話で始めます。ボットは、進み具合を書き、あなたの番になると質問と選択肢を出します。その場で答えると、続きを進めます。
  - **あとにする**　項目の時計のボタンで、今日このあと・明日の朝・月曜の朝・1 週間後・好きな日時（1 年以内）を選べます。その間は「先送り中」に移り、件数の印からも外れます。時刻になると元の場所へ戻り、知らせます。ボットが新しい質問をした時は、時刻の前でも戻ります。
- **見回り**　「頼まれごと」の下から頼みます。決めた時刻に、フォルダのコミット・変更・ほかの会話と、覚えていることを見て、手伝えることを 3 つまで提案します。「やってもらう」を押すまで始めません。いらないと答えた提案は、30 日の間くり返しません。答えない提案は 3 日で消えます。
- **会話から渡す**　どの会話でも、入力欄で `@` に続けて名前を打つとボットを選べます（＋の「ボットに渡す」でも同じ）。その依頼だけがボットへ行き、会話の AI は動きません。最近のやり取りと添付も伝わります。答えは、その会話の中に届きます。次に会話の AI へ書いた時、AI もその答えを知っています。ボットに何を伝えたかは、ボットの会話の先頭の行を開くと読めます。
- **ボット同士**　自分の役割でないことは、ボットがほかのボットに頼みます。頼まれたボットは、頼んだボットにできること以上はできません。
- **部屋**　複数のボットと 1 つの会話で話します。ボットが 2 体以上になると、左の「ボット」の見出しに部屋を作るボタンが出ます。参加は 2〜8 体です。
  - 誰も呼ばずに書いた時に答える人を、「最後に話した 1 体」「全員」「呼んだ時だけ」から選びます。入力欄の上の帯で、いつでも変えられます。
  - `@名前` で呼ぶと、そのボットだけが答えます。何体でも呼べます。`@全員` で全員を呼びます。
  - 1 体ずつ順番に話し、後のボットは前の答えを読んでから話します。「全員」の時、付け足すことがないボットは黙っています。
  - ボットも、答えの中の `@名前` でほかのボットを呼べます。
  - AI と許可は、それぞれのボットの設定のままです。許可や質問の返事は「開いて答える」から行います。
  - 停止ボタンは、動いているボットと待っているボットを全部止めます。
  - 上の虫めがねで、部屋の中を探せます。誰がいつ言ったかと、一致した所が並び、選ぶとその発言へ移ります。
  - 部屋を片付けても、ボットはそのまま残り、会話は保管済みに移ります。部屋はスマホの画面には出ません。
- **今日の状況**　左の「ボット」の一番上です。全部のボットの「あなたの番」「提案」「作業中」「最近終わったこと」を 1 枚で見て、そこから答えられます。
- **きっかけ**　頼まなくても、自分から動きます。上の「きっかけ」に足すか、会話で「毎朝見ておいて」のように頼むと、ボットが提案します。提案は「始める」を押すまで動きません。
  - 時刻: 曜日と時刻、間隔、1 回だけ、cron。
  - 出来事: 新しい連絡が届いた時（つないだ連絡先を 5 分ごとに見ます）、仕事場のフォルダに新しいコミットが増えた時、同じフォルダのほかの会話が終わった時。決めた言葉を含む時だけに絞れます。
  - 結果は、きっかけごとの会話にまとまります。知らせることが無ければ、薄い 1 行だけを残して通知しません。
  - ふだんは読むだけです。時刻のきっかけは「ボットの許可で動かす」を入れると、変更やコマンドも行います。出来事のきっかけは、いつも読むだけです。
  - アプリを開いている間だけ動きます。1 つのきっかけが出来事で動くのは、1 時間に 12 回までです。
- **休ませる**　休みの間は何も始めません。役割と記憶は残ります。削除すると役割と記憶は消え、会話は保管済みに残ります。一覧の「休み中」の行を押すと、休んでいるボットを隠せます。返事を待っているボットは隠れません。
- **ファイルで渡す**　一覧のボットを右クリックして「ファイルに書き出す」。名前・顔・役割・きっかけ・スキルの名前だけが入り、記憶・会話・フォルダ・許可は入りません。鍵やパスワードに見える文があると書き出しません。受け取る側は、新しいボットを作る画面の「ファイルから受け取る」で選びます。役割を読んで直してから作れます。許可は「読み取りのみ」から始まり、きっかけは止めた状態で入ります。
- **知らせること**　返事が必要な時・終わった時・失敗した時の通知を、ボットごとに選べます。

**English.** Create a bot from _Bots_ in the list on the left. A bot is an AI with a name, a face, a role and a memory of its own, so it begins every conversation knowing what it is there for. It needs Claude Code or Codex. Pick a role from the ideas, write your own, or leave it empty and settle it in the first conversation. It keeps what was decided by itself, shows a line whenever it does, and never keeps keys or passwords; correct or delete all of it under _Role and memory_. Under _Routines_ it begins by itself: at set hours, or when a message arrives, new commits appear in its folder or another conversation there finishes. Ask for it in the conversation and it suggests one, which runs only after you start it. Routines only read; those with set hours may use the permission of the bot if you say so. _Tasks_ lists what it takes care of; when it is your turn, it asks there with answers to choose from, and goes on once you answer. On its _rounds_ it looks at the folder at a set hour and suggests up to three things, which it begins only when you say so. _Today_ shows what all bots need, suggest, do and have finished. Type `@` and a name in any conversation to hand a request to a bot: the agent there stays out of it, the bot hears what was said lately, and its answer arrives in the same conversation, where the agent knows of it from then on. Bots may also ask each other, but never for more than they may do themselves. With two bots or more you can make a _room_ and talk with up to eight of them in one conversation. They speak one after the other, and each has read what was said before. Choose who answers when you name nobody: the last to speak, everyone, or only those you call. `@` and a name calls a bot, `@all` calls everyone, and bots may call each other the same way. Each keeps its own AI and permission, one stop ends all turns, and closing the room keeps the bots. Each routine keeps its results in a conversation of its own and stays quiet when there is nothing to tell. They run only while the app is open. The clock beside its memory shows who changed what in the last 30 days and takes a change back. It can put its memory in order at a set hour or at once; what you wrote yourself stays as it is. Choose _skills_ it should read before work that they fit. Put a task off with the clock on its card until a time within a year; it comes back then, or earlier when the bot has a new question. The magnifying glass of a room finds what was said and by whom. Right-click a bot to save its name, face, role, routines and the names of its skills as a file; its memory, conversations, folder and permission stay with you. Whoever takes the file reads the role first, and the bot begins with reading only and with its routines switched off. The _resting_ row hides bots that rest. While it rests it begins nothing. Deleting it removes its role and memory, and its conversations stay in the archive.

## スマホ連携 / Mobile access

同じ LAN のスマホのブラウザから、PC の会話の続きができます。アプリは要りません。

1. PC の「設定 › スマホ連携」で「この PC への接続を許す」を入れます。LAN が 2 つ以上ある時は、信頼できる方を選びます。
2. 出た QR をスマホのカメラで読み、ブラウザで開きます。QR は 90 秒間、1 回だけ使えます。
3. 証明書の警告が出たら、証明書の指紋（SHA-256）が PC の画面と同じかを見比べてから進みます。確かめられないブラウザでは使わないでください。

**一覧**　許可や質問で止まっている会話が先頭に来て、次に実行中・未読・それ以外の順に並びます。言葉で探せます。ボットは顔から開きます。

**会話**　答えは書かれるそばから出ます。上へ戻ると前の発言を足します。開くと既読になります。許可・質問・計画の承認には、PC と同じカードで答えます。作業中に書くと順番を待ち、「割り込み送信」か「すぐ伝える」で先に届けられます。止める、待っている依頼を取り消す、止めた後に残りを続けることもできます。

**新しい会話**　右上の鉛筆から、信頼済みのフォルダを選んで始めます。AI は、そのフォルダで最後に使ったものです。PC で開いている会話は動きません。

**スマホからはできないこと**　許可の段の変更、フォルダの信頼、設定、ファイルの閲覧、添付、部屋、ボットの「頼まれごと」への返事。どれも PC で行います。

- 出るのは新しい順に 200 件までの会話です。片付けた会話は出ません。道具の長い出力は途中を省きます。
- 送った依頼は PC の設定で動きます。外部の AI を使う会話では、費用が出ることがあります。
- 通信が切れると、自動でつなぎ直します。PC 側で止めるか再起動すると、渡した鍵はすべて無効になります。もう一度 QR を読んでください。
- 端末ごとの取り消しは PC の同じ画面で行います。鍵はブラウザのタブの中だけに残ります。
- 他人と共有するネットワーク、ポート転送、外部のプロキシでは使わないでください。

**English.** Go on with your conversations from the browser of a phone on the same network; no app is needed. Turn on _Settings › Mobile access_, scan the code (it works once, for 90 seconds), and compare the certificate SHA-256 with the one on the computer before you accept it. What waits for you stands first in the list, followed by what is running, unread and older. Answers appear as they are written, and permissions, questions and plans are answered with the same cards as on the computer. You can send, stop, tell a working agent something, take back what waits, and begin a conversation in a folder you already trust; the computer keeps showing what it showed. A phone cannot raise permissions, trust a folder, change settings, open files, attach anything or use rooms. A broken line is picked up again by itself. Turning access off or restarting the app ends every pairing. Paid providers may incur costs. Never forward this port.

## 作業を保つ / Keeping your work

- macOS のマイクボタンを押したときだけ音声認識とマイクのアクセスを求めます。表示言語の端末内認識に対応している場合、短い発話を下書きに追加します。認識結果を確認し、自分で送信します。停止や会話切替は入力の取り消しになります。
- Cmd/Ctrl+R は会話と編集途中のタブを退避して画面を読み直します。入力フォームが開いている間や録音中はデータのみを更新します。容量警告が出たときは未保存の内容を保ったまま空きを確保してください。
- 作業ツリーを作成したフォルダを親として記録します。別のツリーへ切り替え、削除対象のファイル・変更を確認します。変更、未追跡、無視ファイル、編集途中、実行中、下書き、端末、有効な予定、子のあるツリーなどは削除できません。確認は60秒間有効で、実行前に再検査します。対象の会話は退避し、ブランチは残します。

Use the microphone on a supported Mac to dictate into a draft. Access is requested on use. Verify the result before sending. Cmd/Ctrl+R preserves unsaved tabs and drafts. Protected forms refresh their data in place. Free disk space before quitting if a write failed. Review worktree contents from another tree. A parent cannot be removed before its children. Removal rechecks changes and active work, archives conversations and keeps the branch.

## フォルダの信頼 / Folder trust

初回と別の worktree では、表示された実パスと出所を確認して「このフォルダを信頼する」を選ぶ。信用できない場合は別の場所を開く。許可は端末ごとで、ディレクトリの差し替えやリンク先の変更時に再確認する。同じディレクトリ内の更新は検出しない。信頼後は Git の設定・フック・フィルターや外部 CLI が参照する MCP、スキルによってコマンドが動くことがある。アプリはプロジェクト内の MCP 定義を自動登録しない。

Review the resolved path, contents and origin before trusting each folder or worktree. Choose another folder to decline. A replacement directory needs new approval. Edits inside a trusted directory do not reset trust. Git helpers and external agents may execute code after approval.

CLI の自動検出を限定するには SHIKAKI_CLI_PATH に許可する実行ファイルのディレクトリを絶対パスで指定します。区切りは OS の PATH と同じです。画像の例は専用の模擬ディレクトリを使っています。

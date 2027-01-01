# 引き継ぎ / Handoff

休暇や担当変更で、途中の仕事を別の人やエージェントへ渡す。

|観点|受け入れ条件|
|---|---|
|項目|個人の packet は version, id, work, from, goal, progress, decisions, unresolved, files, agent と、送る人が残した確認の記録 evidence（20 件まで。送る前に 1 件ずつ外せる）。組織では宛先 to、owner、approver、revision、状態と時刻を外側に持つ|
|状態|申出 pending → 受領 open → 提出 review → 承認 done。受領前なら申出者が cancelled にできる。差し戻すと open に戻る。accepted は受領時刻。|
|権限と保存|個人はプレビューのJSONを自分で別PCへ移して貼り付ける。組織は指定先が受領し、申出者が承認する。エージェントを選んでも勝手に実行しない。|
|失敗時|異なる宛先と二重の受領を拒否。未受領を一覧に残す。鍵、本文、ファイル実体を自動で含めない。|
|指標と検査|未受領数と受領までの時間。別環境で未解決点を表示し、1分以内に再開できることを目標にする。|

Keep the current owner until acceptance. Transfer decisions and open questions without credentials.

実装と試験の記録は [検証範囲](../VERIFICATION.md) に置く。未記載の条件は未確認。

[端末の型](../../core/work/handoff.ts) と [窓口の実装](../../hosting/private/Work.php) は目的・試験結果・証拠の改行を保持し、それぞれ最大4,000 UTF-16符号単位。共有時は revision と本人の端末を確認する。個人用の貼り付けは同じIDを二重に取り込まない。組織では記録の再取得で受領を確認する。個人用JSONを渡した相手の受領は追跡しない。

Portable JSON carries no receipt. The shared envelope stores the acceptance timestamp separately from the open state. Only the selected recipient can accept. The desktop starts a local draft and leaves execution to the recipient.

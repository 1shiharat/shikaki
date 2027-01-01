# 来歴 / Provenance

変更行の作成条件をコードレビューで調べる。

|観点|受け入れ条件|
|---|---|
|項目|record に version, work, revision, commit, path, start, end, requester, agent, model, skill, playbook, policy, tests, approver。照合用の digest を併記|
|状態|未記録 → 記録 → 検証。照合に失敗した記録は不一致。|
|権限と保存|個人はGitに記録する範囲を選ぶ。組織では仕事の参加者が外に出す内容を確認する。|
|失敗時|Git notesで運ぶ。未知の行・作者は不明。指紋の一致は本人性の保証ではない。|
|指標と検査|記録行数、照合不一致数。Gitだけで読めること、範囲外は不明、本文を一文字変えると検証失敗。|

Use Git notes with line ranges. Missing attribution stays unknown. Check content against the recorded digest.

実装と試験の記録は [検証範囲](../VERIFICATION.md) に置く。未記載の条件は未確認。

記録するのは明示した追加行と仕事の対応。最後の成功実行に関連付けたスキルと手順の名前・版を保持する。既存の版1の記録で skill の項目が無ければ不明。どの行をAIが実際に書いたかを自動推定しない。履歴を送る操作は行わない。

# 仕事 / Work

連絡や会話の依頼を引き受け、依頼者が結果を確かめる。

|観点|受け入れ条件|
|---|---|
|項目|id, request, requester, owner, agent, model, policy, playbook, skill, links[], evidence[], approver, result, revision, state|
|状態|open → review → done。差し戻しはopenへ。完了後の訂正は新しい版。|
|権限と保存|個人は会話作成で自動作成し本人が確認。共有した仕事は担当が証拠を出し、指定された承認者が判断する。|
|失敗時|証拠なしの完了を拒否。会話、作業ツリー、PR、予定、連絡は種別付きの参照を持つ。版競合で上書きしない。|
|指標と検査|証拠付き完了数と未承認数。会話から自動作成、試験結果の記録、承認までを再起動越しに再現する。|

Opening a conversation creates work. Require evidence before approval and reject stale revisions.

実装と試験の記録は [検証範囲](../VERIFICATION.md) に置く。未記載の条件は未確認。

[端末内の仕事](../../core/work/model.ts) の証拠は testing、diff、capture の種別と本人の入力した値。試験の実行や画像そのものの真正性を検証する仕組みはない。再開すると前の版を残し、証拠・結果・承認者を空にする。組織へは明示的な [引き継ぎ](handoff.md) で送った内容と提出した証拠を渡す。個人の履歴全体は複製しない。

Evidence is a user-supplied test result, diff or capture reference. Reopening clears the current evidence and approval. Shared submissions use the handoff envelope and have a separate revision.

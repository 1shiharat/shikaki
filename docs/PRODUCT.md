# Shikaki

**組織が自分で持つ、エージェント開発環境。**
The agentic development environment your organization owns.

依頼を受けた人が休むと、別の人はどの会話、差分、試験を見れば続けられるか分からなくなる。依頼者も、なぜその変更でよいのか判断できない。Shikaki は依頼から成果を受け取るまでを一つの仕事として残す。個人の作業を勝手に組織へ取り込まない。

A request should survive a change of agent, owner or machine. Keep the decision, evidence and next action together. Start offline. Share a reviewed procedure when a colleague needs to repeat the work. Operate the shared service on infrastructure you control.

## 画面・API・保存で使う語

|日本語|English|識別子|判断できること|
|---|---|---|---|
|[仕事](spec/work.md)|Work|work|何を誰に頼み、何をもって完了とするか|
|[来歴](spec/provenance.md)|Provenance|provenance|どの行に、どの記録があるか|
|[手順](spec/playbook.md)|Playbook|playbook|どの版を再利用するか|
|[方針](spec/policy.md)|Policy|policy|どの規則で許可・拒否したか|
|[引き継ぎ](spec/handoff.md)|Handoff|handoff|誰の受領を待っているか|

最初の5分は、手元でフォルダを開き、依頼を書き、試験結果を添えて確認する。チームでは同じ仕事を引き継ぎ、承認した手順を共有する。運営担当は部門の方針、費用と未処理の仕事を確認する。依頼者は連絡から始められる。組織向けもOSSに含む。

## 境界

人の成績表、本文の無断収集、第三者の鍵の再配布、端末全体の監視、承諾のない送信は作らない。外部のCLIを起動した後の全通信の統制や、エージェントの推測による作者認定も約束しない。ファイルとGitで持ち出せる形を優先する。

The linked specifications define acceptance criteria. See [status](VERIFICATION.md) for shipped and verified scope and [comparison](COMPARISON.md) for official sources. Product names have no inferred origin.

## 次版の計画 / Planned for the next release

以下は次版で取り組む変更です。現行版の運用には[ログイン手順](LOGIN.md)と[集計の説明](SERVER.md)を参照してください。

These changes are planned. For current behavior, see [sign-in](LOGIN.md) and [usage reporting](SERVER.md).

| 対象 | 変更予定 | Planned change |
|---|---|---|
| 未完了のログイン | 組織全体の枠が満杯なら、最も多くの枠を使う接続元を選び、その接続元の最古の未完了記録を外す。 | When the organization is full, evict the oldest pending sign-in from the source holding the most slots. |
| IPv6 | 現在の `/64` ごとの集計に加え、複数の `/64` を含む広い範囲でも要求を数える。 | Count requests across a broader IPv6 prefix as well as each individual `/64`. |
| 利用記録の時刻 | 未来の時刻をサーバーの受信時刻に補正するか、除外した件数を監査記録に残す。 | Clamp future timestamps to the server’s receipt time or log the number of excluded events in the audit trail. |
| 端末の失効 | 端末の紐付けを消すときに失効の印を残し、次の同期で端末に停止を伝える。 | Keep a revocation marker when removing a device link so the next sync can deliver a suspension notice. |

# 製品の選び方 / Choosing a workspace

2026-12-27 に確認した提供者自身の記述（T3 Code の方針だけ 2027-01-01）。対象外・不明は機能が存在しないという判定ではない。

| 製品と公式資料                                                                                 | 得意な場面                                                                                         | 依頼と組織の運営について確認できたこと                                                                                                                      | 証拠から次の手順までの一連の扱い                |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| [Orca](https://github.com/stablyai/orca)                                                       | 並行処理、遠隔環境やスマホからの操作。複数エージェントの指揮と端末の併用を優先する場合の有力な選択 | 複数の実行先を束ねる。部門単位の管理範囲は不明                                                                                                              | 不明                                            |
| [T3 Code](https://github.com/pingdotgg/t3code)                                                 | 複数端末で会話を続け、既存のエージェントに承認を返す                                               | 承認操作も扱う。[管理者の方針](https://github.com/pingdotgg/t3code/blob/main/docs/user/managed-policy.md)で、AI、権限の上限、遠隔接続を端末ごとに制限できる | 不明                                            |
| [Coder](https://coder.com/docs)・[AI Gateway](https://coder.com/docs/ai-governance/ai-gateway) | 開発環境の一元運用と通信経路での統制。端末だけの制御より強い                                       | 自社インフラで作業環境を提供し、[セッションを監査](https://coder.com/docs/ai-governance/ai-gateway/audit/)できる                                            | 不明                                            |
| [GitHub Copilot](https://docs.github.com/en/copilot/concepts/enterprise/policies)              | 既存の企業・組織管理とAIの利用設定を同じ管理面で扱う                                               | 企業と組織の方針を設定できる                                                                                                                                | 不明                                            |
| [Shikaki](PRODUCT.md)                                                                          | 依頼者と実装者が交代する仕事。単独利用から自分たちのサーバーへ移る場合                             | 設計上の単位は成果の受け渡し。実装済み範囲は [検証範囲](VERIFICATION.md) に明記                                                                             | 受け入れ条件は [5本の仕様](spec/work.md) に定義 |

Desktop concurrency and conversation count are poor measures of whether a colleague can resume a task. Compare the evidence, ownership and policy retained after a handoff. Unknown means the cited material did not establish the answer. These are product choices, not performance rankings.

## 初回の確認と AI の使い分け

Shikaki は、[試用フォルダでの承認](images/accept.png) と [組織への参加](images/invitation.png) を入口で分けている。個人のログインを参加条件にしない。CLI の分離は [提供元と確認した版](AI_ACCOUNTS.md) に依存する。Claude の claude.ai と Codex は追加登録、Gemini など確認できない CLI は この端末のデフォルトだけ。上限表示と切り替えは独立しており、上限で自動選択しない。比較先の同条件での実測は未確認。

## 導入時の確認

担当者が途中で替わる場合は、[架空チームの流れ](tour/ja.html)を実際の業務に置き換える。手元に Git notes を残すには記録操作が要り、他の作業者に渡す場合も別途 notes を共有する。外部の端末や別プロセスの通信をネットワーク側で制限する機能はない。共有ホストでの常時接続も前提にしていない。外部からの即時失効や一元的な通信管理が必須なら、導入側の仕組みと合わせて判断する。

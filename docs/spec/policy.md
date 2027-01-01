# 方針 / Policy

リポジトリで使うモデルと道具をPRで見直す。

|観点|受け入れ条件|
|---|---|
|項目|version, providers, models, tools, permissions, network, approvals, budget, personal|
|状態|編集 → 試算 → 適用。対象は .shikaki/policy.json。|
|権限と保存|個人、リポジトリ、部門、組織の順で合成。上位の制約は下位で緩めない。許可集合の積、予算の最小、要承認の和を使う。|
|失敗時|構文や版が不正なら適用を拒否し理由を返す。外部プロセスや独立した端末の通信までは強制できない。|
|指標と検査|理由を示せた判定数。部門で禁止された道具を個人側で許可しても拒否になり、規則名が表示される。|

Intersect allowed sets, use the lowest cap and combine approval requirements. Explain each decision.

実装と試験の記録は [検証範囲](../VERIFICATION.md) に置く。未記載の条件は未確認。

[判定処理](../../core/policy/rules.ts) は version 1 を受け取る。たとえば次の内容を .shikaki/policy.json に保存する。指定を省いた項目にはこの階層で制約を加えない。permissions の review は書込権限を渡さず確認対象とする。複数の承認役割を同時に要求した場合、現在の端末は一つの役割しか持てないので、異なる複数人の連署はできない。

```json
{"version":1,"providers":["local","offline"],"network":false,"permissions":"read"}
```

The example limits execution to local providers and read-only work. Each layer may narrow the allowed set. The current work approval supports one acting role at a time.

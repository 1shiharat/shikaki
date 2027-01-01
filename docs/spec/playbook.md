# 手順 / Playbook

うまくいった仕事を、次の担当者が再現できる形で残す。

|観点|受け入れ条件|
|---|---|
|項目|name, version, work, kind, description, permissions, author, digest。kind が playbook のとき body は steps, tools, skills の JSON|
|状態|手元で作成 → 組織へ申請 review → 配布 published → 停止 stopped。以前の版を選択できる。|
|権限と保存|個人はローカルに保存。組織では提案と配布承認を分ける。|
|失敗時|失効した道具や増えた権限を無断で適用しない。版と由来を見せる。|
|指標と検査|版別の成功率、やり直しと費用。比較する各版が5件未満なら差の判断を保留。|

Review reusable steps and their origins. Compare versions only when both samples have enough observations.

実装と試験の記録は [検証範囲](../VERIFICATION.md) に置く。未記載の条件は未確認。

組織の統計で手順を選ぶ。記録された name@version の直前の整数版と比較する。成功はエージェント実行の完了、やり直しは予定実行の再試行、推定費用は1実行あたり。人による承認率と任意の編集のやり直しは計測しない。利用者の少数抑制を先に適用する。

HTTP で提供する MCP は 2025-06-18 を交渉し、初期化後に道具を一覧する。入力欄の * は一覧のみ。 {"name":"count","arguments":{}} の形で一覧内の道具を明示実行する。JSON と SSE に対応し、応答は 512,000 バイト、表示は 32,000 文字まで。別の版・一覧の次ページ・サーバーからの依頼は対象外。

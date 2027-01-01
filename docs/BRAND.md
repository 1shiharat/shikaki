# Shikaki の表現 / Brand

組織が自分で持つ、エージェント開発環境。
The agentic development environment your organization owns.

「何をする」「誰が次に見る」「何が外に出る」を短く書く。失敗時には戻る方法を示す。「完全」「必ず安全」「自動で解決」、根拠のない数字や名前の由来を書かない。相手が開発者でなくても依頼・証拠・承認を読める語を選ぶ。

[アイコン](../assets/icon.svg) は折れた1本の線と、受け手を示す2つの短い線。小さい表示では装飾と影を加えない。背景 #143b37、線 #ecfff9、受け手 #a8ef98。画面はsystem-ui、コードは等幅。余白と状態色は [DESIGN](DESIGN.md) に従う。図は左から依頼、作業、証拠、承認の順。状態は色と文字の両方で伝える。

Use a verb and a concrete object. Name the recipient and explain how to recover. Show unverified facts explicitly. Keep the mark clear of other content by at least one stroke width.

## 最初の画面

[採用した配置](images/home.png)は、専用の Electron 上で3案を比べて決めた。左の大きなカードは見つけやすいが短い画面で入力欄を圧迫し、右のサイドバー案は折り畳むと次の担当が消える。中央の横一列を採用し、小さい幅ではラベルを短くした。試作の数字は配置用で、製品は仕事の記録と受領待ちから計算する。

[単色の印](../assets/mark.svg) は印刷・小さい表示用。[暗い背景用](../assets/mark-dark.svg) は面を省いて白と緑で表示する。

## 配布サイト / Website

[site](../site/ja.html) は白を地にし、アイコンの折れた線を背景に1本だけ大きく敷く。見出しと本文は LINE Seed JP、アプリの見本の中は製品と同じ system-ui。動くのは、仕事が人と AI の間を渡る見本と、押した結果だけ。動きを減らす設定では自動で進めない。利用者数、評価、確かめていない対応は書かない。

White ground, one large fold from the mark, and one moving example. The example shows only what the app does, including that a handoff leaves the conversation behind.

# 画面の基準 / Interface scale

|用途 / Use|値 / Default|
|---|---|
|本文 / Body|14px、行間 1.55、会話 1.7–1.8|
|見出し / Heading|画面 22px、節 14–16px|
|操作・補助 / Controls and captions|13px、補助 0.79–0.82rem|
|余白 / Spacing|4、8、12、16、24px。主余白はテーマで変更可|
|高さ・角 / Height and radius|標準 32–34px、密な行 28–30px。操作 8px、カード 12–16px、丸薬 99px|
|影 / Elevation|浮く面だけに `--lift` か `--shadow`|
|公開するテーマの変数 / Theme|`--bg --panel --fg --sub --rule --accent --soft --space --font`|
|内部の変数 / Derived|`--hover --press --raised --faint --bad --badSoft --good --warn --warnSoft --code-*`。公開変数から計算する|
|動き / Motion|`--quick`（色）、`--out`（出入り）、`--spring`（つまみ）。0.1–0.25 秒。動きを減らす設定で全部止まる|

## 操作の決まり / Interaction

- 押せる物は、触れた時・押した時・キーボードの焦点・押せない時の 4 つの見え方を持つ。押せない時は理由を近くに書く。
- 右クリックと … は同じメニュー。メニューは矢印・頭文字・Esc で使え、開いた場所から伸びる。
- 結果はその場で分かるようにする。行の状態、右上の通知、取り消せるものには「元に戻す」。
- 待つ場所には、これから出る物と同じ形の骨組みか、いま何をしているかの一言を出す。
- 空の画面には、何が入る場所かと最初の 1 手を置く。
- 消す・送る・配る確認は、閉じる側を既定にし、対象の名前を見せる。入力の途中で閉じる時は破棄を確かめる。
- 並べ替え・幅の変更はドラッグとキーボードの両方でできる。
- 色だけで伝えない。印・言葉・位置のどれかを添える。
- 9 言語のどれでも枠からはみ出さない。省略した文字は吹き出しで読める。

## 様式の置き方 / Stylesheets

`renderer/style.css` が `styles/` を読む。`base.css` だけが `@layer base` に入り、部品の共通の見え方を決める。ほかは画面ごとの 1 ファイルで、無層なので必ず base に勝つ。動きは `motion.css` に集める。見た目の道具（Tailwind など）は足さない。

Every control has hover, pressed, focus and disabled states. Results appear where the action happened, with undo when it is possible. Waiting areas keep the shape of what will arrive. Only `base.css` lives in a cascade layer, so a screen can always override it. Derived colors are computed from the public theme variables, which keeps existing themes working.

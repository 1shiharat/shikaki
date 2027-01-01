# 設計判断 / Architecture decisions

## 個人利用と組織利用を分ける

個人のデータは SQLite に置き、個人利用ではサーバーへの接続を起動条件にしない。組織への送信は本人の接続先と権限を確認し、既定の集計に会話や添付を含めない。端末を切断すると失効の反映が遅れるため、サーバーでも各操作を認可する。通信障害時はイベント ID を維持して再送する。

## 外部入力を命令として扱わない

届いた文章はデータとして扱い、ツールや送信先を選ぶ権限を与えない。下書きの確認は宛先と内容に結びつける。送信結果が不明な場合の自動再送には重複の危険がある。元のサービスで結果を確認してから再開する。

## 配布と実行の境界

利用者のシェルとデスクトップの IPC を分け、外部の表示ページに橋渡しを公開しない。任意モデルを配布から外すことで、ネットワークの利用と大きな容量の確保を本人が選べる。取得元とハッシュを固定し、持ち込み時にも同じ検査を行う。CLI 本体や依存 DLL は上流の由来を保つ。

## Consequences

SQLite is sufficient for personal use. Server checks remain mandatory for shared resources because local revocation can lag. Remote text is data. A changed recipient or draft invalidates consent. A lost acknowledgment needs reconciliation before retrying. The desktop package includes a platform-specific engine and verifies separately supplied weights.

[Architecture](../ARCHITECTURE.md) · [Tests](../VERIFICATION.md)

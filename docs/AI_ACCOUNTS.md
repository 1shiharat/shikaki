# AI アカウントの境界

2026-12-27 に公式資料を照合した。手元では通信を止めた一時ホームでバージョンとヘルプだけを確認した。複数の実契約、実際の認証・鍵束・同時課金・残量は未確認。確認した CLI と同名でも、以前の版や独自ラッパーは同じ動作を保証できない。

|対象|使い方と根拠|
|---|---|
|Claude Code 2.1.354|[認証と複数アカウント](https://code.claude.com/docs/en/authentication)・[CLI](https://code.claude.com/docs/en/cli-reference)。追加分だけ絶対パスの `CLAUDE_CONFIG_DIR` を子プロセスに渡す。設定、履歴、claude.ai ログインを分ける。macOS はディレクトリ別の鍵束、利用できない場合や Linux は CLI が管理するファイル。Console の鍵なしログインは分離されないので、追加は `claude auth login --claudeai` に限定。auth login と auth status のヘルプを確認。|
|Codex CLI 0.153.3|[認証](https://developers.openai.com/codex/auth/)・[公式の保存処理](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/storage.rs)。別の `CODEX_HOME` で `codex login`。ファイル方式はその中の auth.json、鍵束方式は正規化したホーム由来の別のキー。自動設定ではファイルに戻る場合がある。組織の強制設定は変更しない。login と login status の案内を確認。|
|Gemini CLI|[設定](https://geminicli.com/docs/reference/configuration/) に GEMINI_CLI_HOME がある。手元に CLI がなく鍵束と同時起動を確認できないので既定のみ。|
|Antigravity CLI 1.6.4 ほか|[導入案内](https://antigravity.google/docs/install/) と agy のヘルプで login を確認。鍵束を含めた分離を確認できないため既定のみ。他の未検証 CLI も同様。|

既定は PC の環境を継承する。追加分は起動ごとに独立した環境を作り、認証を上書きする環境変数を継承しない。CLI のトークンを取り込まない。ログインは本人が公式のブラウザで行う。CLI の設定・鍵束に対する管理者の変更、対話端末の起動スクリプトや利用者が別途実行する命令には注意。端末は起動時の選択を保つ。切り替えたら新しい端末を開く。アプリの登録を外しても提供元の契約は残る。鍵束も消す場合は、置き場を消す前にその登録で起動した専用端末から公式 CLI でログアウトする。

## 上限と利用の条件

- [Claude の構造化イベント](https://code.claude.com/docs/en/agent-sdk/typescript) の rate_limit_event と [Codex App Server](https://developers.openai.com/codex/app-server/) の account/rateLimits/read のみから利用枠を読む。提供元が返した情報がないときは取得できない。残量のために会話を送らない。
- [Anthropic](https://platform.claude.com/docs/en/api/rate-limits) と [OpenAI](https://developers.openai.com/api/docs/guides/rate-limits) は公式 API の応答ヘッダーから対象時間枠のリクエスト・トークンを読む。契約の残高や確定額と同じとは限らない。
- [Anthropic](https://www.anthropic.com/legal/consumer-terms) と [OpenAI](https://openai.com/policies/terms-of-use/) は他人との認証情報の共有や制限の回避を禁じている。[Google の説明](https://support.google.com/accounts/answer/40695?hl=en) でも複数アカウントによる規則違反は禁止。[利用規約](https://policies.google.com/terms?hl=en) と所属先の契約も確認すること。個人と仕事など正当に利用できるものだけを本人が選ぶ。残量や上限の通知は現在の登録の状態と再開時刻だけを示す。制限を避けるための切り替えや再送は行わない。

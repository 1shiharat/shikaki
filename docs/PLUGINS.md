# テーマと拡張 / Themes and plugins

設定の最初の「取り込み」はテーマ、プラグイン欄の「取り込み」は拡張です。64 KB 以下の JSON を選択します。宣言内容と要求権限を確認して「権限を承認して追加」で登録します。権限の過不足と未知のフィールドを拒否します。同名は承認後に置換します。削除はごみ箱を押し、対象名を確認して確定します。[ツールの実行結果](images/plugin-result.png)は設定内に表示します。「置換」で下書きに反映し、同じ画面で下書きを編集する前なら「置換を元に戻す」で取り消せます。

The first import button in settings loads a theme. The plugins section imports manifests up to 64 KB. Review the capabilities and approve the manifest. Approval replaces an existing plugin of the same name. Select the trash icon and confirm the plugin name to remove it. Tools show a [preview in settings](images/plugin-result.png). Choose Replace to apply the result to your draft. Undo replacement is available on the same screen while the draft still matches the result. Unknown fields or permissions that do not match contributions are rejected.

|権限 / Field|動作 / Behavior|
|---|---|
|panel|設定内のテキスト区画 / Static panel in settings|
|command|コマンドから下書きの先頭に挿入 / Prefix a draft from the palette|
|tool|下書きを変換 / Transform draft text|
|provider|会話から変換または設定済みAIの接続とモデルを選択 / Chat transform or a configured provider profile|
|schedule|予定の編集欄を埋める / Fill the schedule editor|
|theme|テーマを追加 / Add a theme|

- [Count](../examples/count.json) は Unicode コードポイント数を返します。Counts Unicode code points.
- [Review](../examples/review.json) はチェック項目とコマンドを追加します。Adds a checklist and a prompt command.
- [Ocean](../examples/ocean.json) の theme オブジェクト単体がテーマ形式です。色は6桁の16進値、space は4〜28、font はローカル書体名、terminal は端末色です。Export the theme object alone for a standalone theme. Use six-digit colors, spacing from 4 to 28, local font names and a terminal palette.

The operation vocabulary is count, sort, uppercase and json. No plugin JavaScript, HTML or network requests are evaluated. Operations run in short-lived workers with a timeout and heap limit. To add an operation, update the schema in shared/ipc.ts, implement it in main/playbooks/transform.ts and add both positive and failure tests.

異常時はアプリを終了し `npm start -- --safe-mode` または配布バイナリに `--safe-mode` を付けます。プラグインは無効になり設定から取り外せます。Quit and relaunch with `--safe-mode` to disable all plugins and uninstall a faulty one. Theme settings are stored separately.

## 開発と更新 / Development and updates

- [Daily](../examples/daily.json) は平日 09:00 UTC。予定画面で選んだ後に内容を確認し保存します。Review the weekday template before saving. Import alone never schedules a run.
- [Coder](../examples/coder.json) は自分で設定した Ollama を使います。モデルの導入や鍵の受け渡しは行いません。Uses your configured Ollama adapter. It cannot install models or read keys.

```ts
import { defineExtension } from './shared/extension'
const manifest = defineExtension({ name: 'Sort', permissions: ['tool'], tool: 'sort' })
```

上記の値を JSON にして取り込みます。`npm run build` 後に `npm run plugin -- examples/*.json` で形式・予定の次回・変換の動作を確認できます。設定の拡張一覧で権限名の × はその権限だけを取り消し、最後の1つを消すと登録を取り消します。再読込は承認したファイルを再検査します。名前の変更や形式違反があると、その拡張を無効にします。修正後に再読込して承認すると有効になります。保存済みの予定は別途予定画面から停止できます。

Serialize the typed value to JSON. Run `npm run build`, then `npm run plugin -- examples/*.json` to validate schemas, schedules and transforms. Use × beside a grant to revoke it. Revoking the last grant removes the extension. Reload reads the previously approved file and requires fresh approval. Invalid edits or a renamed manifest disable that extension. Fix and approve to enable it again. Manage saved jobs separately in Schedules.

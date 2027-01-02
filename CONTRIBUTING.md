# Contributing

[日本語](#日本語)

Small fixes are welcome without asking. For a new feature, open an issue first, so that nobody builds something that does not fit.

## Start

```sh
npm ci
npm start
```

You need Node.js 24 and the [tools for your system](docs/start/personal.md#ソースから起動--from-source).

## Where things are

|Folder|What is there|
|---|---|
|`core/`|Rules without Electron, files or a database. Easiest to test.|
|`main/`|The process that runs agents, Git, terminals, the browser and storage|
|`renderer/`|The screens, in React|
|`shared/`|Types and checks for everything that crosses between the two|
|`server/`, `hosting/`|The team server, for Node and for PHP|
|`test/`|`*.test.ts` are unit tests. The other files drive the real app.|

[Architecture](docs/ARCHITECTURE.md) explains more.

## Before you open a pull request

1. Run `npm run check`. It takes about a minute and looks at types, layers, wording and licenses.
2. Run the tests that belong to your change, for example `npm run build && node --test test/git.test.ts`. `npm test` runs all unit tests in about five minutes.
3. If you changed a screen, drive it once: `node test/studio.ts` or the file below that fits.
4. Say what you could not test.

Words on the screen live in `renderer/words.txt`, one line with nine languages. Write English or Japanese and copy it into the others if you do not speak them. Say so in the pull request, and somebody will translate it.

Use made-up names and data in tests and pictures. Never commit keys, customer data or your own files.

## Tests that drive the app

They open a window, use a folder of their own and never contact a paid service.

|File|What it covers|
|---|---|
|`studio`, `app`, `flows`, `controls`|A whole day of work, from the first window to the last|
|`access`, `special`, `beside`, `own`|Permissions, features of each agent, background work, the CLI screen|
|`lists`, `strip`, `panes`, `split`, `shells`|Lists, tabs, split views and terminals|
|`files`, `shaped`, `drawn`|Editors for files, HTML and canvases|
|`web`, `hand`, `shelf`, `keys`, `secret`|The browser, agents in it, bookmarks, passwords, secret pages|
|`hub`, `merge`, `tools`|Pull requests, conflicts, tool servers|
|`bots`, `rooms`, `crew`, `kept`|Bots, rooms and memory|
|`phone`, `mobile`, `talk`, `outside`|The phone, voice and what happens outside the window|

`npm run e2e` runs them all and takes long. The maintainer does that before a release, you need not.

## Databases

`npm run test:hosting` needs disposable databases. Set `TEST_DATABASE_URL` only to one you can lose, because the tests create roles and reset tables. See [Databases](docs/DATABASES.md).

## Pictures in the documents

They are renewed for a release, not with every change. This needs macOS, ImageMagick 7, the local model and a disposable database: `node scripts/screens.mjs --capture`, look at every picture, then `node scripts/screens.mjs --accept <folder>`.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities [privately](SECURITY.md).

## 日本語

小さな修正は、相談なしで送ってください。新しい機能は、先に Issue で相談してください。

1. `npm run check` を流します。約 1 分です。
2. 変更に関係する試験を流します。例: `npm run build && node --test test/git.test.ts`。`npm test` は単体試験の全部で、約 5 分です。
3. 画面を変えたら、上の表から合う物を 1 つ動かします。
4. 確かめられなかったことを書きます。

画面の言葉は `renderer/words.txt` にあり、1 行に 9 言語を並べます。分からない言語には英語か日本語をそのまま入れ、その旨を書いてください。

試験と画像には、作り物の名前とデータだけを使います。鍵、顧客の情報、自分のファイルは入れないでください。文書の画像は、版を出す時にまとめて撮り直します。

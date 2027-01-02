<p align="center"><img src="assets/icon.png" width="88" alt="" /></p>
<h1 align="center">Shikaki</h1>
<p align="center">A desktop app for running coding agents, and for handing their work to the next person.</p>
<p align="center">
  <a href="https://github.com/1shiharat/shikaki/releases/latest"><b>Download for Mac</b></a> ·
  <a href="https://1shiharat.github.io/shikaki/">Website</a> ·
  <a href="docs/SCREENS.md">Screens</a> ·
  <a href="README.ja.md">日本語</a>
</p>

![A conversation with Codex on the left, and the change it made on the right](docs/images/git-en.png)

Shikaki puts Claude Code, Codex and other agents in one window, next to worktrees, diffs, terminals, a browser and pull requests. You keep your own subscriptions and sign-ins.

When somebody else has to go on, you hand over the work: the goal, what was decided, what is still open, the files, and the checks you recorded. They can continue with a different agent. Whoever you chose approves the result.

It works alone on one computer, without an account. A team can connect it to a server that the team runs itself.

## Is it for you?

Yes, if work moves between people or agents and you are tired of explaining it again, or if your organization wants its own server and its own rules about which agents may do what.

If you work alone and mostly want many agents side by side, also look at [Orca](https://github.com/stablyai/orca) and [T3 Code](https://github.com/pingdotgg/t3code). They have been around longer and have far more users. Here is [a longer comparison](docs/COMPARISON.md).

## Status

This is an early version, so expect rough edges. Shikaki was developed in private, largely with coding agents, and its public history starts with 0.4.2.

|Part|State|
|---|---|
|macOS 13 or later, Apple silicon|Signed and notarized download. Developed and tested here.|
|Intel Mac, Linux|Build from source. Unit tests pass on Linux, the app itself has not been tried.|
|Windows|x64 installer, not signed, so Windows warns when you open it. Tested on Windows Server 2025. Windows 11 and arm64 are untested.|
|Claude Code, Codex, OpenCode|Checked with the real programs.|
|Other agents and API providers|Tested against stand-ins only.|
|Team server|Tested on one computer with PostgreSQL and MySQL. Company sign-in has not been tried with a real provider.|

[What was tested, and how](docs/VERIFICATION.md)

## Install

1. From [Releases](https://github.com/1shiharat/shikaki/releases/latest), download the DMG and drag Shikaki to Applications. On Windows, run the x64 installer after [checking the file](docs/WINDOWS.md).
2. To use [Claude Code](https://code.claude.com/docs) or [Codex](https://github.com/openai/codex), install it and sign in. Shikaki finds it on your computer.
3. Choose **On my own** and open a folder.

The app looks for updates on GitHub and downloads them. On Windows you start the downloaded installer yourself. You can turn that off in Settings.

## What leaves your computer

- Requests go to the agent or provider you choose, as they would without Shikaki.
- There is no analytics, and no account with us.
- The downloaded app asks GitHub for a newer version and downloads it. You can turn that off in Settings. A build from source does not.
- A team server that you join receives usage: agent, model, tokens, time and result. Conversations and files are left out by default. A handoff sends what you see in its window.
- Agents can run commands on your computer. Begin with **Read only** or **Edit this folder**. **Allow everything** does what it says.

[Security model and its limits](docs/SECURITY.md)

## Build from source

You need Node.js 24 (24.15 or later), Git, Python 3 and a C++ compiler: Xcode Command Line Tools on macOS, Visual Studio 2022 Build Tools on Windows, make and g++ on Linux.

```sh
git clone https://github.com/1shiharat/shikaki
cd shikaki
npm ci
npm start
```

Details for each system are in [Personal use](docs/start/personal.md#ソースから起動--from-source). [Contributing](CONTRIBUTING.md) shows where things are and what to run.

## Documentation

- **Use it:** [Guide](docs/GUIDE.md) · [AI accounts](docs/AI_ACCOUNTS.md) · [Plugins](docs/PLUGINS.md) · [Updates](docs/UPDATES.md)
- **Run a team server:** [Your own server](docs/start/server.md) · [Shared hosting](docs/start/hosting.md) · [Sign-in](docs/LOGIN.md) · [Databases](docs/DATABASES.md)
- **Look inside:** [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/adr/README.md) · [Performance](docs/PERFORMANCE.md)

Many of these pages are in Japanese first, with a shorter English part. Help with that is welcome.

Found a bug? [Open an issue](https://github.com/1shiharat/shikaki/issues). Found a vulnerability? [Report it privately](SECURITY.md).

## License

The code of Shikaki is under the [MIT License](LICENSE). The optional [model](MODEL_LICENSE), its [engine](LLAMA_LICENSE) and the [dependencies](THIRD_PARTY_NOTICES.md) have licenses of their own. This is an independent project. Product names and logos belong to their owners, and the people and conversations in the pictures are made up.

Copyright (c) 2026 Takashi Ishihara and Shikaki Contributors

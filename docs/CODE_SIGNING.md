# Code signing policy

**Current status** · No Windows installer has been signed through the Foundation. This project has not yet been accepted. Do not treat the policy or a filename as evidence of a signature. Check each release and the Authenticode signature of the downloaded installer.

For releases accepted and signed under this program, the required acknowledgement is

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)

Author, reviewer and approver — Takashi Ishihara

Shikaki is maintained independently. The owner reviews every external change, including build scripts and workflow updates, uses multi-factor authentication on both platforms before signing and personally approves each request. The only Windows target is the Shikaki NSIS installer built from a reviewed tag on GitHub-hosted Actions runners. The publisher for such a signed installer is SignPath Foundation. Upstream binaries, libraries and locally built packages are outside the signing target. macOS uses a separate Developer ID process. The certificate holder is shown as the publisher. See [Windows verification](WINDOWS.md) and [eligibility and controls](SIGNING.md).

## Installation and privacy

Shikaki installs for this Windows user only and adds a Start menu shortcut and an uninstall entry. Cancel to decline. Remove it in Settings > Apps > Installed apps. Your projects and profile are retained. No administrator access, startup service or change to shell execution policy is required.

Analytics and crash uploads are disabled. Builds that include their publisher's update source check for and download updates automatically. You can turn this off. Other builds make no update request until you add a source. A new profile works locally without an account. No model weights are included. To stay offline, use local search or import a verified model file and leave all connections and scheduled jobs off. Do not run external tools that require a network. When upgrading, review existing connections and schedules before restarting.

Only choose services you trust. A model download contacts Hugging Face and its delivery hosts with your network address and file request. Update requests disclose your network address and requested path to the configured HTTPS origin. Turn off automatic checks and downloads in Settings > Check for updates. Windows installers require manual installation. Agents and tools may receive your prompts, history, project data and chosen attachments. Organization sync sends device and usage information to your selected server. Inbox providers receive requests and approved replies. Paired devices may access project information. To stop, cancel jobs, disconnect accounts and organizations, turn off device sharing and revoke provider access. Data already sent is governed by each recipient.

Windows のこの利用者用に Shikaki を設置し、スタートメニューと削除用の項目を追加します。中止する場合はキャンセルしてください。設定の「インストールされているアプリ」から削除できます。プロジェクトと利用者データは残ります。

利用統計の自動収集と障害報告の自動送信はありません。更新の配布元を同梱した版は、更新の確認と取得を自動で行います。設定で止められます。同梱していない版は、配布元を追加するまで更新の通信をしません。個人利用は接続もログインも不要です。通信を避ける場合はローカル検索かモデルの持ち込みを使い、連携、共有、予定、外部ツールを使わないでください。更新時は以前の接続や予定が残るので、再開前に確認してください。

任意のモデル取得では Hugging Face と配信先に取得要求と接続元が伝わります。更新の確認と取得では設定した HTTPS 配布元に接続元と要求したパスが伝わります。「設定 → 更新の確認」で自動確認と取得を停止できます。Windows のインストールは手動です。選んだ AI や道具には指示、履歴、作業内容、添付など、組織の接続先には端末と利用量などが届きます。連携先に取得要求と承認した返信を送り、ペアリングした端末と作業内容を共有できます。停止は予定の解除、組織とアカウントの切断、端末共有の無効化と連携先での権限取り消しで行います。送信済みの情報には宛先の規約が適用されます。

## External services

Shikaki does not select a hosted workspace for you. Choosing a provider, enabling polling or scheduled jobs, or running a CLI can initiate later requests. Replies require confirmation by default. Prompts and file contents are excluded from default organization usage reports. Access settings and explicitly shared work may send more. See [data boundaries](SECURITY.md), [integration details](INTEGRATIONS.md) and the privacy terms of your chosen server, provider, CLI, plug-in and network operator before connecting. Examples include [Hugging Face](https://huggingface.co/privacy), [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement), [Google](https://policies.google.com/privacy), [Slack](https://slack.com/trust/privacy/privacy-policy) and [Nulab](https://nulab.com/privacy/). Report concerns [privately](../SECURITY.md).

# Security

For vulnerabilities, use GitHub **Security → Report a vulnerability** in the official repository. If private reporting is unavailable, keep the details offline. Ask the maintainer to enable the feature without disclosing the vulnerability. Use GitHub Issues only for non-sensitive requests. Never post credentials or user data.

|Boundary|Failure to consider|Control and regression coverage|
|---|---|---|
|Desktop and remote pages|Untrusted script invoking privileged actions|Sandbox, isolated preload, sender and request validation in desktop tests|
|Work and evidence|Forged provenance or stale edits|Revision check and digest verification in test/work.test.ts. A digest alone cannot attest identity.|
|Organization|Cross-tenant reads, revoked members, altered totals|Tenant-scoped SQL, per-operation authorization, isolation and role matrices in test/hosting|
|Organization creation|Unauthorized tenants on an existing server|Both gateways require the operator code. PHP closes creation after setup. See test/hosting/contract.ts and test/hosting/login.ts.|
|Company identity|Wrong issuer, personal account, email collision, key rollover|Verify signed claims and the permitted domain or tenant. Bind stable subjects and require owner approval for migration. See test/hosting/provider.php.|
|Browser sign-in|Forwarded sign-in link, substituted return address, replay|Single-use state, browser cookie, nonce, PKCE, a loopback POST and a 60-second receipt bound to the initiating app. See test/hosting/login.ts and test/hosting/signin.ts.|
|Device access|Old credentials after enforcement, expiry, suspension or recovery|Check the configuration generation and expiry before serving requests and packages. Local recovery opens only owner sign-in settings for one hour and records an audit event. See test/hosting/login.ts.|
|Distribution|Updated instructions or permissions without approval|Exact digest, explicit pin and safe start in test/policy.test.ts|
|HTML files shown as they look|Scripts of a project reaching other files, the network or the app|A place of its own in memory without permissions, no fetch, frames, workers or forms, only assets inside the project folder, private networks refused, in test/shaped.ts|
|Cloning an address|An address that runs a program or reads a local file, a repository that acts on its own|Only https and ssh addresses without options or passwords, the same limit for Git itself, no prompt, and the usual trust question before anything in it runs|
|Canvas files|Overwriting what somebody else wrote, files that only call themselves pictures|Merge by item with the text read right before, a file that cannot be read is never written, picture signatures and size checked, in test/drawn.ts and test/canvas.test.ts|
|Mail and connectors|Prompt injection, wrong recipient, duplicate delivery|Read-only defaults, isolated draft, recipient check and delivery record in test/inbox.test.ts|
|Credentials|Secrets in a release, log or repository|OS vault, private PHP configuration outside document root, scripts/scan.mjs and test/safety.test.ts|
|Recovery|Rollback, retention, service interruption|Tenant backups, chain checks and bounded cleanup. Preserve independent copies to detect a rewritten chain.|

[Required sign-in](docs/LOGIN.md) lasts up to seven days by default, configurable from one to thirty days after the issuer stops authenticating the user. Invite-only access has no automatic expiry. Suspend the member to reject subsequent requests immediately across devices. Local copies remain on the device.

See [desktop threats](docs/SECURITY.md), [hosting](docs/HOSTING.md) and [external integrations](docs/INTEGRATIONS.md). Open only trusted repositories. Shells, external agents and local administrators have capabilities outside application policy. The desktop learns of revocation on its next sync. Local project data and backups need OS and filesystem protection.

GitHub の Security → Report a vulnerability から非公開で報告します。利用できない場合は詳細を伏せて有効化を依頼してください。機密や実環境の再現情報を公開の課題に載せないでください。影響する版と合成データでの再現手順を手元に残してください。

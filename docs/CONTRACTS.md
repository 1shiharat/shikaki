# Public contracts / 公開形式

|Interface|Version and authority|Compatibility gate|
|---|---|---|
|Extension manifest|1, omitted apiVersion means 1. See shared/extension.ts and shared/ipc.ts|Examples, declared contributions and rejected versions in test/contracts.test.ts|
|Repository policy|1, explicit version required by [rules](../core/policy/rules.ts)|Unknown keys and versions fail closed. Examples in test/policy.test.ts|
|Gateway|POST /rpc with action and p. Response version 1. Storage schema is independent.|test/hosting/contract.ts exercises the same exchange through both hosts. Unknown protocol versions stop the desktop.|
|Catalog entries|Positive integer version per kind and name, immutable digest|Review, stop and rollback by digest. A changed payload needs a new version and approval.|

Keep accepted version 1 inputs and required response fields stable. Only introduce optional output fields where clients ignore them. Use a new version for a breaking change, keep the old reader through migration and ship a fixture for both. Strict inputs cannot assume older readers ignore additional keys. IPC is private to matching desktop and preload builds.

既存の入力と必須の返り値を維持します。破壊的変更は版を上げ、旧版の読込・移行と両方の見本を用意します。ゲートウェイの版と DB の版は別です。互換性のない版を受け取ったら上書きせずに停止します。

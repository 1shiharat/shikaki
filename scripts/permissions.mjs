import { existsSync, chmodSync } from 'node:fs'
for (const arch of ['arm64', 'x64']) {
  const p = 'node_modules/node-pty/prebuilds/darwin-' + arch + '/spawn-helper'
  if (existsSync(p)) chmodSync(p, 0o755)
}

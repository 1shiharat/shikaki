import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = process.env.SCENE_DIR || mkdtempSync(join(tmpdir(), 'shikaki-images-'))
mkdirSync(dir, { recursive: true })
const all =
  'chat sessions git pr terminal files preview schedule theme plugins settings providers organization welcome access layout'
// The pictures of the English pages come from the same scenes, in English.
const scenes = [
  ...all.split(' ').map((name) => [name, 'ja']),
  ...['git', 'terminal', 'preview', 'schedule'].map((name) => [name, 'en'])
]
for (const [name, language] of scenes) {
  if (name === 'pr' && process.platform === 'win32') continue
  if (name === 'organization' && !process.env.TEST_DATABASE_URL) {
    console.log('Skipping organization without TEST_DATABASE_URL')
    continue
  }
  const { status, error } = spawnSync(process.execPath, ['test/scenes.ts', name], {
    stdio: 'inherit',
    env: { ...process.env, SCENE_DIR: dir, SCENE_LANG: language }
  })
  if (error) throw error
  if (status !== 0) process.exit(status || 1)
}

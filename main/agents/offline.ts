import type { AgentOptions } from '../../shared/model'
import * as path from 'node:path'
import * as fs from 'node:fs'
import { spawn } from 'node:child_process'
import { workerData } from 'node:worker_threads'
import { lead } from './attached'
import { verified, specification } from './model'
const resources = process.resourcesPath || workerData?.resources
const packaged = !!resources && fs.existsSync(path.join(resources, 'runtime'))
const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux'
const runtime = path.resolve(__dirname, '../../..', 'runtime')
const dir = packaged
  ? path.join(resources, 'runtime', 'bin')
  : path.join(runtime, platform + '-' + process.arch, 'bin')
const exe = path.join(dir, 'llama-completion' + (process.platform === 'win32' ? '.exe' : ''))
const modelPath = path.join(
  workerData?.file ? path.dirname(workerData.file) : runtime,
  'models',
  'qwen-coder-q4.gguf'
)
const modelFile = () =>
  !packaged && !fs.existsSync(modelPath) ? path.join(runtime, 'model.gguf') : modelPath
const hasEngine = fs.existsSync(exe)
function available() {
  return (
    process.env.SHIKAKI_DISABLE_LOCAL_MODEL !== '1' &&
    hasEngine &&
    fs.statSync(modelFile(), { throwIfNoEntry: false })?.size === specification.size
  )
}
/** Windows itself ends a program whose libraries it cannot find. These are not part of every Windows. */
const engineFault = (code: unknown, cpu = process.arch) =>
  Number(code) >>> 0 === 0xc0000135
    ? 'The local model needs the Visual C++ Redistributable from Microsoft. ' +
      'Install it, then send this again: https://aka.ms/vs/17/release/vc_redist.' +
      cpu +
      '.exe'
    : 'llama.cpp ' + code
const modelId = 'Qwen2.5-Coder-0.5B-Instruct'
async function offline(options: AgentOptions) {
  const { body, signal, emit } = options
  const before = lead(options, true)
  const model = modelFile()
  if (!available() || !(await verified(model, specification))) throw Error('Offline engine')
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shikaki-prompt-'))
  try {
    const file = path.join(tmp, 'request.txt')
    const text = (before ? before + '\n' : '') + body
    const input = Buffer.from(text)
    if (Buffer.byteLength(body) > 10000) throw Error('10 KB')
    fs.writeFileSync(file, input.subarray(-10000), { mode: 0o600 })
    const env: NodeJS.ProcessEnv = {}
    for (const k of [
      'PATH',
      'Path',
      'SystemRoot',
      'WINDIR',
      'USERPROFILE',
      'LOCALAPPDATA',
      'HOME',
      'TEMP',
      'TMP',
      'TMPDIR',
      'LANG'
    ])
      if (process.env[k]) env[k] = process.env[k]
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = dir
    const child = spawn(
      exe,
      [
        '--offline',
        '--no-display-prompt',
        '--no-escape',
        '--no-warmup',
        '-c',
        '8192',
        '-ngl',
        '0',
        '-t',
        '2',
        '-n',
        '768',
        '--temp',
        '0',
        '-cnv',
        '-st',
        '-m',
        model,
        '-f',
        file
      ],
      { signal, env, cwd: dir, windowsHide: true }
    )
    child.stdin.end()
    let stats = '',
      tail = ''
    child.stderr.on('data', (d) => (stats = (stats + d).slice(-3000)))
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      tail += chunk
      if (tail.length > 20) {
        emit(tail.slice(0, -20))
        tail = tail.slice(-20)
      }
    })
    const code = await new Promise((ok, no) => {
      child.once('error', no)
      child.once('close', ok)
    })
    if (code !== 0) throw Error(engineFault(code))
    emit(tail.replace(/ ?\[end of text\]\s*$/, '').trimEnd())
    const count = (regex: RegExp) => Number(stats.match(regex)?.[1]) || null
    return {
      usage: {
        input_tokens: count(/prompt eval time.*\/\s+(\d+) tokens/),
        output_tokens: count(/(?:^|:)\s*eval time.*\/\s+(\d+) runs/m)
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
export { offline, engineFault, available, modelId, modelPath, hasEngine }

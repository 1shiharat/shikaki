import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
if (process.platform !== 'darwin' && process.argv.includes('--mac')) throw Error('Build on macOS')
const runtime = fileURLToPath(new URL('../runtime/', import.meta.url))
fs.mkdirSync(runtime, { recursive: true })
const id = 'b13721',
  cpu = process.argv.includes('--x64') ? 'x64' : process.argv.includes('--arm64') ? 'arm64' : process.arch
const platform = process.argv.includes('--win')
  ? 'win32'
  : process.argv.includes('--linux')
    ? 'linux'
    : process.platform
const target = platform + '-' + cpu
const folder = { darwin: 'mac', win32: 'win', linux: 'linux' }[platform] + '-' + cpu
const binaries = {
  'darwin-arm64': ['macos-arm64.tar.gz', '0eda63d9a9d1753cde83c7441f32f4dab3d63b7834a1c58cfa5655a7eebfeb3b'],
  'linux-x64': ['ubuntu-x64.tar.gz', 'c88b424a2f51751706c078811b5927c11c2d7d22b720678470d06caf86cad8ac'],
  'win32-x64': ['win-cpu-x64.zip', '70a96c31253011ed1950834ecb530e59a69054539a57d09ac87f83ca1ceea9a4'],
  'win32-arm64': ['win-cpu-arm64.zip', '16a0886ed9e4dfbff2ac236d766022a35cab255cb20c805239d1523c9157723e'],
  'darwin-x64': ['source.tar.gz', '9e90a833fc0f54b0fa29fd51b6589048c8566c303c1bc4f559c4147dc101a482']
}
async function digest(file) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
async function ensure(url, sha, name) {
  const file = path.join(runtime, name)
  if (fs.existsSync(file) && (await digest(file)) === sha) return file
  console.log('Fetching', name)
  const response = await fetch(url)
  if (!response.ok) throw Error('HTTP ' + response.status)
  await pipeline(response.body, fs.createWriteStream(file + '.part'))
  if ((await digest(file + '.part')) !== sha) throw Error('Digest mismatch')
  fs.renameSync(file + '.part', file)
  return file
}
const [file, sha] = binaries[target] || []
if (!sha) throw Error(target)
const source = target === 'darwin-x64'
const archive = await ensure(
  source
    ? 'https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/' + id
    : 'https://github.com/ggml-org/llama.cpp/releases/download/' + id + '/llama-' + id + '-bin-' + file,
  sha,
  file
)
const work = fs.mkdtempSync(path.join(runtime, 'prepare-'))
const bin = path.join(runtime, folder, 'bin')
try {
  execFileSync('tar', ['-xf', archive, '-C', work])
  if (source) {
    const build = path.join(work, 'build')
    execFileSync(
      'cmake',
      [
        '-S',
        path.join(work, 'llama.cpp-' + id),
        '-B',
        build,
        '-DCMAKE_BUILD_TYPE=Release',
        '-DCMAKE_OSX_ARCHITECTURES=x86_64',
        '-DGGML_NATIVE=OFF',
        '-DGGML_METAL=OFF',
        '-DLLAMA_BUILD_TESTS=OFF',
        '-DLLAMA_BUILD_SERVER=OFF',
        '-DBUILD_SHARED_LIBS=OFF'
      ],
      { stdio: 'inherit' }
    )
    execFileSync('cmake', ['--build', build, '--target', 'llama-completion', '-j', '2'], { stdio: 'inherit' })
  }
  const names = fs.readdirSync(work, { recursive: true })
  const command = names.find(
    (n) => /^llama-completion(\.exe)?$/.test(path.basename(n)) && fs.statSync(path.join(work, n)).isFile()
  )
  if (!command) throw Error('Missing llama-completion')
  fs.rmSync(bin, { recursive: true, force: true })
  fs.mkdirSync(bin, { recursive: true })
  const dir = path.dirname(path.join(work, command))
  for (const n of fs.readdirSync(dir)) {
    if (platform === 'win32' && ['ggml-rpc.dll', 'mtmd.dll'].includes(n)) continue
    if (n.includes('-impl.') && !n.includes('llama-completion-impl.')) continue
    if (n === path.basename(command) || /(\.dylib|\.dll|\.so(\.[0-9.]+)?|^LICENSE.*)$/i.test(n)) {
      const src = path.join(dir, n)
      if (fs.statSync(src).isFile()) fs.cpSync(src, path.join(bin, n), { verbatimSymlinks: true })
    }
  }
  console.log('Offline engine prepared:', target)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}

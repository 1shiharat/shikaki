// Uses only disposable, ad hoc signed fixture apps. No production app is launched.
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { setTimeout: wait } = require('node:timers/promises') as typeof import('node:timers/promises')
if (process.platform !== 'darwin') process.exit(0)
const join = path.join
function bundle(root: string, mode: string) {
  const app = join(root, 'Shikaki.app'),
    contents = join(app, 'Contents'),
    bin = join(contents, 'MacOS/Shikaki')
  fs.mkdirSync(join(contents, 'MacOS'), { recursive: true })
  fs.mkdirSync(join(contents, 'Resources'))
  fs.writeFileSync(
    join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>org.shikaki.studio</string>
  <key>CFBundleExecutable</key><string>Shikaki</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${mode === 'old' ? '1.0.0' : '2.0.0'}</string>
  <key>LSBackgroundOnly</key><true/></dict></plist>`
  )
  fs.copyFileSync('dist/shikaki-update', join(contents, 'Resources/shikaki-update'))
  fs.writeFileSync(join(contents, 'Resources/version'), mode)
  const body = `#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <string.h>
int main(int argc,char **argv){
  const char* home=getenv("SHIKAKI_HOME");
  if(!home||chdir(home))return 2;
  if(argc!=2)return 3;
  if(!strcmp("${mode}","fail"))return 4;
  if(!strcmp("${mode}","old")){
    if(strcmp(argv[1],"--update-rollback"))return 5;
    fclose(fopen("reverted","w"));
  }else{
    if(strncmp(argv[1],"--update-health=",16))return 6;
    char name[100];
    snprintf(name,sizeof(name),"update-%s",argv[1]+16);
    fclose(fopen(name,"w"));
    fclose(fopen("healthy","w"));
  }
  usleep(400000);
  return 0;
}`
  execFileSync('/usr/bin/clang', ['-x', 'c', '-', '-o', bin], { input: body })
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' })
  return bin
}
async function scenario(mode: 'ok' | 'fail') {
  const home = fs.realpathSync(fs.mkdtempSync(join(require('node:os').tmpdir(), 'update-mac-')))
  try {
    const executable = bundle(home, 'old')
    const next = join(home, 'payload')
    bundle(next, mode)
    const zip = join(home, 'fixture.zip')
    execFileSync('/usr/bin/ditto', ['-c', '-k', next, zip])
    fs.writeFileSync(join(home, 'profile'), 'draft')
    const test = `const {prepareMac}=require('./dist/main/updates/install')
    const [file,bin,home]=process.argv.slice(1)
    prepareMac(file,{app:'org.shikaki.studio',version:'2.0.0'},bin,home).then(x=>x.launch())`
    execFileSync(process.execPath, ['-e', test, zip, executable, home], {
      env: { ...process.env, SHIKAKI_HOME: home, HOME: home }
    })
    const marker = join(home, mode === 'ok' ? 'healthy' : 'reverted')
    for (let i = 0; i < 150 && !fs.existsSync(marker); i++) await wait(100)
    assert.ok(fs.existsSync(marker), mode)
    await wait(800)
    assert.equal(
      fs.readFileSync(join(home, 'Shikaki.app/Contents/Resources/version'), 'utf8'),
      mode === 'ok' ? 'ok' : 'old'
    )
    assert.equal(fs.readFileSync(join(home, 'profile'), 'utf8'), 'draft')
    assert.ok(!fs.readdirSync(home).some((name) => name.startsWith('.shikaki-')))
    console.log('macOS atomic replacement and launch:', mode === 'ok' ? 'healthy' : 'rolled back')
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
}
scenario('ok')
  .then(() => scenario('fail'))
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })

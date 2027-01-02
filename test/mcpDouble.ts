import type { Server } from 'node:http'
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const fixtures = require('./fixtures.ts') as { program: (file: string, text: string) => string }
/**
 * A made-up server of tools. It reads what it offers and answers from a file, so that a test can change it while
 * it runs, and it writes down every call. Nothing it says comes from a real service.
 */
type Tool = { name: string; description?: string; inputSchema?: object; annotations?: object }
export type Scene = {
  tools: Tool[]
  /** An answer, several of them for the places of an argument, or what goes wrong. */
  answers: Record<string, unknown>
  delay?: number
  /** Ends while it answers. */
  dies?: boolean
  /** Starts a helper that does not listen to anybody. */
  helper?: boolean
  key?: string
  login?: boolean
}
const files = (dir: string) => ({ scene: path.join(dir, 'scene.json'), calls: path.join(dir, 'calls') })
const answering = `
const fs=require('node:fs')
const scene=()=>JSON.parse(fs.readFileSync(dir+'/scene.json','utf8'))
const note=x=>fs.appendFileSync(dir+'/calls',JSON.stringify(x)+'\\n')
function answer(m){
 const now=scene()
 if(m.method==='initialize'){note({method:'initialize',pid:process.pid,args:process.argv.slice(2),env:Object.keys(process.env)});return {protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'double',version:'1'}}}
 if(m.method==='tools/list'){const from=Number(m.params.cursor||0),size=now.page||1000;return {tools:now.tools.slice(from,from+size).map(t=>({inputSchema:{type:'object',properties:{}},...t})),...(from+size<now.tools.length&&{nextCursor:String(from+size)})}}
 if(m.method!=='tools/call')return
 const {name,arguments:args}=m.params
 note({tool:name,args})
 let found=now.answers[name]
 if(found&&found.by)found=found.each[args[found.by]]??{isError:true,content:[{type:'text',text:'Nothing there'}]}
 if(found&&found.huge)found={content:[{type:'text',text:'x'.repeat(found.huge)}]}
 return found
}`
const program = (dir: string) => `#!${process.execPath}
const dir=${JSON.stringify(dir)}
${answering}
if(scene().helper){const c=require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'],{stdio:'ignore'});note({helper:c.pid})}
console.log('Hello, this line is for people.')
console.error('Started with '+(process.env.SERVER_KEY||'no key'))
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);if(m.id===undefined)return
 const now=scene(),result=answer(m)
 if(now.dies&&m.method==='tools/call')process.exit(3)
 const wait=m.method==='tools/call'?now.delay||0:0
 setTimeout(()=>console.log(JSON.stringify(result===undefined?{jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'No such method'}}:{jsonrpc:'2.0',id:m.id,result})),wait)
})
`
function double(dir: string) {
  fs.mkdirSync(dir, { recursive: true })
  const { scene, calls } = files(dir)
  const file = fixtures.program(path.join(dir, 'server'), program(dir))
  const set = (value: Scene) => fs.writeFileSync(scene, JSON.stringify(value))
  const log = () =>
    fs.existsSync(calls)
      ? fs
          .readFileSync(calls, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((x) => JSON.parse(x) as Record<string, unknown>)
      : []
  const called = (tool: string) => log().filter((x) => x.tool === tool)
  return { file, set, log, called }
}
/** The same over the network: as plain answers, as a stream of events, or in the older way with two addresses. */
async function served(dir: string, way: 'json' | 'events' | 'old' = 'json') {
  const made = double(dir)
  const reply = new Function('require', 'process', 'dir', answering + '\nreturn answer')(
    require,
    process,
    dir
  ) as (m: object) => unknown
  const scene = () => JSON.parse(fs.readFileSync(files(dir).scene, 'utf8')) as Scene
  const sessions = new Set<string>()
  let stream: import('node:http').ServerResponse | undefined
  const server: Server = http.createServer(async (req, res) => {
    const now = scene()
    if (now.key && req.headers.authorization !== 'Bearer ' + now.key) {
      const how = now.login ? 'Bearer resource_metadata="http://127.0.0.1/.well-known"' : 'Bearer'
      res.writeHead(401, { 'WWW-Authenticate': how }).end('wrong: ' + req.headers.authorization)
      return
    }
    if (way === 'old' && req.method === 'GET') {
      stream = res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write('event: endpoint\ndata: /send?session=1\n\n')
      return
    }
    if (req.method === 'DELETE') {
      sessions.delete(String(req.headers['mcp-session-id']))
      res.end()
      return
    }
    let text = ''
    for await (const part of req) text += part
    const m = JSON.parse(text) as { id?: number; method: string }
    const id = String(req.headers['mcp-session-id'] ?? '')
    if (way !== 'old' && m.method !== 'initialize' && !sessions.has(id)) {
      res.writeHead(404).end()
      return
    }
    if (m.id === undefined) {
      res.writeHead(202).end()
      return
    }
    const message = JSON.stringify({ jsonrpc: '2.0', id: m.id, result: reply(m) })
    if (m.method === 'tools/call' && now.delay) await new Promise((ok) => setTimeout(ok, now.delay))
    if (way === 'old') {
      stream?.write('event: message\ndata: ' + message + '\n\n')
      res.writeHead(202).end()
      return
    }
    const fresh = 's' + (sessions.size + 1) + Date.now()
    if (m.method === 'initialize') sessions.add(fresh)
    const head = m.method === 'initialize' ? { 'Mcp-Session-Id': fresh } : {}
    if (way === 'json') res.writeHead(200, { ...head, 'Content-Type': 'application/json' }).end(message)
    else
      res
        .writeHead(200, { ...head, 'Content-Type': 'text/event-stream' })
        .end(': hello\n\nevent: message\ndata: ' + message + '\n\n')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  return {
    ...made,
    url: `http://127.0.0.1:${port}/mcp`,
    forget: () => sessions.clear(),
    stop: () => {
      stream?.end()
      server.closeAllConnections()
      server.close()
    }
  }
}
const text = (value: unknown, before = '', after = '') => ({
  content: [
    { type: 'text', text: before + (typeof value === 'string' ? value : JSON.stringify(value)) + after }
  ]
})
module.exports = { double, served, text }

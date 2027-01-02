const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }
const path = require('node:path') as typeof import('node:path')
/** Where the two programs send somebody who signs in. */
const pages = {
  claude: 'https://claude.com/cai/oauth/authorize?code=true&state=made-up',
  codex: 'https://auth.openai.com/oauth/authorize?state=made-up'
}
function double(dir: string, provider: string, mode = 'ready') {
  program(
    path.join(dir, provider),
    `#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),p=path.basename(process.argv[1])
const mode=${JSON.stringify(mode)}
const args=process.argv.slice(2)
const home=p==='claude'?process.env.CLAUDE_CONFIG_DIR:process.env.CODEX_HOME
const show=o=>console.log(JSON.stringify(o))
if(args.includes('--version')){console.log(mode==='old'?'0.1.0':mode==='early'?'1.5.21':{claude:'2.1.354',codex:'0.153.3',agy:'1.6.4'}[p]||'1.0.0');process.exit()}
const has=n=>fs.existsSync(__dirname+'/'+n)
const url=${JSON.stringify(pages)}[p]
if(args.includes('status')){console.log(has('who')?JSON.stringify({loggedIn:true,email:fs.readFileSync(__dirname+'/who','utf8')}):'private status');process.exit(has('unknown')?7:has('out')||mode==='login'&&!has('login')?1:0)}
// 'usage' says how the question for what is left goes: wait, broken, key, low, less.
const left=has('usage')?fs.readFileSync(__dirname+'/usage','utf8'):''
const asked=()=>{const pids=[process.pid]
 if(left==='wait')pids.push(require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{});setTimeout(()=>{},60000)'],{stdio:'inherit'}).pid)
 fs.appendFileSync(__dirname+'/questions',JSON.stringify({p,home,args,pids,still:process.env.AGY_CLI_DISABLE_AUTO_UPDATE})+'\\n')}
const later=hours=>new Date(Date.now()+hours*3600000).toISOString()
if(p==='agy'){
 if(args[0]==='login')process.exit(args[1]==='--status'?0:9)
 if(args[0]!=='usage')process.exit(9)
 asked()
 if(left==='wait')return setTimeout(()=>{},60000)
 if(left==='broken'){console.log('{"status":"SUCCESS","command":');process.exit()}
 const bucket=(id,window,remaining_fraction,reset_time,disabled)=>({id,name:window,window,remaining_fraction,reset_time,disabled})
 show({status:'SUCCESS',command:{name:'usage',data:{groups:[
  {name:'Gemini Models',buckets:[bucket('g-weekly','weekly',0.64,later(70)),bucket('g-5h','5h',0.22,later(2))]},
  {name:'Claude and GPT models',buckets:[bucket('c-weekly','weekly',0,later(50)),bucket('c-5h','5h',0.5,undefined,true)]}]}}})
 process.exit()
}
if(p==='amp'&&args[0]==='usage'){asked();console.log('Signed in as somebody@example.org (somebody)\\nOrbit Free: 61% remaining today\\nIndividual credits: $17.23 remaining');process.exit()}
if(!['claude','codex'].includes(p))process.exit(9)
if(args.includes('login')){
 // 'browser' waits for the person. What it holds says how the program behaves: child, deaf, late, strange.
 const wait=has('browser'),how=wait?fs.readFileSync(__dirname+'/browser','utf8'):''
 const enter=()=>fs.writeFileSync(__dirname+'/login',JSON.stringify({home,args}))
 if(!wait){enter();if(!has('keeper'))process.exit()
  // Something it opened holds its output open.
  const c=require('node:child_process').spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'inherit',detached:true})
  fs.writeFileSync(__dirname+'/kept',String(c.pid));process.exit()}
 const pids=[process.pid]
 if(how==='child')pids.push(require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{});setTimeout(()=>{},60000)'],{stdio:'inherit'}).pid)
 if(how==='deaf')process.on('SIGTERM',()=>{})
 if(how==='late')process.on('SIGTERM',()=>{enter();process.exit(0)})
 fs.appendFileSync(__dirname+'/pids',pids.join('\\n')+'\\n')
 fs.writeFileSync(__dirname+'/asked',JSON.stringify({home,args}))
 if(has('quiet')){setTimeout(()=>process.exit(1),60000);return}
 if(p==='claude'){
  console.log('Opening browser to sign in…')
  process.stdout.write('If the browser didn\\'t open, visit: '+(how==='strange'?'https://claude.com.example.org/a https://example.org:@claude.com/b https://claude.com:81/c\\n':url.slice(0,24)))
  setTimeout(()=>process.stdout.write((how==='strange'?'':url.slice(24))+'\\n\\nPaste code here if prompted > '),50)
  // Like a prompt, which ends once nobody can type any more.
  const input=require('node:readline').createInterface({input:process.stdin})
  input.on('line',line=>{
   if(line!=='good#code'){process.stdout.write('\\nPaste code here if prompted > ');return}
   enter();console.log('\\nLogin successful.')
   // It goes on for as long as somebody could type.
   process.stdin.once('end',()=>process.exit(0))
  })
 }else console.error('Starting local login server on http://localhost:1455.\\nIf your browser did not open, navigate to this URL to authenticate:\\n\\n'+url+'\\n')
 setTimeout(()=>process.exit(1),60000)
}else if(args.includes('app-server')){
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const req=JSON.parse(line)
 if(req.id===1)show({id:1,result:{}})
 if(req.method==='account/rateLimits/read'){asked()
  if(left==='wait')return
  if(left==='key')return show({id:req.id,error:{code:-32600,message:'authentication required'}})
  const part=(usedPercent,windowDurationMins,hours)=>({usedPercent,windowDurationMins,resetsAt:Math.floor(Date.now()/1000)+hours*3600})
  const codex={limitId:'codex',limitName:null,primary:part(91,300,3),secondary:part(30,10080,80),planType:'pro'}
  show({id:req.id,result:{rateLimits:codex,rateLimitsByLimitId:{codex,spark:{limitId:'spark',limitName:'Orbit Spark',primary:part(12,10080,80),secondary:null}}}})}
 if(req.method==='account/read')show({id:req.id,result:{account:{type:'apiKey'}}})
 })
}else if(!args.length){
 console.log('PTY '+home)
 setTimeout(()=>process.exit(),300)
}else if(args.includes('--input-format')){
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const message=JSON.parse(line)
 if(message.request?.subtype==='get_usage'){asked()
  if(left==='wait')return
  const limit=(kind,percent,hours,name)=>({kind,percent,resets_at:later(hours),...(name&&{scope:{model:{display_name:name}}})})
  return show({type:'control_response',response:{subtype:'success',request_id:message.request_id,response:left==='broken'?{}:left==='key'?{subscription_type:null,rate_limits_available:false}:
   {subscription_type:'max',rate_limits_available:true,rate_limits:{limits:[limit('session',{low:94,less:75}[left]||6,3),limit('weekly_all',69,40),limit('weekly_scoped',92,40,'Fable')]}}}})}
 if(message.type==='user')answer(message.message.content.map(x=>x.text||'').join(''))
 })
}else answer(fs.readFileSync(0,'utf8'))
function answer(prompt){
 const row={p,pid:process.pid,home,prompt,args,override:!!(process.env.ANTHROPIC_API_KEY||process.env.OPENAI_API_KEY)}
 fs.appendFileSync(__dirname+'/events',JSON.stringify(row)+'\\n')
 if(p==='claude'){
 if(prompt.includes('Work beside me'))show({type:'system',subtype:'background_tasks_changed',tasks:[{task_id:'b1',task_type:'local_bash',description:'Start the server'}]})
 show({type:'rate_limit_event',rate_limit_info:{status:'allowed_warning',rateLimitType:'five_hour',utilization:left==='less'?0.75:0.94,resetsAt:Math.floor(Date.now()/1000)+10800}})
 show({type:'assistant',message:{content:[{type:'text',text:'Check the README before a release.'}]}})
 }else show({type:'item.completed',item:{type:'agent_message',text:'Review the README.'}})
 const end=()=>fs.existsSync(__dirname+'/slow')?setTimeout(end,50):show({type:'result',session_id:'resume-'+path.basename(home||'pc'),usage:{input_tokens:2,output_tokens:3},total_cost_usd:0.02})
 setTimeout(end,100)
}`
  )
}
module.exports = { double, pages }

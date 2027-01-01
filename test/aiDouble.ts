const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
function double(dir: string, provider: string, mode = 'ready') {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, provider),
    `#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),p=path.basename(process.argv[1])
const mode=${JSON.stringify(mode)}
const args=process.argv.slice(2)
const home=p==='claude'?process.env.CLAUDE_CONFIG_DIR:process.env.CODEX_HOME
const show=o=>console.log(JSON.stringify(o))
if(args.includes('--version')){console.log(mode==='old'?'0.1.0':p==='claude'?'2.1.354':'0.153.3');process.exit()}
if(args.includes('status')){console.log('private status');process.exit(mode==='login'&&!fs.existsSync(__dirname+'/login')?1:0)}
if(args.includes('login')){fs.writeFileSync(__dirname+'/login',JSON.stringify({home,args}));process.exit()}
if(args.includes('app-server')){
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const req=JSON.parse(line)
 if(req.id===1)show({id:1,result:{}})
 if(req.method==='account/rateLimits/read')show({id:req.id,result:{rateLimits:{primary:{usedPercent:91,resetsAt:Math.floor(Date.now()/1000)+10800}}}})
 })
}else if(!args.length){
 console.log('PTY '+home)
 setTimeout(()=>process.exit(),300)
}else if(args.includes('--input-format')){
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const message=JSON.parse(line)
 if(message.type==='user')answer(message.message.content.map(x=>x.text||'').join(''))
 })
}else answer(fs.readFileSync(0,'utf8'))
function answer(prompt){
 const row={p,home,prompt,args,override:!!(process.env.ANTHROPIC_API_KEY||process.env.OPENAI_API_KEY)}
 fs.appendFileSync(__dirname+'/events',JSON.stringify(row)+'\\n')
 if(p==='claude'){
 show({type:'rate_limit_event',rate_limit_info:{status:'allowed_warning',utilization:0.94,resetsAt:Math.floor(Date.now()/1000)+10800}})
 show({type:'assistant',message:{content:[{type:'text',text:'Check the README before a release.'}]}})
 }else show({type:'item.completed',item:{type:'agent_message',text:'Review the README.'}})
 setTimeout(()=>show({type:'result',session_id:'resume-'+path.basename(home||'pc'),usage:{input_tokens:2,output_tokens:3},total_cost_usd:0.02}),100)
}`,
    { mode: 0o755 }
  )
}
module.exports = { double }

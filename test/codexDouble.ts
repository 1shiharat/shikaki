const { program: install } = require('./fixtures.ts') as {
  program: (file: string, text: string) => string
}
const path = require('node:path') as typeof import('node:path')
const { screen } = require('./screenDouble.ts') as { screen: (provider: 'claude' | 'codex') => string }
/** Speaks the app server of Codex. The last word of a request says what it should do. */
const program = `#!/usr/bin/env node
const fs=require('node:fs')
const slash=require('node:path').sep,args=process.argv.slice(2),log=o=>fs.appendFileSync(__dirname+'/log',JSON.stringify(o)+'\\n')
if(args.includes('--version')){console.log('codex-cli 0.179.0');process.exit()}
if(process.stdin.isTTY&&!args.includes('app-server')){${screen('codex')};return}
if(!args.includes('app-server')){console.log('private status');process.exit()}
log({args,cwd:process.cwd(),pid:process.pid})
const show=o=>console.log(JSON.stringify(o)),tell=(method,params)=>show({method,params:{threadId:thread,turnId:turn,...params}})
const pause=ms=>new Promise(ok=>setTimeout(ok,ms))
let thread=process.env.THREAD||'t1',turn='',n=0,going='',total={inputTokens:100,outputTokens:10},asks=0,server
const open=new Map(),later=[]
const start=item=>tell('item/started',{item}),done=item=>tell('item/completed',{item})
const use=(input,output,max=258400)=>{total={inputTokens:total.inputTokens+input,outputTokens:total.outputTokens+output};tell('thread/tokenUsage/updated',{tokenUsage:{total:{...total,totalTokens:total.inputTokens+total.outputTokens},last:{inputTokens:input,outputTokens:output,totalTokens:input+output},modelContextWindow:max}})}
const say=(text,phase='final_answer')=>{const id='m'+ ++n;start({type:'agentMessage',id,text:'',phase});for(const delta of text.match(/.{1,6}/gs))tell('item/agentMessage/delta',{itemId:id,delta});done({type:'agentMessage',id,text,phase})}
const command=(id,line,extra={})=>({type:'commandExecution',id,command:"/bin/zsh -lc '"+line+"'",cwd:process.cwd(),processId:null,status:'inProgress',aggregatedOutput:null,exitCode:null,...extra})
const ask=(method,params)=>new Promise(ok=>{const id=asks++;open.set(id,ok);show({id,method,params:{threadId:thread,turnId:turn,startedAtMs:1,...params}})})
const end=(status='completed',error=null)=>{const id=turn;going='';tell('turn/completed',{turn:{id,status,error,items:[]}});turn=''}
const read=()=>{const all=later.splice(0);for(const x of all){start({type:'userMessage',id:'u'+ ++n,clientId:x.id,content:x.input});done({type:'userMessage',id:'u'+n,clientId:x.id,content:x.input})}return all.map(x=>x.input.at(-1).text)}
const own=async(tool,input)=>{const item={type:'dynamicToolCall',id:'o'+ ++n,tool,arguments:input,status:'inProgress'};start(item);const a=await ask('item/tool/call',{callId:item.id,tool,arguments:input});log({own:tool,said:a});done({...item,status:a.success?'completed':'failed',success:a.success,contentItems:a.contentItems});return a}
const scripts={
 async keep(){await own('remember',{text:'Hours are rounded to the half',kind:'decision'});say('I will keep that in mind.');end()},
 async drop(){await own('forget',{text:'rounded to the half'});say('It is gone.');end()},
 async study(){const a=await own('read_skill',{name:'Careful'});say(a.contentItems[0].text);end()},
 async hush(){say('Let me look.','commentary');say('NO_REPLY');end()},
 async order(){say('Let me look.','commentary');const mine=[...last.input.at(-1).text.matchAll(/^#(\\d+) \\((?![^)]*by the person)[^)]*\\) /gm)].map(x=>+x[1]);const [a,b,c]=mine;const r=await own('tidy_memory',{rewrite:[{ids:[a,b],text:'Hours are rounded to the half, also in the export'}],...(c&&{forget:[c]})});say(!r.success?'no':'Two things became one.');end()},
 async become(){await own('write_role',{text:'Checks every change of the hours.\\nAsks before it changes a file.'});say('ok');end()},
 async offer(){await own('suggest_routine',{name:'Morning check',instruction:'Read what changed since yesterday and tell me what looks wrong.',cron:'0 9 * * 1-5'});say('I suggested a routine for the mornings.');end()},
 async leak(){await own('remember',{text:'The key is sk-ant-api03-'+'a'.repeat(40)});say('ok');end()},
 async drive(){let page,seen='';for(const [name,given] of JSON.parse(fs.readFileSync(__dirname+'/steps','utf8'))){const input={...given};if(typeof input.ref==='string')input.ref=+(seen.match(new RegExp('\\\\[(\\\\d+) '+input.ref))||[])[1];if(input.page===undefined&&!['browser_open','browser_pages'].includes(name))input.page=page;const r=await own(name,input),t=r.contentItems[0].text,p=/^Page (\\d+)/m.exec(t);if(name==='browser_open'&&p)page=+p[1];if(/\\[\\d/.test(t))seen=t}say('That is all.');end()},
 async run(){say('I will test it.','commentary');start(command('c1','npm test'));const a=await ask('item/commandExecution/requestApproval',{kind:'command',itemId:'c1',command:"/bin/zsh -lc 'npm test'",reason:'Run the tests outside?'});log({answer:a});done(command('c1','npm test',a.decision==='accept'?{status:'completed',exitCode:0,aggregatedOutput:'passed'}:{status:'declined'}));say('after '+a.decision);use(40,5);end()},
 async edit(){const item={type:'fileChange',id:'f1',status:'inProgress',changes:[{path:process.cwd()+slash+'hours.js',kind:{type:'update',move_path:null},diff:'@@ -1 +1 @@\\n-old\\n+new\\n'}]};start(item);const a=await ask('item/fileChange/requestApproval',{itemId:'f1',reason:'Outside'});log({answer:a});done({...item,status:a.decision==='accept'?'completed':'declined'});say('ok');end()},
 async wonder(){const a=await ask('item/tool/requestUserInput',{itemId:'q1',isBlocking:true,questions:[{id:'drink',header:'Drink',question:'Which?',isOther:true,isSecret:false,options:[{label:'Tea',description:''},{label:'Coffee',description:''}]}]});log({answer:a});const b=await ask('mcpServer/elicitation/request',{serverName:'calendar',mode:'form',message:'Allow it?',requestedSchema:{type:'object',properties:{}}});log({answer:b});const c=await ask('something/new',{});log({answer:c});say('ok');end()},
 async plan(){tell('turn/plan/updated',{explanation:null,plan:[{step:'One',status:'completed'},{step:'Two',status:'inProgress'}]});done({type:'reasoning',id:'r1',summary:['Thinking of it'],content:[]});done({type:'mcpToolCall',id:'p1',server:'calendar',tool:'find',status:'completed',arguments:{q:'a'},result:{content:[{type:'text',text:'none'}]},error:null});say('ok');end()},
 async team(){start({type:'subAgentActivity',id:'s1',kind:'started',agentThreadId:'child',agentPath:'/root/reader'});done({type:'subAgentActivity',id:'s1',kind:'started',agentThreadId:'child',agentPath:'/root/reader'});const c=o=>({threadId:'child',turnId:'ct',...o});show({method:'turn/started',params:c({turn:{id:'ct'}})});start({type:'collabAgentToolCall',id:'w1',tool:'wait',status:'inProgress',agentsStates:{}});show({method:'item/started',params:c({item:command('k1','cat hours.js')})});show({method:'item/completed',params:c({item:command('k1','cat hours.js',{status:'completed',exitCode:0,aggregatedOutput:'minutes'})})});show({method:'item/completed',params:c({item:{type:'agentMessage',id:'km',text:'It converts minutes.'}})});show({method:'thread/tokenUsage/updated',params:c({tokenUsage:{total:{totalTokens:900},last:{totalTokens:900}}})});await pause(+process.env.TEAM||20);show({method:'turn/completed',params:c({turn:{id:'ct',status:'completed'}})});done({type:'collabAgentToolCall',id:'w1',tool:'wait',status:'completed',agentsStates:{}});say('It converts.');end()},
 async serve(){const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setTimeout(()=>{},300000)'],{stdio:'ignore'});log({server:child.pid});server=command('b1','npm run dev',{processId:'77'});server.child=child;const {child:_,...item}=server;start(item);tell('item/commandExecution/outputDelta',{itemId:'b1',delta:'ready on http://localhost:3000\\n'});say('serving');end()},
 async long(){going='long';say('I will build it.','commentary');start(command('c2','npm run build'));for(let i=0;i<400&&going&&!later.length;i++)await pause(20);const heard=read();if(!going)return;done(command('c2','npm run build',{status:'completed',exitCode:0,aggregatedOutput:'built'}));say('Heard: '+heard.join(' & '));end()},
 async chew(){going='chew';say('chewing')},
 async brim(){use(200000,1000);say('A lot was read.');end()},
 async broken(){tell('error',{error:{message:'Reconnecting'},willRetry:true});tell('error',{error:{message:'No credit'},willRetry:false});end('failed',{message:'No credit'})},
 async planned(){const m=last.collaborationMode?.mode||'none';if(m==='plan')done({type:'plan',id:'pl'+n,text:'1. Count in minutes'});else say('mode '+m);end()},
 async who(){const o=last;say([o.model,o.effort,o.approvalPolicy,o.sandboxPolicy.type,o.serviceTier].join(' '));end()}
}
let last={},goal=null,given={}
const reach=p=>{given=p.config?.mcp_servers||{};setImmediate(()=>{for(const name of Object.keys(given))show({method:'mcpServer/startupStatus/updated',params:{threadId:thread,name,status:name.startsWith('broken')?'failed':'ready',error:null}})})}
const told=()=>show({method:'thread/goal/updated',params:{threadId:thread,turnId:turn||null,goal}})
// Goes on by itself for as long as there is a goal.
const round=()=>setImmediate(async()=>{if(goal?.status!=='active'||turn)return;turn='turn'+ ++n;tell('turn/started',{turn:{id:turn}});going='goal';goal.count=(goal.count||0)+1;say('Round '+goal.count+' is done.')
 for(let i=0;i<(+process.env.GOAL||40)/20&&going;i++)await pause(20);if(!going)return;const heard=read();if(heard.length)say('Heard: '+heard.join(' & '))
 use(1000,200);goal={...goal,tokensUsed:goal.tokensUsed+1200,timeUsedSeconds:goal.timeUsedSeconds+4};if(goal.tokenBudget&&goal.tokensUsed>=goal.tokenBudget)goal.status='budgetLimited';else if(goal.count>=(goal.objective.includes('impossible')?1e9:4))goal.status='complete';told();end();round()})
const actions={
 initialize:()=>({userAgent:'codex'}),
 'config/read':()=>({config:{sandbox_workspace_write:{network_access:true,writable_roots:['/extra']},mcp_servers:{calendar:{command:'x'}}}}),
 'thread/start':p=>{reach(p);return{thread:{id:thread},model:'standard'}},
 'thread/resume':p=>{if(p.threadId==='gone')throw Error('no rollout found for thread id gone');thread=p.threadId;reach(p);return{thread:{id:thread},model:'standard'}},
 'thread/fork':p=>{thread='copy-of-'+p.threadId;return{thread:{id:thread},model:'standard'}},
 'mcpServerStatus/list':()=>({data:Object.keys(given).map(name=>({name,runtimeStatus:name.startsWith('broken')?'failed':'connected',authStatus:'unsupported',toolsError:name.startsWith('broken')?'No such file':null,tools:name.startsWith('broken')?{}:{look_up:{name:'look_up'}}})),nextCursor:null}),
 'config/mcpServer/reload':()=>({}),
 'model/list':()=>({data:[{model:'gpt-6.3-astra',isDefault:true,hidden:false,supportedReasoningEfforts:['low','high','ultra'].map(x=>({reasoningEffort:x}))},{model:'gpt-6-luna',hidden:false,supportedReasoningEfforts:[{reasoningEffort:'low'}]},{model:'inner',hidden:true,supportedReasoningEfforts:[]}]}),
 'skills/list':()=>({data:[{cwd:'',skills:[{name:'tidy',description:'Tidies up',path:'/skills/tidy/SKILL.md',enabled:true},{name:'off',description:'',path:'/x',enabled:false}],errors:[]}]}),
 'turn/start':p=>{last=p;if(going==='goal'){later.push({id:p.clientUserMessageId,input:p.input});return{turn:{id:turn}}}turn='turn'+ ++n;const id=turn;setImmediate(()=>{tell('turn/started',{turn:{id}});const s=p.input.at(-1).text.includes('You put your memory in order')?'order':p.input.at(-1).text.trim().split(/\\s/).at(-1);void (scripts[s]||(async()=>{use(20,2);say('ok');end()}))()});return{turn:{id}}},

 'thread/settings/update':p=>{last={...last,...p};return{}},
 'thread/goal/get':()=>({goal}),
 'thread/goal/clear':()=>{goal=null;show({method:'thread/goal/cleared',params:{threadId:thread}});return{cleared:true}},
 'thread/goal/set':p=>{if(p.objective)goal={threadId:thread,objective:p.objective,tokenBudget:p.tokenBudget??null,tokensUsed:0,timeUsedSeconds:0};if(!goal)throw Error('no goal');goal.status=p.status||'active';told();round();return{goal}},
 'review/start':p=>{log({review:p.target});const id='turn'+ ++n;turn='inner'+n;setImmediate(async()=>{start({type:'enteredReviewMode',id:'v1',review:'current changes'});tell('turn/started',{turn:{id:turn}});done(command('v2','git diff',{status:'completed',exitCode:0,aggregatedOutput:'x'}));const review='The change breaks the hours.\\n\\nFull review comments:\\n\\n- [P1] Divide by sixty, not by thirty \\u2014 '+process.cwd()+slash+'hours.js:1-1\\n  Every total doubles, because an hour has sixty minutes.\\n\\n- [P3] Name the unit \\u2014 '+process.cwd()+slash+'hours.js:3-4\\n  Readers cannot tell minutes from hours.';await pause(+process.env.REVIEW||20);done({type:'exitedReviewMode',id:'v3',review});say(review);turn=id;end()});return{turn:{id}}},
 'turn/steer':p=>{if(p.expectedTurnId!==turn)throw Error('turn mismatch');if(going==='chew')return{turnId:turn};later.push({id:p.clientUserMessageId,input:p.input});return{turnId:turn}},
 'turn/interrupt':()=>{if(going==='deaf')return{};setImmediate(()=>end('interrupted'));return{}},
 'thread/compact/start':()=>{turn='turn'+ ++n;const id=turn;setImmediate(async()=>{tell('turn/started',{turn:{id}});start({type:'contextCompaction',id:'z'+n});await pause(+process.env.COMPACT||20);tell('thread/tokenUsage/updated',{tokenUsage:{total:{...total,totalTokens:total.inputTokens+total.outputTokens},last:{inputTokens:0,outputTokens:0,totalTokens:21000},modelContextWindow:258400}});done({type:'contextCompaction',id:'z'+n});end()});return{}},
 'thread/backgroundTerminals/terminate':p=>{if(!server||p.processId!=='77')throw Error('No such process');const {child,...item}=server;server=undefined;child.kill();setImmediate(()=>done({...item,status:'failed',exitCode:143}));return{}}
}
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const o=JSON.parse(line)
 if(!o.method){const f=open.get(o.id);open.delete(o.id);f?.(o.result||o.error);return}
 if(o.method==='account/rateLimits/read')return show({id:o.id,error:{code:-32600,message:'Unknown'}})
 log({method:o.method,params:o.params})
 if(o.id===undefined)return
 try{if(!actions[o.method])throw Error('Unknown '+o.method);show({id:o.id,result:actions[o.method](o.params)})}catch(e){show({id:o.id,error:{code:-32600,message:e.message}})}
}).on('close',()=>setTimeout(()=>process.exit(),20))
`
function codexDouble(dir: string) {
  return install(path.join(dir, 'codex'), program)
}
module.exports = { codexDouble }

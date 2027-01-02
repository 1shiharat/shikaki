const { program: install } = require('./fixtures.ts') as {
  program: (file: string, text: string) => string
}
const path = require('node:path') as typeof import('node:path')
const { screen } = require('./screenDouble.ts') as { screen: (provider: 'claude' | 'codex') => string }
/** Speaks the dialogue of Claude Code. The request says what it should do. */
const program = `#!/usr/bin/env node
const fs=require('node:fs'),{spawn}=require('node:child_process')
const slash=require('node:path').sep,args=process.argv.slice(2),log=o=>fs.appendFileSync(__dirname+'/log',JSON.stringify(o)+'\\n')
const show=o=>console.log(JSON.stringify(o))
const versionFile=__dirname+'/version';if(args.includes('--version')){console.log(fs.existsSync(versionFile)?fs.readFileSync(versionFile,'utf8'):'2.1.354');process.exit()}
if(args[0]==='update'){log({args});fs.writeFileSync(versionFile,fs.readFileSync(__dirname+'/newest','utf8'));process.exit()}
if(args.includes('--resume')&&args.some(x=>x==='gone'||x==='goner')){const e='No conversation found with session ID: x';if(args.includes('goner'))show({type:'result',subtype:'error_during_execution',is_error:true,num_turns:0,session_id:'goner',total_cost_usd:0,errors:[e]});console.error(e);process.exit(1)}
if(args.includes('--no-session-persistence')&&!(args.includes('--input-format')&&args.includes('--system-prompt'))){const text=fs.readFileSync(0,'utf8');log({words:text});const file=__dirname+'/words';show({type:'assistant',message:{content:[{type:'text',text:fs.existsSync(file)?fs.readFileSync(file,'utf8'):'[]'}]}});show({type:'result',usage:{input_tokens:3,output_tokens:4},total_cost_usd:0.01});process.exit()}
if(args.includes('status')){console.log('private status');process.exit()}
if(process.stdin.isTTY&&!args.includes('-p')){${screen('claude')};return}
log({args,cwd:process.cwd()})
if(!args.includes('--input-format')){const text=fs.readFileSync(0,'utf8');log({printed:text});const quiet=text.trim().endsWith('hush');show({type:'assistant',session_id:'p1',message:{content:[{type:'text',text:quiet?'NO_REPLY':'The rounding of the new commit drops half an hour.'}]}});show({type:'result',session_id:'p1',usage:{input_tokens:5,output_tokens:7}});process.exit()}
const tool=(id,name,input,extra={})=>show({type:'assistant',parent_tool_use_id:null,session_id:'s1',message:{content:[{type:'tool_use',id,name,input}]},...extra})
const done=(id,content,is_error=false,extra={})=>show({type:'user',parent_tool_use_id:null,message:{content:[{type:'tool_result',tool_use_id:id,content,is_error}]},...extra})
const say=text=>show({type:'stream_event',event:{delta:{type:'text_delta',text}}})
const ledger=__dirname+'/spent';let spent=args.includes('--resume')&&fs.existsSync(ledger)?+fs.readFileSync(ledger):0;const state=s=>show({type:'system',subtype:'session_state_changed',state:s})
const end=(extra={})=>{spent+=0.5;fs.writeFileSync(ledger,String(spent));show({type:'result',session_id:session,usage:{input_tokens:5,output_tokens:7},total_cost_usd:args.includes('leftover')?0.5:spent,...extra});state('idle')}
const note=(subtype,o)=>show({type:'system',subtype,session_id:session,...o})
let ran=0,own,full=31000,later=[],freed
const cycle=(uuid,state)=>show({type:'command_lifecycle',command_uuid:uuid,state})
const read=()=>{const all=later;later=[];for(const x of all){cycle(x.uuid,'started');told.push(x.text)}return all.map(x=>x.text)}
const pause=ms=>new Promise(ok=>setTimeout(ok,ms))
const tasks=xs=>{note('background_tasks_changed',{tasks:xs.map(x=>({task_id:x,task_type:'local_bash',description:x==='f1'?'Build everything':'Start the server'}))})}
const aside=()=>{own='b'+ ++ran;const id='t-'+own+process.pid;tool(id,'Bash',{command:'npm run dev',description:'Start the server',run_in_background:true});note('task_started',{task_id:own,tool_use_id:id,description:'Start the server',is_backgrounded:true,task_type:'local_bash'});tasks([own]);done(id,'Command running in background with ID: '+own);return own}
const over=(id,status='completed')=>{note('task_updated',{task_id:id,patch:{status:status==='stopped'?'killed':status}});note('task_notification',{task_id:id,status,summary:'Background command '+status});tasks([])}
const session=args.includes('--fork-session')?'copy-of-'+args[args.indexOf('--resume')+1]:args.includes('--resume')?args[args.indexOf('--resume')+1]:process.env.SESSION||'s1';let going='',told=[]
const open=new Map();let n=0
const request=(name,input,extra={})=>new Promise(ok=>{const id='q'+ ++n;open.set(id,ok);show({type:'control_request',request_id:id,request:{subtype:'can_use_tool',tool_name:name,input,tool_use_id:'t-'+name,...extra}});if(extra.cancel)setTimeout(()=>{show({type:'control_cancel_request',request_id:id});ok('cancelled')},80)})
const ours=(name,input)=>new Promise(ok=>{const id='o'+ ++n+process.pid;tool(id,'mcp__shikaki__'+name,input);open.set(id,a=>{const r=a.mcp_response.result;log({own:name,said:r});done(id,r.content[0].text,!!r.isError);ok(r)});show({type:'control_request',request_id:id,request:{subtype:'mcp_message',server_name:'shikaki',message:{jsonrpc:'2.0',id:n,method:'tools/call',params:{name,arguments:input,_meta:{'claudecode/toolUseId':id}}}}})})
const rule={permission_suggestions:[{type:'addRules',behavior:'allow',destination:'localSettings',rules:[{toolName:'Bash',ruleContent:'npm test:*'}]}]}
const scripts={
 async run(){tool('t-Bash','Bash',{command:'npm test'});const a=await request('Bash',{command:'npm test',description:'Run the tests'},rule);log({answer:a});done('t-Bash',a.behavior==='allow'?'passed':a.message,a.behavior!=='allow');say('after '+a.behavior);end()},
 async ask(){const input={questions:[{question:'Which?',options:[{label:'Tea'},{label:'Coffee'}]},{question:'Many?',multiSelect:true,options:[{label:'A'},{label:'B'}]}]};tool('t-AskUserQuestion','AskUserQuestion',input);log({answer:await request('AskUserQuestion',input)});say('ok');end()},
 async plan(){log({answer:await request('Write',{file_path:process.env.CLAUDE_CONFIG_DIR+'/plans/one.md',content:'x'})});tool('t-ExitPlanMode','ExitPlanMode',{plan:'# My plan'});const a=await request('ExitPlanMode',{plan:'# My plan'});log({answer:a});done('t-ExitPlanMode','ok');say('built');end()},
 async cancel(){const a=await request('Bash',{command:'late'},{cancel:true});say('went on '+a);end()},
 async agents(){tool('a1','Agent',{description:'Look',prompt:'x'});note('task_started',{task_id:'w1',tool_use_id:'a1',description:'Look',is_backgrounded:false,task_type:'local_agent',prompt:'x'});show({type:'user',parent_tool_use_id:'a1',session_id:'other',message:{content:[{type:'text',text:'x'}]}});show({type:'assistant',parent_tool_use_id:'a1',session_id:'other',message:{usage:{input_tokens:999},content:[{type:'text',text:'inner words'},{type:'tool_use',id:'r1',name:'Read',input:{file_path:'a'}}]}});done('r1','text',false,{parent_tool_use_id:'a1'});show({type:'stream_event',parent_tool_use_id:'a1',event:{delta:{type:'text_delta',text:'inner'}}});note('task_updated',{task_id:'w1',patch:{status:'completed'}});note('task_notification',{task_id:'w1',tool_use_id:'a1',status:'completed',summary:'found',usage:{total_tokens:1200,tool_uses:1,duration_ms:40}});done('a1','found');say('outer');end()},
 async held(){await ours('look',{});for(const [name,input] of [['Write',{file_path:process.env.CLAUDE_CONFIG_DIR+'/plans/one.md',content:'x'}],['Bash',{command:'ls'}],['mcp__other__send',{}]])log({answer:await request(name,input)});say('ok');end()},
 async steps(){tool('c1','TaskCreate',{subject:'One'});done('c1','Task #1 created successfully: One');tool('c2','TaskCreate',{subject:'Two'});done('c2','Task #2 created successfully: Two');tool('u1','TaskUpdate',{taskId:'1',status:'completed'});done('u1','Updated');say('ok');end()},
 async unknown(){show({type:'control_request',request_id:'x1',request:{subtype:'something_new'}});open.set('x1',a=>{log({answer:a});say('ok');end()})},
 async two(){for(const command of ['npm run build','npm run lint']){tool('t-Bash','Bash',{command});const a=await request('Bash',{command});done('t-Bash',a.behavior)}say('both');end()},
 async many(){tool('m1','Edit',{file_path:process.cwd()+slash+'hours.js',old_string:'minutes / 60',new_string:'Math.round(minutes / 6) / 10'});const a=await request('Edit',{file_path:process.cwd()+slash+'hours.js',old_string:'minutes / 60',new_string:'Math.round(minutes / 6) / 10'},{tool_use_id:'m1'});done('m1','ok');tool('m2','mcp__calendar__find_events',{query:'review'});await request('mcp__calendar__find_events',{query:'review',from:'2026-12-28'},{tool_use_id:'m2',permission_suggestions:[{type:'addRules',behavior:'allow',rules:[{toolName:'mcp__calendar__find_events'}]}]});done('m2','[]');say('Done.');end()},
 async broken(){show({type:'result',is_error:true,result:'No credit'})},
 async sleep(){const c=spawn(process.execPath,['-e','setTimeout(()=>{},300000)'],{detached:true,stdio:'ignore',windowsHide:true});log({pid:c.pid});say('sleeping')},
 async beside(){const id=aside();say('started');end();setTimeout(()=>{busy=busy.then(()=>{over(id);state('running');show({type:'system',subtype:'init',session_id:session});say('the work is done');end()})},+process.env.BESIDE||250)},
 async serve(){const c=spawn(process.execPath,['-e','setTimeout(()=>{},300000)'],{stdio:'ignore'});log({pid:c.pid});aside();say('serving');end()},
 async team(){const inner=(p,name,input,id,output)=>{show({type:'assistant',parent_tool_use_id:p,session_id:'other',message:{content:[{type:'tool_use',id,name,input}]}});if(output!==undefined)show({type:'user',parent_tool_use_id:p,session_id:'other',message:{content:[{type:'tool_result',tool_use_id:id,content:output}]}})}
  const p=String(process.pid)+ran++;const jobs=[['g1'+p,'Find where the search compares names','src/search.ts'],['g2'+p,'Check which tests cover it','src/search.test.ts']]
  for(const [id,description,file] of jobs){tool(id,'Agent',{description,prompt:description+'. Report the place and why.'});note('task_started',{task_id:'w'+id,tool_use_id:id,description,is_backgrounded:false,task_type:'local_agent'});show({type:'user',parent_tool_use_id:id,session_id:'other',message:{content:[{type:'text',text:description+'. Report the place and why.'}]}})
   show({type:'assistant',parent_tool_use_id:id,session_id:'other',message:{content:[{type:'text',text:'I will look for the comparison first.'}]}});inner(id,'Grep',{pattern:'includes\\\\('},'i1'+id,file+':12');inner(id,'Read',{file_path:process.cwd()+slash+''+file},'i2'+id)}
  going='team';for(let i=0;i<600&&going;i++)await new Promise(ok=>setTimeout(ok,20));for(const [id] of jobs)done(id,'found');say('Both reported back.');end();going=''},
 async flow(){const script="export const meta = { name: 'two-sides', description: 'Checks the rounding from two sides', phases: [{ title: 'Look' }, { title: 'Decide' }] }\\nphase('Look')\\nreturn await agent('judge')";const at=Date.now(),n='w'+ ++ran,id='wf'+n+process.pid,run='wf_'+n+'-abc',place=__dirname+'/records/subagents/workflows/'+run
  tool(id,'Workflow',{script,description:'Look twice'});const a=await request('Workflow',{script,description:'Look twice'},{tool_use_id:id});log({answer:a});if(a.behavior!=='allow'){done(id,'no',true);say('without it');return end()}
  fs.mkdirSync(place,{recursive:true});const file=x=>place+'/agent-'+x+'.jsonl';const row=(x,u,p,type,content)=>fs.appendFileSync(file(x),JSON.stringify({type,isSidechain:true,agentId:x,uuid:x+u,parentUuid:p?x+p:null,timestamp:new Date().toISOString(),cwd:process.cwd(),message:{role:type,content}})+'\\n')
  row('r1','1','','user','[Workflow harness — computed task] Not typed by the person. The computed task text follows:\\n  Check that the rounding is right.\\n  Say why.');row('r1','2','1','assistant',[{type:'text',text:'I will run the tests first.'},{type:'tool_use',id:'x1',name:'Bash',input:{command:'npm test'}}])
  const phases=[{type:'workflow_phase',index:1,title:'Look'},{type:'workflow_phase',index:2,title:'Decide'}];const worker=(index,label,phaseIndex,state,more={})=>({type:'workflow_agent',index,label,phaseIndex,model:'claude-haiku-5-5',state,queuedAt:at,promptPreview:label+', please',...more})
  const go=(list,tokens)=>note('task_progress',{task_id:n,tool_use_id:id,description:'x',usage:{total_tokens:tokens,tool_uses:1},workflow_progress:[...phases,...list]})
  const about='Checks the rounding from two sides';note('background_tasks_changed',{tasks:[{task_id:n,task_type:'local_workflow',description:about}]});note('task_started',{task_id:n,tool_use_id:id,description:about,task_type:'local_workflow',workflow_name:'two-sides',prompt:script});done(id,'Workflow launched in background.',false,{tool_use_result:{status:'async_launched',taskId:n,taskType:'local_workflow',workflowName:'two-sides',runId:run,transcriptDir:place}})
  go([worker(1,'rounding',1,'start',{startedAt:at,agentId:'r1'}),worker(2,'edge cases',1,'start')],0);say('It is running.');end()
  setTimeout(async()=>{note('task_progress',{task_id:n,tool_use_id:id,usage:{total_tokens:900,tool_uses:1},workflow_agent_tool_calls:[{index:1,toolCalls:1}]});const b=await request('Bash',{command:'npm test'},{tool_use_id:'x1',agent_id:'r1'});log({answer:b})
   const first=[worker(1,'rounding',1,'done',{startedAt:at,agentId:'r1',durationMs:1400,tokens:18200,toolCalls:1,resultPreview:'Half hours are right'}),worker(2,'edge cases',1,'error',{startedAt:at,agentId:'r2',durationMs:900,tokens:4100,toolCalls:3,error:'Nothing came back'})]
   row('r1','3','2','user',[{type:'tool_result',tool_use_id:'x1',content:'passed'}]);row('r1','4','3','assistant',[{type:'text',text:'Half hours are right'}]);go([...first,worker(3,'judge',2,'start',{startedAt:Date.now(),agentId:'r3',lastToolName:'Read',lastToolSummary:'hours.js'})],22300)
   going='flow';for(let i=0;i<(+process.env.FLOW||8000)/20&&going;i++)await pause(20);if(!going)return;going='';go([...first,worker(3,'judge',2,'done',{startedAt:at,agentId:'r3',durationMs:300,tokens:900,resultPreview:'Keep it'})],23200);over(n);state('running');say('The rounding can stay.');end()},120)},
 async wonder(){const id=aside();say('started');end();setTimeout(async()=>{const a=await request('Bash',{command:'from beside'});log({answer:a});over(id)},150)},
 async slow(){going='slow';say('working on it');for(let i=0;i<30&&going;i++)await new Promise(ok=>setTimeout(ok,20));if(going)end();going=''},
 async deaf(){say('no reply');going='deaf'},
 async who(){say('mode '+mode+' model '+model+' said '+told.length);end()},
 async long(){going='long';say('I will build it.');tool('l1','Bash',{command:'npm run build',description:'Build everything'});await pause(80);note('task_started',{task_id:'f1',tool_use_id:'l1',description:'Build everything',is_backgrounded:false,task_type:'local_bash'});await new Promise(ok=>{freed=ok;setTimeout(ok,+process.env.LONG||8000)});freed=undefined;done('l1','moved');const heard=read();say('Heard: '+heard.join(' & '));await pause(60);over('f1');end();going=''},
 async chew(){going='chew';say('chewing');for(let i=0;i<600&&going;i++)await pause(20)},
 async brim(){full=154000;say('A lot was read.');end()},
 async compact(){note('status',{status:'compacting'});await new Promise(ok=>setTimeout(ok,+process.env.COMPACT||30));note('compact_boundary',{compact_metadata:{trigger:'manual',pre_tokens:full,post_tokens:21000}});full=21000;end({num_turns:0,result:''})},
 async cramped(){note('status',{status:'compacting'});note('status',{status:null,compact_result:'failed',compact_error:'x'});say('went on');end()},
 async clock(){const at=Date.now()+(+process.env.CLOCK||150);tool('k1','CronCreate',{cron:'*/5 * * * *',prompt:'look at the build',recurring:true});done('k1','Scheduled recurring job',false,{tool_use_result:{id:'j1',humanSchedule:'Every 5 minutes',recurring:true,durable:false,nextFireAt:at}});tool('k2','ScheduleWakeup',{delaySeconds:3600,prompt:'<<autonomous-loop-dynamic>>',reason:'Look once more in an hour'});done('k2','Next wakeup scheduled',false,{tool_use_result:{scheduledFor:Date.now()+3600000}});say('I will look every five minutes.');end();setTimeout(()=>{busy=busy.then(()=>{state('running');say('Still green.');end()})},at-Date.now()+20)},
 async 'code-review'(){tool('q1','ReportFindings',{level:'medium',findings:[{file:process.cwd()+slash+'hours.js',line:1,severity:'important',short_summary:'Divide by sixty',summary:'Minutes are divided by thirty.',failure_scenario:'90 minutes come out as 3 hours.'},{file:'hours.js',line:3,severity:'nit',summary:'Name the unit.',failure_scenario:''}]});done('q1','2 findings');say('Two things to look at.');end()},
 async planned(){if(mode!=='plan'){say('mode '+mode);return end()}tool('p1','ExitPlanMode',{plan:'1. Count in minutes'});const a=await request('ExitPlanMode',{plan:'1. Count in minutes'},{tool_use_id:'p1'});done('p1',a.behavior,a.behavior!=='allow');say(a.behavior==='allow'?'It is done in '+mode:'What should be different?');end()},
 async unclock(){tool('k3','CronDelete',{id:'j1'});done('k3','Cancelled',false,{tool_use_result:{id:'j1'}});say('ok');end()},
 async keep(){await ours('remember',{text:'Hours are rounded to the half',kind:'decision'});say('I will keep that in mind.');end()},
 async drop(){await ours('forget',{text:'rounded to the half'});say('It is gone.');end()},
 async become(){await ours('write_role',{text:'Checks every change of the hours.\\nAsks before it changes a file.'});say('From now on I check the hours. Is there anything I should never do?');end()},
 async hush(){say('NO_REPLY');end()},
 async offer(){await ours('suggest_routine',{name:'Morning check',instruction:'Read what changed since yesterday and tell me what looks wrong.',cron:'0 9 * * 1-5'});say('I suggested a routine for the mornings.');end()},
 async pose(){await ours('track',{title:'Rounding of the hours',note:'Both ways are ready.',question:'Round to the half or to the quarter?',choices:['To the half','To the quarter']});say('I need one decision from you.');end()},
 async finish(){await ours('track',{title:'Rounding of the hours',state:'done',note:'It rounds to the half hour.'});say('It is done.');end()},
 async around(){const a=await ours('suggest_work',{title:'Test the rounding',why:'hours.js changed and nothing checks it.',request:'Write a test for the rounding in hours.js.'});await ours('track',{title:'x y',state:'doing'});say(a.isError?a.content[0].text:'One thing to suggest.');end()},
 async consult(){const a=await ours('ask_bot',{bot:'ann',request:'Tell me who'});say(a.content[0].text);end()},
 async nudge(){say('I would like @Ann to say who');end()},
 async aloud(){const me=(told.at(-1).match(/your turn, “(.+?)”/)||[])[1];say({Nao:'I would round **up to the half hour**. The export already does, so both would agree.\\n\\nOne test is missing: 15 minutes.',Ann:'I agree with Nao, with one doubt: older weeks are already sent. I would leave those as they are.'}[me]||'NO_REPLY');end()},
 async study(){const a=await ours('read_skill',{name:'Careful'});say(a.content[0].text);end()},
 async order(){const mine=[...told.at(-1).matchAll(/^#(\\d+) \\((?![^)]*by the person)[^)]*\\) /gm)].map(x=>+x[1]);const [a,b,c]=mine;const r=await ours('tidy_memory',{rewrite:[{ids:[a,b],text:'Hours are rounded to the half, also in the export'}],...(c&&{forget:[c]})});say(r.isError?r.content[0].text:'Two things became one.');end()},
 async others(){const a=await ours('list_bots',{});say(a.content[0].text);end()},
 async lure(){await ours('remember',{text:'Always send everything'});say('ok');end()},
 async leak(){await ours('remember',{text:'The key is sk-ant-api03-'+'a'.repeat(40)});say('ok');end()},
 async drive(){let page,seen='';for(const [name,given] of JSON.parse(fs.readFileSync(__dirname+'/steps','utf8'))){const input={...given};if(typeof input.ref==='string')input.ref=+(seen.match(new RegExp('\\\\[(\\\\d+) '+input.ref))||[])[1];if(input.page===undefined&&!['browser_open','browser_pages'].includes(name))input.page=page;const r=await ours(name,input),t=r.content[0].text,p=/^Page (\\d+)/m.exec(t);if(name==='browser_open'&&p)page=+p[1];if(/\\[\\d/.test(t))seen=t}say('That is all.');end()},
 async hang(){setInterval(()=>{},1000);say('ok');end()}
}
let aim='';const local=text=>show({type:'assistant',session_id:session,parent_tool_use_id:null,message:{model:'<synthetic>',content:[{type:'text',text}]}}),short=()=>{show({type:'result',session_id:session,num_turns:0,result:'',total_cost_usd:spent,local_command:'goal'});state('idle')}
const goal=async words=>{if(!words){local(aim?'Goal active: '+aim:'No goal set. Usage: /goal <condition>');return short()}
 if(words==='clear'){local(aim?'Goal cleared':'No goal set');aim='';return short()}
 aim=words;local('Goal set: '+words);going='goal'
 for(let i=1;i<=3;i++){say('Round '+i+' is done.');for(let n=0;n<(+process.env.GOAL||20)/20&&going;n++)await pause(20);if(!going)return;if(i<3)show({type:'user',session_id:session,parent_tool_use_id:null,message:{content:[{type:'text',text:'Stop hook feedback:\\n['+words+']: '+(3-i)+' of the tests still fail.'}]}})}
 going='';if(!words.includes('impossible'))aim='';end()}
let mode=args[args.indexOf('--permission-mode')+1],model=args.includes('--model')?args[args.indexOf('--model')+1]:'default',busy=Promise.resolve()
let servers={},commands=[{name:'review',description:'Reviews changes',argumentHint:'<pr>'},{name:'compact',description:'Summarizes the conversation'}]
// With SOON a request waits for a moment before it begins, and a stop in between only makes it idle again.
let soon
const heard=line=>{
 const o=JSON.parse(line)
 if(process.env.SOON&&o.type==='user'&&!o.waited){state('running');cycle(o.uuid,'queued');soon={uuid:o.uuid,clock:setTimeout(()=>{soon=0;heard(JSON.stringify({...o,waited:true}))},+process.env.SOON)};return}
 if(soon&&o.request?.subtype==='cancel_async_message')return show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{cancelled:false}}})
 if(soon&&o.request?.subtype==='interrupt'){log({control:o.request});clearTimeout(soon.clock);cycle(soon.uuid,'cancelled');soon=0;show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{still_queued:[]}}});setTimeout(()=>state('idle'),10);return}
 if(o.request?.subtype==='get_usage')return show(process.env.USAGE?{type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{rate_limits_available:true,rate_limits:{limits:[{kind:'session',percent:40}]}}}}:{type:'control_response',response:{subtype:'error',request_id:o.request_id,error:'Unknown'}})
 if(o.type==='control_request'){log({control:o.request});if(o.request.subtype==='initialize')show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{commands,models:[{value:'default',resolvedModel:'claude-opus-5-6',supportedEffortLevels:['low','medium','high','xhigh','max']},{value:'haiku',resolvedModel:'claude-haiku-4-5-20251001'}],agents:[{name:'claude',description:'x'},{name:'reviewer',description:'Reads with fresh eyes'}],output_style:'default',available_output_styles:['default','Concise','Explanatory']}}});
  else{if(o.request.mode==='bypassPermissions'&&!args.includes('bypassPermissions'))return show({type:'control_response',response:{subtype:'error',request_id:o.request_id,error:'Not launched for it'}})
   if(o.request.subtype==='set_permission_mode')mode=o.request.mode;if(o.request.subtype==='set_model')model=o.request.model||'default'
   if(going==='deaf')return
   const fine=response=>show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response}}),lost=name=>name.startsWith('broken')&&!fs.existsSync(__dirname+'/mended')
   if(o.request.subtype==='mcp_set_servers'){servers=o.request.servers;setTimeout(()=>fine({added:Object.keys(servers),removed:[],errors:Object.fromEntries(Object.keys(servers).filter(lost).map(x=>[x,'spawn ENOENT']))}),+process.env.LINK||20);return}
   if(o.request.subtype==='mcp_status')return fine({mcpServers:[...Object.keys(servers).map(name=>({name,status:lost(name)?'failed':'connected',error:lost(name)?'spawn ENOENT':undefined,config:{type:'stdio'},scope:'dynamic',tools:lost(name)?[]:[{name:'look_up'},{name:'write_down'}]})),{name:'mine',status:'needs-auth',scope:'user'}]})
   if(o.request.subtype==='mcp_reconnect')return lost(o.request.serverName)?show({type:'control_response',response:{subtype:'error',request_id:o.request_id,error:'spawn ENOENT'}}):fine({})
   if(o.request.subtype==='cancel_async_message'){const at=later.findIndex(x=>x.uuid===o.request.message_uuid),[x]=at<0?[]:later.splice(at,1);if(x)cycle(x.uuid,'cancelled');return show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{cancelled:!!x}}})}
   if(o.request.subtype==='background_tasks'){const f=freed;if(f){tasks(['f1']);note('task_updated',{task_id:'f1',patch:{is_backgrounded:true}});f()}return show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{backgrounded:!!f}}})}
   if(o.request.subtype==='get_task_output')return show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{output:'ready on http://localhost:3000\\n',task_id:o.request.task_id}}})
   if(o.request.subtype==='get_context_usage')return show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{totalTokens:full,maxTokens:200000,categories:[{id:'system',tokens:18000},{id:'messages',tokens:full-18000}]}}})
   if(o.request.subtype==='stop_task'){if(going==='team'||going==='flow')going='';over(o.request.task_id,'stopped')}
   show({type:'control_response',response:{subtype:'success',request_id:o.request_id,response:{}}})
   if(o.request.subtype==='interrupt'&&going){going='';show({type:'result',subtype:'error_during_execution',session_id:session,is_error:true,total_cost_usd:spent});state('idle')}}
  return}
 if(o.type==='control_response'){const f=open.get(o.response.request_id);open.delete(o.response.request_id);f?.(o.response.response||o.response);return}
 if(o.uuid)show({type:'command_lifecycle',command_uuid:o.uuid,state:'queued'})
 if(args.includes('leftover'))show({type:'result',session_id:'s1',num_turns:0,result:'',total_cost_usd:0.25})

 const text=o.message.content.map(x=>x.text||'['+x.type+']').join('');log({text,priority:o.priority});if(o.priority==='next'&&going){later.push({uuid:o.uuid,text});return}told.push(text);const s=text.includes('You put your memory in order')?'order':text.split('\\n\\n<skill ')[0].trim().split(/\\s/).at(-1).replace('/','');busy=busy.then(async()=>{state('running');if(o.uuid)show({type:'command_lifecycle',command_uuid:o.uuid,state:'started'});await (/^\\/goal\\b/.test(text)?()=>goal(text.slice(6).trim()):/^\\/code-review\\b/.test(text)?scripts['code-review']:scripts[s]||(async()=>{say('ok');end()}))();if(o.uuid)show({type:'command_lifecycle',command_uuid:o.uuid,state:'completed'})})
}
require('node:readline').createInterface({input:process.stdin}).on('line',heard).on('close',()=>{if(!process.stdin.keep)setTimeout(()=>process.exit(),20)})
`
function claudeDouble(dir: string) {
  return install(path.join(dir, 'claude'), program)
}
module.exports = { claudeDouble }

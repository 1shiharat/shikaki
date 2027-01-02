/**
 * The screen both programs open when nobody speaks their protocol to them. It writes the same records as they
 * do, and names its conversation at the end. It becomes part of each double.
 */
const screen = (provider: 'claude' | 'codex') => `
const claude=${provider === 'claude'},os=require('node:os'),crypto=require('node:crypto'),nodePath=require('node:path')
const out=x=>process.stdout.write(x),after=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined
const home=claude?process.env.CLAUDE_CONFIG_DIR||os.homedir()+'/.claude':process.env.CODEX_HOME||os.homedir()+'/.codex'
const first=(claude?after('--resume')||after('--session-id'):args[0]==='resume'?args[1]:'')||crypto.randomUUID()
log({screen:args,cwd:process.cwd(),premise:claude?after('--append-system-prompt-file')&&fs.readFileSync(after('--append-system-prompt-file'),'utf8'):undefined,servers:claude&&after('--mcp-config')?JSON.parse(fs.readFileSync(after('--mcp-config'),'utf8')):undefined})
if(fs.existsSync(__dirname+'/refuse')){console.log('Not signed in. Run login first.');process.exit(3)}
const walk=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(dir+'/'+x.name):[dir+'/'+x.name]):[]
let id=first,cost=0.25,parent=null,said=0
const place=()=>claude?home+'/projects/'+process.cwd().replace(/[^A-Za-z0-9]/g,'-')+'/'+id+'.jsonl':walk(home+'/sessions').find(x=>x.includes(id))||home+'/sessions/2026/12/31/rollout-2026-12-31T00-00-00-'+id+'.jsonl'
const put=o=>{const file=place(),fresh=!fs.existsSync(file);fs.mkdirSync(nodePath.dirname(file),{recursive:true});const at=new Date().toISOString();if(fresh&&!claude)fs.appendFileSync(file,JSON.stringify({timestamp:at,type:'session_meta',payload:{id,timestamp:at,cwd:process.cwd(),source:'cli'}})+'\\n');fs.appendFileSync(file,JSON.stringify({timestamp:at,...o})+'\\n')}
const row=(type,content,extra={})=>{const uuid=crypto.randomUUID();put({type,uuid,parentUuid:parent,sessionId:id,cwd:process.cwd(),entrypoint:'cli',...(type==='assistant'&&{session_id:first}),message:{role:type,content},...extra});parent=uuid}
const asks=text=>claude?row('user',text):put({type:'event_msg',payload:{type:'item_completed',item:{type:'UserMessage',id:crypto.randomUUID(),content:[{type:'text',text}]}}})
const answers=text=>claude?row('assistant',[{type:'text',text}]):put({type:'event_msg',payload:{type:'item_completed',item:{type:'AgentMessage',id:crypto.randomUUID(),content:[{type:'Text',text}]}}})
const does=()=>claude?row('assistant',[{type:'tool_use',id:'toolu_'+said,name:'Read',input:{file_path:process.cwd()+nodePath.sep+'hours.js'}}]):put({type:'event_msg',payload:{type:'item_completed',item:{type:'CommandExecution',id:'c'+said,command:['zsh','-lc','cat hours.js'],status:'completed',exit_code:0}}})
const title=x=>out('\\x1b]0;'+x+'\\x07'),calm=()=>title((claude?'\\u2733 ':'')+'Hours'),line=(x='')=>out(x+'\\r\\n')
let typed='',timer,armed=false
const draw=()=>out('\\r\\x1b[K\\x1b[1m\\u203a\\x1b[0m '+typed)
const reply=async text=>{said++;line();asks(text);title((claude?'\\u25d0 ':'\\u280b ')+'Hours');line('\\x1b[2m\\u2022 Reading hours.js\\x1b[0m');does();const long=/\\blong$/.test(text);await new Promise(ok=>timer=setTimeout(ok,long?20000:+process.env.SCREEN||60));const words='In the screen: '+text;answers(words);cost+=0.25;if(claude)put({type:'cost-state',timestamp:undefined,totalCostUSD:cost});line('\\x1b[32m\\u2022\\x1b[0m '+words);line();calm();draw()}
const leave=()=>{title('');line();if(said||claude){line(claude?'Resume this session with:':'To continue this session, run:');line(claude?'claude --resume '+id:'  codex resume '+id)}process.exit(0)}
const enter=()=>{const text=typed.trim();typed='';if(!text)return;if(text==='/exit'||text==='/quit')return leave();if(text==='/crash')process.exit(7)
 if(text==='/clear'||text==='/new'){id=crypto.randomUUID();parent=null;if(claude)row('user','<command-name>/clear</command-name>');line();line('A new conversation');return draw()}
 if(text==='/compact'){line();if(claude){const uuid=crypto.randomUUID();put({type:'system',subtype:'compact_boundary',uuid,parentUuid:parent,compactMetadata:{pre_tokens:9,post_tokens:2}});parent=uuid}else put({type:'event_msg',payload:{type:'item_completed',item:{type:'ContextCompaction',id:'k'}}});line('Shortened');return draw()}
 if(text==='/size'){line();line('Size '+process.stdout.columns+'x'+process.stdout.rows);return draw()}
 void reply(text)}
process.stdin.setRawMode?.(true);process.stdin.resume();process.stdin.setEncoding('utf8')
process.stdin.on('data',part=>{for(const c of part){if(c==='\\x03'){clearTimeout(timer);typed='';calm();draw()}else if(c==='\\x04'){if(!claude||armed)leave();armed=true}else if(c==='\\r')enter();else if(c==='\\x7f'){typed=typed.slice(0,-1);draw()}else if(c>=' '){typed+=c;out(c)}}})
line('\\x1b[1m'+(claude?'Claude Code':'Codex')+'\\x1b[0m  '+nodePath.basename(process.cwd()));line((args.includes('--resume')||args[0]==='resume')?'Going on where you were.':'A new conversation');line();calm();draw()
`
module.exports = { screen }

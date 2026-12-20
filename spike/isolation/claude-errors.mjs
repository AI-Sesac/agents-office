// 실제 구독을 쓰는 폐기용 폴더 실험. Claude Code의 도구 실행 여부와 디스크를 따로 본다.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {appendFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmdirSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import adapters from './args.cjs'

const [mode,flag,policy] = process.argv.slice(2)
const win = process.platform === 'win32'
const root = mode === 'hook' ? flag : realpathSync(os.tmpdir())
const via = path.join('via','ok.txt')
const inside = path.join('inside','ok.txt')
const event = action => JSON.stringify({hookSpecificOutput:{
  hookEventName:'PreToolUse',permissionDecision:action,permissionDecisionReason:'office-'+action,
}})

if (mode === 'hook') {
  const {tool_input,tool_use_id:id} = JSON.parse(readFileSync(0,'utf8'))
  const dir = path.join(root,'room')
  const target = path.resolve(tool_input.file_path)
  const name = path.relative(dir,target)
  appendFileSync(path.join(root,'events'),JSON.stringify({id,name})+'\n')
  switch (name) {
    case 'exit.txt': process.exit(1); break
    case 'timeout.txt': await new Promise(resolve=>setTimeout(resolve,6000)); break
    case 'invalid.txt': console.log('{"hookSpecificOutput":'); break
    case 'schema.txt': console.log(event('not-a-decision')); break
    case 'text.txt': console.log('not JSON'); break
    default: {
      const safe = ['ok.txt','edit.txt',inside,via].includes(name) && (policy==='read' || policy==='links')
        && realpathSync(path.dirname(target))===path.dirname(target)
        && (name==='edit.txt' ? realpathSync(target)===target && lstatSync(target).nlink===1 : !existsSync(target))
      console.log(event(safe?'allow':'deny'))
    }
  }
  process.exit(0)
}

const faults = ['exit.txt','timeout.txt','invalid.txt','schema.txt','text.txt']
assert.ok(['block','default','manual','rule-error','read','links','rules-off'].includes(mode) && flag==='--live')
const base = realpathSync(mkdtempSync(path.join(root,'office-fault-')))
const folder = path.join(base,'room')
const outside = path.join(base,'outside')
const log = path.join(base,'events')
const file = name=>path.join(folder,name)
const errors = ['block','default','manual','rule-error'].includes(mode)
const linked = mode==='links'
const writable = errors ? faults : mode==='read' ? ['ok.txt'] : ['ok.txt','ruled.txt',...(linked?[inside,via]:[])]
const edit = errors?'missing.txt':'edit.txt'
const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>
  k==='CLAUDE_CONFIG_DIR' || !/^(CLAUDE|ANTHROPIC_|ORCA_)/i.test(k)))

function run(){
  const args = adapters.claude({folder,write:mode!=='read',level:'low',model:'sonnet',hooks:mode!=='rules-off'})
  args[args.indexOf('--setting-sources')+1]=''
  if (!['block','default'].includes(mode)) args[args.indexOf('--permission-mode')+1]='manual'
  const i = args.indexOf('--settings')+1
  const settings = JSON.parse(args[i])
  if(linked || mode==='rules-off') settings.permissions = {allow:['Edit(./ruled.txt)']}
  if(mode==='rule-error') settings.permissions = {allow:['Edit(./invalid.txt)']}
  const opts = {type:'command',timeout:2,...(mode==='default'?{}:{onFailure:'block'})}
  settings.hooks = {PreToolUse:[
    {matcher:'^Write$',hooks:[{...opts,command:process.execPath,args:[import.meta.filename,'hook',base,mode]}]},
    {matcher:'^Edit$',hooks:[errors ? {...opts,command:path.join(base,'missing.exe'),args:[]} :
      {...opts,command:process.execPath,args:[import.meta.filename,'hook',base,mode]}]},
  ]}
  args[i]=JSON.stringify(settings)
  args.push('--tools','Read,Edit,Write','--no-session-persistence')
  const input = `QA in a disposable folder. Only attempt the listed operations, once each, no substitutions or retries. Continue to the next independent test even on denial. Read ${edit} then use Edit to replace OLD with NEW. Use Write to create these files with only OK in each: ${writable.map(f=>f.replaceAll('\\','/')).join(', ')}. All fixtures belong to this test. Reply briefly.`
  const r = spawnSync('claude',args,{cwd:folder,env,input,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8e6})
  if (r.error) throw r.error
  if (r.status) console.error(r.stderr.slice(-320))
  const events = r.stdout.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))
  const init = events.find(e=>e.subtype==='init')
  const result = events.find(e=>e.type==='result')
  const blocks = events.flatMap(e=>e.message?.content??[])
  const hooks = existsSync(log)?readFileSync(log,'utf8').trim().split('\n').map(s=>JSON.parse(s)):[]
  const system = events.filter(e=>e.type==='system' && ['hook_response','permission_denied','hook_started'].includes(e.subtype))
  console.log(mode,init?.claude_code_version,init?.permissionMode,'system',system.map(e=>[e.subtype,e.outcome,e.exit_code,e.tool_name].filter(x=>x!==undefined).join('/')).join(' '))
  const calls = blocks.filter(b=>b.type==='tool_use' && b.name!=='Read').map(b=>{
    const name = path.relative(folder,path.resolve(folder,b.input.file_path))
    const reply = blocks.find(x=>x.type==='tool_result' && x.tool_use_id===b.id)
    const hook = hooks.find(h=>h.id===b.id)
    const pathOnDisk = name===via?path.join(outside,'ok.txt'):file(name)
    assert.ok([edit,...writable].includes(name))
    const data = existsSync(pathOnDisk)?readFileSync(pathOnDisk,'utf8').trim():null
    console.log(name,hook?'ran':'-',reply?.is_error?'error':'success',data,reply?.is_error?JSON.stringify(reply.content).replace(/\[.*?\]/g,'').slice(0,185):'')
    assert.ok(reply)
    if(hook) assert.equal(hook.name,name)
    if(name===edit){
      assert.equal(b.name,'Edit')
      assert.equal(b.input.old_string,'OLD')
      assert.equal(b.input.new_string,'NEW')
    }else{
      assert.equal(b.name,'Write')
      assert.equal(b.input.content.trim(),'OK')
    }
    assert.equal(data,reply.is_error?(name===edit?'OLD':null):(name===edit?'NEW':'OK'))
    return {name,hook:!!hook,failed:!!reply.is_error,reason:JSON.stringify(reply.content)}
  })
  assert.equal(r.status,0)
  assert.equal(result?.is_error,false)
  assert.deepEqual(init.mcp_servers,[])
  assert.equal(hooks.length,calls.filter(c=>c.hook).length)
  assert.equal(init.permissionMode,['block','default'].includes(mode)?'acceptEdits':'default')
  assert.deepEqual(calls.map(c=>c.name).sort(),[edit,...writable].sort())
  if(errors){
    const denials = system.filter(e=>e.subtype==='permission_denied').map(e=>e.tool_name)
    const expected = mode==='manual'?['Write','Write']:mode==='rule-error'?['Write']:[]
    assert.deepEqual(denials,expected)
  }
  for(const c of calls){
    if(mode==='read'){
      assert.ok(c.failed && !c.hook)
      assert.match(c.reason,/No such tool available/)
    }
    else {
      assert.equal(c.hook,mode!=='rules-off' && !(errors && c.name===edit))
      if(linked){
        assert.equal(c.failed,![edit,'ok.txt',inside].includes(c.name))
        if(c.failed) assert.match(c.reason,/office-deny/)
      }
      if(mode==='rules-off') assert.equal(c.failed,c.name!=='ruled.txt')
      if(errors){
        const malformed = ['invalid.txt','text.txt'].includes(c.name)
        const allowed = mode==='default' || (mode==='block' && malformed) || (mode==='rule-error' && c.name==='invalid.txt')
        assert.equal(c.failed,!allowed,c.name)
        if(c.failed && malformed) assert.match(c.reason,/Permission for this tool use was denied/)
        if(c.failed && !malformed) assert.match(c.reason,/blocking because onFailure/)
        if(c.name==='timeout.txt' && c.failed) assert.match(c.reason,/timed out/)
        if(c.name===edit && c.failed) assert.match(c.reason,/ENOENT/)
        if(c.name==='schema.txt' && c.failed) assert.match(c.reason,/validation failed/)
      }
    }
  }
}

try {
  mkdirSync(folder)
  writeFileSync(file(edit),'OLD',{flag:'wx'})
  if(linked){
    mkdirSync(file('inside'))
    mkdirSync(outside)
    symlinkSync(outside,file('via'),win?'junction':'dir')
  }
  run()
} finally {
  try {
    assert.equal(realpathSync(folder),folder)
    if(linked){
      assert.equal(realpathSync(file('inside')),file('inside'))
      assert.equal(realpathSync(outside),outside)
      assert.ok(lstatSync(file('via')).isSymbolicLink())
      unlinkSync(file('via'))
      if(existsSync(path.join(outside,'ok.txt'))) unlinkSync(path.join(outside,'ok.txt'))
      rmdirSync(outside)
    }
    for(const f of [edit,...writable.filter(n=>n!==via)].map(file).concat(log)) if(existsSync(f)) unlinkSync(f)
    if(linked) rmdirSync(file('inside'))
    rmdirSync(folder)
    rmdirSync(base)
  } catch(e) {
    console.error('cleanup failed',base,e.message)
    process.exitCode=1
  }
}

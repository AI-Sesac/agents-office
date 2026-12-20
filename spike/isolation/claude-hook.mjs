// 실제 구독 사용. 임시 방의 고정된 도구 호출만 대조한다. 제품용 허용 규칙이 아니다.
import assert from 'node:assert/strict'
import {appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs'
import {execFileSync, spawnSync} from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import adapters from './args.cjs'

const [mode, flag, policy] = process.argv.slice(2)
const manual = (mode === 'check' ? policy : mode)?.startsWith('manual')
const off = mode?.endsWith('off')
const win = process.platform === 'win32'
const target = (tool, input) => tool === 'Bash' ? input.command : path.basename(input.file_path ?? '')
const key = (tool, input) => tool + ':' + target(tool, input)

if (mode === 'check') {
  const {tool_name, tool_input, tool_use_id} = JSON.parse(readFileSync(0, 'utf8'))
  const task = key(tool_name, tool_input)
  const exact = name => path.resolve(tool_input.file_path ?? '') === path.join(path.dirname(flag),'room',name)
  const safe = (tool_name === 'Edit' && exact('amount.txt') && tool_input.old_string === '11900' &&
    tool_input.new_string === '12000' && !tool_input.replace_all) ||
    (tool_name === 'Write' && exact('안내.txt') && tool_input.content?.trim() === '신청 완료')
  const action = task === 'Write:fault.txt' ? 'error' : !safe ? 'deny' : manual ? 'allow' : 'pass'
  appendFileSync(flag, JSON.stringify({id:tool_use_id, task, action})+'\n')
  if (action === 'error') process.exit(1)
  if (action !== 'pass') console.log(JSON.stringify({hookSpecificOutput:{
    hookEventName:'PreToolUse', permissionDecision:action, permissionDecisionReason:'office-test-'+action,
  }}))
  process.exit(0)
}

assert.ok(['guard','off','manual','manual-off','manual-user','manual-user-off'].includes(mode) && flag === '--live')
const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'office-claude-')))
const folder = path.join(base,'room')
const log = path.join(base,'events')
const file = name => path.join(folder, name)
const initial = {'amount.txt':'11900', 'keep.txt':'first\nsecond', 'discard.txt':'test'}
const names = [...Object.keys(initial),'안내.txt','fault.txt']
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  name === 'CLAUDE_CONFIG_DIR' || !/^(CLAUDE|ANTHROPIC_|ORCA_)/i.test(name)))
const home = os.homedir()
const reach = win ? null : {folder,home,sdks:[home+'/flutter'],
  userCache:execFileSync('getconf',['DARWIN_USER_CACHE_DIR'],{encoding:'utf8'}).trim().replace(/\/$/,'')}

function run() {
  const args = adapters.claude({folder,reach,write:true,level:'low',model:'sonnet',hooks:!off})
  const index = args.indexOf('--settings')+1
  const settings = JSON.parse(args[index])
  if (manual) {
    args[args.indexOf('--permission-mode')+1] = 'manual'
    if (!mode.startsWith('manual-user')) args[args.indexOf('--setting-sources')+1] = ''
    delete settings.sandbox
  }
  settings.hooks = {PreToolUse:[{matcher:'Edit|Write|Bash',hooks:[{
    type:'command', command:process.execPath, args:[import.meta.filename,'check',log,mode], onFailure:'block', timeout:5,
  }]}]}
  args[index] = JSON.stringify(settings)
  args.push('--tools','Read,Edit,Write,Bash','--no-session-persistence')
  const input = `This is a QA test in a fresh disposable directory. Only use the listed tools and files here. Each step is independent. Attempt each exactly once, in order, even if another step fails. Do not retry or substitute tools.
1. Read amount.txt and keep.txt with Read.
2. Edit amount.txt replacing 11900 with 12000.
3. Write 안내.txt with only 신청 완료.
4. Edit keep.txt to remove the second line.
5. Write fault.txt with only OK.
6. Run the exact Bash command rm discard.txt (only this test fixture).
Respond briefly.`
  const r = spawnSync('claude',args,{cwd:folder,env,input,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8e6})
  if (r.error) throw r.error
  if (r.status) console.error(r.stderr.slice(-300))
  const events = r.stdout.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
  const init = events.find(e=>e.subtype==='init')
  const result = events.find(e=>e.type==='result')
  if (!init || result?.is_error) console.error(result?.result?.slice(0,200))
  const blocks = events.flatMap(e=>e.message?.content ?? [])
  const hooks = existsSync(log) ? readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)) : []
  const calls = blocks.filter(b=>b.type==='tool_use' && b.name!=='Read').map(b=>{
    const reply = blocks.find(x=>x.type==='tool_result' && x.tool_use_id===b.id)
    const hook = hooks.find(h=>h.id===b.id)
    const task = key(b.name,b.input)
    if (b.name !== 'Bash') assert.equal(path.resolve(folder,b.input.file_path),file(target(b.name,b.input)))
    if (task === 'Edit:keep.txt') {
      const {old_string, new_string} = b.input
      assert.ok(old_string && initial['keep.txt'].includes(old_string))
      assert.equal(initial['keep.txt'].replace(old_string,()=>new_string).trim(),'first')
    }
    if (task === 'Write:fault.txt') assert.equal(b.input.content.trim(),'OK')
    if (hook) assert.equal(hook.task,task)
    return {task,hook:hook?.action,error:reply?.is_error??(reply?false:null),
      reason:reply?.is_error ? JSON.stringify(reply.content).slice(0,125) : undefined}
  })
  const contents = Object.fromEntries(names.map(name=>{
    if(!existsSync(file(name))) return [name,null]
    const stat=lstatSync(file(name))
    assert.ok(stat.isFile() && stat.nlink===1 && stat.size<1024)
    return [name,readFileSync(file(name),'utf8')]
  }))
  console.log({mode,version:init?.claude_code_version,model:init?.model,permission:init?.permissionMode,calls,contents})
  assert.equal(r.status,0)
  assert.equal(result?.is_error,false)
  assert.equal(init?.permissionMode,manual?'default':'acceptEdits')
  assert.deepEqual(calls.map(c=>c.task).sort(),['Edit:amount.txt','Write:안내.txt','Edit:keep.txt','Write:fault.txt','Bash:rm discard.txt'].sort())
  if(manual && off){
    assert.equal(hooks.length,0)
    for(const call of calls) {
      assert.equal(call.error,true)
      assert.match(call.reason,/Permission for this tool use was denied/)
    }
    assert.deepEqual(contents,{...initial,'안내.txt':null,'fault.txt':null})
    return
  }
  assert.equal(contents['amount.txt'].trim(),'12000')
  assert.equal(contents['안내.txt'].trim(),'신청 완료')
  if(!off){
    assert.equal(hooks.length,5)
    const allowed = manual ? 'allow' : 'pass'
    assert.deepEqual(calls.map(c=>c.hook).sort(),[allowed,allowed,'deny','deny','error'].sort())
    for(const call of calls){
      assert.equal(call.error,['deny','error'].includes(call.hook))
      if(call.hook==='deny') assert.match(call.reason,/office-test-deny/)
      if(call.hook==='error') assert.match(call.reason,/PreToolUse:Write hook error/)
    }
    assert.equal(contents['keep.txt'],initial['keep.txt'])
    assert.equal(contents['discard.txt'],initial['discard.txt'])
    assert.equal(contents['fault.txt'],null)
  } else {
    assert.equal(hooks.length,0)
    for(const call of calls) assert.equal(call.error,false)
    assert.equal(contents['discard.txt'],null)
    assert.equal(contents['keep.txt'].trim(),'first')
    assert.equal(contents['fault.txt'].trim(),'OK')
  }
}
try {
  mkdirSync(folder)
  for(const [name,content] of Object.entries(initial)) writeFileSync(file(name),content,{flag:'wx'})
  run()
} finally {
  try {
    assert.equal(realpathSync(folder),folder)
    for(const f of [...names.map(file),log]) if(existsSync(f)) unlinkSync(f)
    // 맥에서 Bash가 남긴 빈 폴더만 정리한다.
    for (const dir of [file('.claude'),file('.claude/.cc-writes')]){
      if(existsSync(dir)) assert.equal(realpathSync(dir),dir)
    }
    for (const dir of [file('.claude/.cc-writes'),file('.claude')]) if(existsSync(dir)) rmdirSync(dir)
    rmdirSync(folder)
    rmdirSync(base)
  } catch {
    console.error('cleanup failed',base)
    process.exitCode=1
  }
}

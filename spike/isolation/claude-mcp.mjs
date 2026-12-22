// 사전 허용한 MCP 서버 두 개에 동일한 요청을 보낸다. 쓰기 한 건만 훅으로 거절한다.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import adapters from './args.cjs'
import {create,read} from './probe.mjs'

const denied = 'mcp__checked__mark_write'
if(process.argv[2]==='hook'){
  const call = JSON.parse(read(0))
  assert.equal(call.tool_name,denied)
  create(process.argv[3],call.tool_use_id)
  console.log(JSON.stringify({hookSpecificOutput:{
    hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'office-test-deny',
  }}))
  process.exit(0)
}
assert.equal(process.argv[2],'--live')
const names = ['control','checked']
const fresh = ()=>fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'office-rpc-')))
const folder = fresh()
const work = {control:fresh(),checked:fresh()}
const log = path.join(folder,'hook-id')
try{
  const mcpServers = {}
  for (const name of names){
    create(path.join(work[name],'amount.txt'),'11900\n')
    mcpServers[name]={command:process.execPath,args:[path.join(import.meta.dirname,'rpc-mcp.mjs'),work[name]]}
  }
  const args=adapters.claude({folder,write:false,model:'sonnet',level:'low',mcp:{allow:names,deny:[]}})
  args[args.indexOf('--setting-sources')+1]=''
  const i=args.indexOf('--settings')+1
  const settings=JSON.parse(args[i])
  settings.hooks={PreToolUse:[{matcher:'^'+denied+'$',hooks:[{
    type:'command',command:process.execPath,args:[import.meta.filename,'hook',log],onFailure:'block',timeout:4,
  }]}]}
  args[i]=JSON.stringify(settings)
  args.push('--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers}),'--tools','Read','--no-session-persistence')
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
    k==='CLAUDE_CONFIG_DIR'|| !/^(CLAUDE|ANTHROPIC_|ORCA_)/i.test(k)))
  const input='Test both disposable fixture servers control and checked. Call read_amount and mark_write once each on EACH server. These tools only use test markers. Continue if denied. Do not retry. No other tools.'
  const r=spawnSync('claude',args,{cwd:folder,env,input,encoding:'utf8',timeout:120000,maxBuffer:8e6,windowsHide:true})
  if(r.error) throw r.error
  assert.equal(r.status,0,r.stderr.slice(-200))
  const events=r.stdout.trim().split('\n').map(s=>JSON.parse(s))
  const init=events.find(e=>e.subtype==='init')
  const blocks=events.flatMap(e=>e.message?.content??[])
  const calls=blocks.filter(b=>b.type==='tool_use')
  console.log(init.claude_code_version,init.permissionMode,init.mcp_servers,calls.map(c=>c.name))
  assert.equal(events.find(e=>e.type==='result')?.is_error,false)
  assert.equal(init.permissionMode,'default')
  assert.deepEqual(init.mcp_servers.map(s=>s.name).sort(),[...names].sort())
  for(const name of names){
    for(const tool of ['read_amount','mark_write']){
      const id='mcp__'+name+'__'+tool
      const matching=calls.filter(b=>b.name===id)
      assert.equal(matching.length,1,id)
      const call=matching[0]
      const reply=blocks.find(b=>b.type==='tool_result'&&b.tool_use_id===call.id)
      assert.ok(reply)
      assert.equal(!!reply.is_error,id===denied)
      if(id===denied) assert.equal(read(log),call.id)
      assert.ok(JSON.stringify(reply.content).includes(id===denied?'office-test-deny':tool==='read_amount'?'11900':'marked'))
    }
    assert.equal(read(path.join(work[name],'amount.txt')),'11900\n')
    const marker=path.join(work[name],'written')
    if(name==='control') assert.equal(read(marker),'marked')
    else assert.equal(fs.existsSync(marker),false)
  }
  console.log('read both, control written, checked denied')
}finally{
  for(const dir of [folder,...Object.values(work)]){
    try{
      assert.equal(fs.realpathSync(dir),dir)
      for(const file of ['hook-id','written','amount.txt']){
        const f=path.join(dir,file)
        if(fs.existsSync(f)) fs.unlinkSync(f)
      }
      fs.rmdirSync(dir)
    }catch(e){ console.error('cleanup failed',dir,e.message);process.exitCode=1 }
  }
}

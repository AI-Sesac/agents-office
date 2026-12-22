// 오피스가 고정한 시험 MCP 서버만 실행한다. 별도 폴더는 OS 격리가 아니다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export function tool(permission,request,amount,log){
  assert.deepEqual(request,{tool:permission})
  assert.ok(['sum','mark_write'].includes(permission))
  assert.match(amount,/^\d{1,10}(\n\d{1,10}){0,99}$/)
  const work=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'office-rpc-')))
  const input=path.join(work,'amount.txt'), output=path.join(work,'written')
  try{
    fs.writeFileSync(input,amount,{flag:'wx'})
    const messages=[
      {id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'office',version:'1'}}},
      {method:'notifications/initialized'},
      {id:2,method:'tools/list'},
      {id:3,method:'tools/call',params:{name:permission,arguments:{}}},
    ]
    log(permission)
    const r=spawnSync(process.execPath,[path.join(import.meta.dirname,'rpc-mcp.mjs'),work,'--numbers'],{
      cwd:work,input:messages.map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n',
      env:{SystemRoot:process.env.SystemRoot},timeout:10000,maxBuffer:65536,windowsHide:true,encoding:'utf8',
    })
    if(r.error) throw r.error
    assert.equal(r.status,0,r.stderr.slice(-200))
    const replies=r.stdout.trim().split('\n').map(s=>JSON.parse(s))
    assert.deepEqual(replies.map(m=>m.id),[1,2,3])
    assert.equal(replies[0].result.serverInfo.name,'office_fixture')
    assert.ok(replies[1].result.tools.some(t=>t.name===permission))
    const result=replies[2].result
    assert.ok(!result.isError)
    const value=result.content[0].text
    if(permission==='sum'){
      assert.match(value,/^\d{1,12}$/)
      assert.ok(!fs.existsSync(output))
    }else{
      assert.equal(fs.readFileSync(output,'utf8'),'marked')
    }
    return value
  }finally{
    assert.equal(fs.realpathSync(work),work)
    for(const f of [input,output]) if(fs.existsSync(f)) fs.unlinkSync(f)
    fs.rmdirSync(work)
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const calls=[]
  const run=(allowed,r)=>tool(allowed,r,'11000\n900',t=>calls.push(t))
  assert.throws(()=>run('sum',{tool:'mark_write'}))
  assert.throws(()=>run('sum',{tool:'sum',path:'outside'}))
  assert.throws(()=>run('shell',{tool:'shell'}))
  assert.equal(run('sum',{tool:'sum'}),'11900')
  assert.equal(run('mark_write',{tool:'mark_write'}),'marked')
  assert.deepEqual(calls,['sum','mark_write'])
  console.log('3 denied before launch, real sum and staged write passed')
}

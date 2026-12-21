// 임시 팀 방에서 CLI 호출 전후에만 실행한다. 모델에겐 문서 수정 권한을 주지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {prepareTeam} from './document-team.mjs'

const base=fs.realpathSync(import.meta.dirname)
const room=process.cwd()
assert.match(path.basename(base),/^office-broker\.[a-zA-Z0-9]{8}$/)
assert.equal(path.dirname(base),process.platform==='darwin'?'/private/tmp':fs.realpathSync(os.tmpdir()))
assert.ok(fs.existsSync(path.join(base,'mixed.flag')))
assert.equal(fs.realpathSync(room),room)
assert.equal(path.dirname(room),path.join(base,'trial','data','rooms'))
const audit=path.join(base,'audit')
process.on('uncaughtExceptionMonitor',error=>fs.appendFileSync(path.join(base,'failure'),error.stack+'\n'))
const {role,ai,model,resume,input,reply}=JSON.parse(fs.readFileSync(0,'utf8'))
assert.equal(ai,({lead:'claude',build:'codex',review:'gemini'})[role])
if(!reply) fs.appendFileSync(audit,JSON.stringify({attempt:true,role,ai,model})+'\n')
const {prompt,state,finish}=prepareTeam(room,input,role,resume,audit)
if(!reply){
  console.log(JSON.stringify({prompt,state}))
}else{
  assert.equal(reply.state,state,'changed while waiting for AI')
  assert.ok(typeof reply.session==='string' && reply.session.length>0)
  if(resume) assert.equal(reply.session,resume)
  const text=finish(reply.session,JSON.parse(reply.raw),ai,model)
  console.log(JSON.stringify({text}))
}

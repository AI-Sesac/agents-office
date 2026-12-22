import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {start,keepCurrent,recover} from './document-batch.mjs'
import {DatabaseSync} from 'node:sqlite'
import {scope,saveGroup,prepareTeam} from './document-team.mjs'

const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'office-team-')))
const request='초대장.txt, 일정표.txt, 준비물.txt의 시작 시간을 오후 4시로 바꿔 줘.'
const permission=scope(request)
const {names}=permission
const doc=(i,h)=>names[i]+'에서 안내하는 출발 시각은 오후 '+h+'시입니다.'
function setup(){
  const room=fs.mkdtempSync(path.join(base,'room-'))
  const file=i=>path.join(room,names[i])
  for(const i of names.keys()) fs.writeFileSync(file(i),doc(i,2),{flag:'wx'})
  const check=hours=>assert.deepEqual(names.map((_,i)=>fs.readFileSync(file(i),'utf8')),hours.map((h,i)=>doc(i,h)))
  return {room,file,check,grant:start(room,names)}
}
try{
  {
    const room=path.join(base,'rooms','mixed')
    fs.mkdirSync(room,{recursive:true})
    for(const [i,name] of names.entries()) fs.writeFileSync(path.join(room,name),doc(i,2))
    const audit=path.join(base,'audit')
    fs.writeFileSync(audit,'{"attempt":true}\n')
    const db=new DatabaseSync(path.join(base,'office.db'))
    try{
      db.exec('CREATE TABLE rooms(id,mode,folder); CREATE TABLE messages(id,room_id,seq,author,body,reply_to); CREATE TABLE attachments(message_id)')
      db.prepare("INSERT INTO rooms VALUES(1,'team',?)").run(room)
      db.prepare("INSERT INTO messages VALUES('first',1,1,'user',?,NULL)").run(request)
    }finally{db.close()}
    const lead=()=>prepareTeam(room,request,'lead',null,audit)
    const old=lead()
    assert.equal(old.state,lead().state)
    fs.writeFileSync(path.join(room,names[0]),doc(0,6))
    assert.notEqual(old.state,lead().state)
    assert.throws(()=>old.finish('lead1',permission),/changed during role/)
    lead().finish('lead1',permission)
    const build=()=>prepareTeam(room,'[팀장의 지시] '+request,'build',null,audit)
    assert.throws(()=>build().finish('build1',{names,hour:3},'codex'),assert.AssertionError)
    fs.writeFileSync(path.join(room,names[1]),doc(1,7))
    assert.throws(build,/changed between roles/)
    assert.deepEqual(names.map(n=>fs.readFileSync(path.join(room,n),'utf8')),[doc(0,6),doc(1,7),doc(2,2)])
  }
  const held=scope(request.replace('시작 시간을 오후 4시로 바꿔','지금 내용을 그대로 유지해'))
  assert.deepEqual(held,{names,hour:null})
  assert.throws(()=>scope(request+' 취소'))
  assert.throws(()=>scope(request.replace('준비물','초대장')))
  {
    const {room,file}=setup()
    const prefix='접수는 오후 2시 30분, 소요 시간은 오후 2시간. '
    fs.writeFileSync(file(0),prefix+doc(0,2))
    assert.equal(saveGroup(start(room,names),permission,permission).status,'applied')
    assert.equal(fs.readFileSync(file(0),'utf8'),prefix+doc(0,4))
    fs.writeFileSync(file(1),doc(1,2))
    assert.throws(()=>saveGroup(start(room,names),permission,permission),/partial/)
    assert.equal(fs.readFileSync(file(1),'utf8'),doc(1,2))
  }
  {
    const {grant,file}=setup()
    // 다른 편집기가 같은 내용으로 교체했다면 복구 여부를 단정할 수 없다.
    assert.throws(()=>saveGroup(grant,permission,permission,point=>{
      if(point==='written2'){
        fs.writeFileSync(file(0)+'.tmp',doc(0,4),{flag:'wx'})
        fs.renameSync(file(0)+'.tmp',file(0))
      }
    }),/incomplete rollback/)
  }
  for(const bad of [{names,hour:8},{names:names.slice(1),hour:4},{...permission,run:'delete'}]){
    const {room,grant,check}=setup()
    assert.throws(()=>saveGroup(grant,bad,permission),assert.AssertionError)
    check([2,2,2])
    assert.equal(recover(room),'clean')
  }
  for(let mask=1;mask<8;mask++){
    const {room,file,grant,check}=setup()
    const result=saveGroup(grant,permission,permission,point=>{
      if(point!=='written2') return
      check([4,4,4])
      for(const i of names.keys()) if(mask & 1<<i){
        const user=doc(i,i+5)
        if(i===1){
          fs.writeFileSync(file(i)+'.tmp',user,{flag:'wx'})
          fs.renameSync(file(i)+'.tmp',file(i))
        }else fs.writeFileSync(file(i),user)
      }
    })
    assert.equal(result.status,'conflict')
    const users=names.map((_,i)=>mask & 1<<i?i+5:2)
    check(users)
    for(let i=0;i<2;i++){
      assert.equal(recover(room),'conflict')
      check(users)
    }
    assert.throws(()=>start(room,names),assert.AssertionError)
    assert.throws(()=>keepCurrent(room,names.slice(1)),/wrong conflict group/)
    check(users)
    const archive=keepCurrent(room,held.names)
    check(users)
    const record=JSON.parse(fs.readFileSync(path.join(archive,'record'),'utf8'))
    for(const [i,f] of record.files.entries()){
      assert.equal(f.before.body,doc(i,2))
      assert.equal(f.after.body,doc(i,4))
      if(mask & 1<<i) assert.equal(fs.readFileSync(path.join(archive,'old'+i),'utf8'),doc(i,2))
    }
    assert.equal(recover(room),'clean')
    assert.equal(saveGroup(start(room,names),permission,permission).status,'applied')
    check([4,4,4])
  }
  console.log('all 7 conflict groups preserved, unmodified files restored, stale group rejected, subsequent updates verified')
}finally{
  assert.equal(fs.realpathSync(base),base)
  fs.rmSync(base,{recursive:true,maxRetries:2})
}

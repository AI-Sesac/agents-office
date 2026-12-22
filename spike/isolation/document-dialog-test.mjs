import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {start,keepCurrent,recover} from './document-batch.mjs'
import {commit,target} from './document-dialog.mjs'

const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'office-dialog-')))
const original='이번 주 독서 모임입니다.\n오후 2시에 시작합니다.\n준비물은 필기구입니다.'
const user=original.replace('2시','6시')
const title='독서 모임',name=title+'.txt'
const request='독서 모임 시간 좀 오후 4시로 늦춰 주시겠어요?'
const proposal={kind:'edit',old:'오후 2시',next:'오후 4시'}
function setup(){
  const room=fs.mkdtempSync(path.join(base,'room-'))
  const file=path.join(room,name)
  const write=body=>fs.writeFileSync(file,body)
  write(original)
  return {room,file,write,read:()=>fs.readFileSync(file,'utf8'),grant:start(room,[name])}
}
try{
  for(const point of ['checked0','moved0','linked0','written0']){
    const {room,write,read,grant}=setup()
    const result=commit(grant,request,proposal,p=>{if(p===point) write(user)})
    assert.equal(result.status,'pending',point)
    assert.equal(recover(room),'conflict')
    assert.equal(read(),user)
    const archive=keepCurrent(room)
    assert.equal(read(),user)
    const backup=path.join(archive,point==='checked0'?'original0':'old0')
    assert.equal(fs.readFileSync(backup,'utf8'),original)
    assert.equal(recover(room),'clean')
    const next=commit(start(room,[name]),request,{...proposal,old:'오후 6시'})
    assert.equal(next.status,'edited')
    assert.equal(read(),original.replace('2시','4시'))
  }
  {
    const {room,write,read,grant}=setup()
    const changed='수정한 첫 줄입니다.\n'+original
    write(changed)
    assert.equal(commit(grant,request,proposal).status,'merged')
    assert.equal(read(),changed.replace('2시','4시'))
    assert.equal(target(room,request,null),name)
    assert.equal(target(room,'아까 그거',name),name)
    assert.equal(target(room,'낭독서 모임은?',null),null)
    fs.writeFileSync(path.join(room,title+'.md'),'다른 문서')
    assert.equal(target(room,request,name),null)
    assert.equal(target(room,'방금 거기',name),null)
  }
  {
    const {file,grant,read}=setup()
    fs.writeFileSync(file+'.new',user)
    fs.renameSync(file+'.new',file)
    assert.equal(commit(grant,request,proposal).status,'conflict')
    assert.equal(read(),user)
  }
  {
    const {file,grant,room,write}=setup()
    commit(grant,request,proposal,p=>{if(p==='written0') write(user)})
    fs.unlinkSync(file)
    assert.throws(()=>keepCurrent(room),/not a restored edit/)
    assert.ok(fs.existsSync(room+'.pending'))
  }
  const {grant,read}=setup()
  for(const text of ['안 바꿔 줘','바꿔도 될까?','바꿔 줘. 취소','바꿔 달라는 예시야','늦춰 주지 마','바꿔 줘. 아니, 그대로 둬','바꿔 줘. 오후 5시도 괜찮아']){
    assert.equal(commit(grant,'독서 모임 오후 4시로 '+text,proposal).status,'held')
  }
  for(const bad of [{next:'오후 9시'},{old:'2시'},{extra:'another'},{kind:'delete'}]){
    assert.equal(commit(grant,request,{...proposal,...bad}).status,'held')
  }
  assert.equal(read(),original)
  console.log('4 write conflicts resolved with follow-up, line insertion, replacement save, missing file, ambiguous targets and 11 rejected edits passed')
}finally{
  assert.equal(fs.realpathSync(base),base)
  fs.rmSync(base,{recursive:true,maxRetries:2})
}

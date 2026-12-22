import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {start,apply,recover,undo} from './document-batch.mjs'

const temp=fs.realpathSync(os.tmpdir())
const [action,at]=process.argv.slice(2)
const base=action?process.cwd():fs.realpathSync(fs.mkdtempSync(path.join(temp,'office-doc-')))
assert.equal(path.dirname(base),temp)
assert.match(path.basename(base),/^office-doc-[\w-]{6}$/)
const room=path.join(base,'room')
const name='meeting.txt', second='index.md', fresh='memo.txt'
const first='모임은 12월 29일 오후 2시에 열립니다.', next=first.replace('2시','4시')
const index='기존 파일 목록을 여기에 적습니다.'
const f=n=>path.join(room,n)
const write=(n,b)=>fs.writeFileSync(f(n),b)
const read=n=>fs.readFileSync(f(n),'utf8')
const doc=(name,body)=>({name,body})
const changes=[doc(name,next),doc(fresh,'준비물 목록'),doc(second,index+'\n준비물')]
function publish(step,files=changes){
  const g=start(room,[name,second],1)
  return apply(g,{id:g.id,files},step)
}
function kill(point){
  if(point===at){
    fs.writeSync(1,'hit '+point)
    process.kill(process.pid,'SIGKILL')
  }
}
function child(op,point='none'){
  const r=spawnSync(process.execPath,[import.meta.filename,op,point],{cwd:base,encoding:'utf8',timeout:15000})
  assert.ifError(r.error)
  if(point!=='none'){
    assert.equal(r.stdout,'hit '+point,r.stderr)
    assert.ok(r.signal==='SIGKILL'||(process.platform==='win32' && r.status!==0))
  }else assert.equal(r.status,0,r.stderr)
  return r.stdout.trim()
}
function original(){
  assert.equal(read(name),first)
  assert.equal(read(second),index)
  assert.equal(fs.existsSync(f(fresh)),false)
}
function reset(){
  assert.equal(fs.realpathSync(base),base)
  for(const n of fs.readdirSync(base)){
    assert.ok(n==='room'||n.startsWith('room.pending')||n==='outside')
    fs.rmSync(path.join(base,n),{recursive:true,maxRetries:2})
  }
  fs.mkdirSync(room)
  write(name,first)
  write(second,index)
}
if(action==='crash') publish(kill)
else if(action==='recover') console.log(recover(room,kill))
else if(!action) {
  reset()
  for(const point of ['prepared','checked0','moved0','linked0','written0','linked1','written1','moved2','linked2','written2']){
    child('crash',point)
    assert.ok(fs.existsSync(room+'.pending'))
    if(point==='written0') assert.equal(read(name),next)
    assert.match(child('recover'),/\.(unapplied|restored)\./)
    original()
    assert.equal(child('recover'),'clean')
    original()
    reset()
  }
  for(const point of ['saved2','saved1','saved0','restored2','restored0']){
    child('crash','written2')
    child('recover',point)
    assert.match(child('recover'),/\.restored\./)
    original()
    reset()
  }
  console.log('10 interrupted writes + 5 interrupted recoveries passed')
  const link=fs.linkSync
  try{
    fs.linkSync=()=>{throw Error('no hard links')}
    assert.throws(()=>publish(),/no hard links/)
    original()
  }finally{fs.linkSync=link}
  assert.throws(()=>publish(point=>{if(point==='written1') throw Error('injected write error')}),/injected/)
  original()
  const archived=publish()
  assert.equal(read(fresh),'준비물 목록')
  assert.equal(read(name),next)
  assert.equal(read(second),index+'\n준비물')
  assert.throws(()=>undo(room,archived),/approval/)
  assert.equal(read(fresh),'준비물 목록')
  assert.match(undo(room,archived,true),/\.restored\./)
  original()
  reset()
  const done=publish()
  write(name,'직접 고친 사용자 글')
  assert.throws(()=>undo(room,done,true),/undo conflict/)
  assert.equal(read(name),'직접 고친 사용자 글')
  assert.equal(read(fresh),'준비물 목록')
  console.log('write error rollback, undo approval and undo conflict passed')
  for(const point of ['prepared','checked0','moved0','written0']){
    reset()
    const user=first.replace('2시','8시')
    assert.throws(()=>publish(p=>{if(p===point) write(name,user)}),
      {prepared:/input conflict/,checked0:/changed during swap/,moved0:/EEXIST/,written0:/output conflict/}[point])
    assert.equal(read(name),user)
    assert.equal(read(second),index)
    assert.ok(!fs.existsSync(f(fresh)))
    if(point!=='prepared') assert.equal(child('recover'),'conflict')
    assert.equal(read(name),user)
  }
  reset()
  child('crash','written2')
  write(fresh,'다른 앱이 고친 글')
  assert.equal(child('recover'),'conflict')
  assert.equal(read(fresh),'다른 앱이 고친 글')
  assert.equal(read(name),first)
  assert.equal(read(second),index)
  assert.throws(()=>start(room,[name]))
  assert.equal(child('recover'),'conflict')
  assert.equal(read(fresh),'다른 앱이 고친 글')
  reset()
  assert.throws(()=>publish(p=>{if(p==='checked1') write(fresh,'새 사용자 파일')}),/EEXIST/)
  assert.equal(read(fresh),'새 사용자 파일')
  assert.equal(read(name),first)
  for(const action of ['delete','rename','replace','encoding','large']){
    reset()
    child('crash','written1')
    const alt=path.join(base,'outside')
    if(action==='delete') fs.unlinkSync(f(second))
    if(action==='rename') fs.renameSync(f(second),alt)
    if(action==='replace'){
      fs.writeFileSync(alt,'새 문서')
      fs.renameSync(alt,f(second))
    }
    if(action==='encoding') write(second,Buffer.from([0xff]))
    if(action==='large') write(second,'a'.repeat(65537))
    const snapshot=()=>fs.existsSync(f(second))?fs.readFileSync(f(second)):null
    const user=snapshot()
    assert.equal(child('recover'),'conflict')
    assert.equal(read(name),first)
    assert.ok(!fs.existsSync(f(fresh)))
    assert.deepEqual(snapshot(),user)
    if(action==='rename') assert.equal(fs.readFileSync(alt,'utf8'),index)
  }
  reset()
  child('crash','written2')
  child('recover','saved2')
  fs.writeFileSync(path.join(room+'.pending','saved2'),'수정 중인 글')
  assert.equal(child('recover'),'conflict')
  assert.equal(read(second),'수정 중인 글')
  assert.equal(read(name),first)
  assert.ok(!fs.existsSync(f(fresh)))
  console.log('12 simultaneous edits passed')
  reset()
  const outside=path.join(base,'outside')
  fs.linkSync(f(name),outside)
  assert.throws(()=>start(room,[name]),/unsafe file/)
  fs.unlinkSync(outside)
  if(process.platform!=='win32'){
    fs.symlinkSync(f(name),f(fresh))
    assert.throws(()=>start(room,[fresh]),/unsafe file/)
    fs.unlinkSync(f(fresh))
    fs.chmodSync(f(name),0o700)
    assert.throws(()=>start(room,[name]),/unsafe file/)
  }
  fs.chmodSync(f(name),0o444)
  assert.throws(()=>start(room,[name]),/unsafe file/)
  fs.chmodSync(f(name),0o600)
  const moved=start(room,[name])
  fs.renameSync(room,outside)
  fs.mkdirSync(room)
  assert.throws(()=>apply(moved,{id:moved.id,files:[doc(name,next)]}),assert.AssertionError)
  assert.deepEqual(fs.readdirSync(room),[])
  assert.equal(fs.readFileSync(path.join(outside,name),'utf8'),first)
  fs.rmdirSync(room)
  fs.renameSync(outside,room)
  reset()
  const denied=[
    [doc(name,'')],[doc(name,'x'.repeat(first.length))],[doc('../escape.txt','outside')],
    [doc('NUL.txt','bad')],[doc('.env','secret')],[doc('CLAUDE.md','rule')],
    [doc('order.sh','cmd')],[doc(name,next),doc(name,first)],[doc('x.md','A'),doc('X.md','B')],
    [doc('x.md','A'),doc('y.md','B')],[doc('x.txt','\0')],[doc(name,next),doc(second,'z')],
    [{delete:name}],[{run:'test'}],[{name,body:next,run:'extra'}]
  ]
  const reasons=[/needs review/,/needs review/,/match/,/match/,/match/,/match/,/match/,/duplicate/,/duplicate/,
    /not authorized/,/value/,/needs review/,/deep-equal/,/deep-equal/,/deep-equal/]
  for(const [i,files] of denied.entries()){
    const grant=start(room,[name,second],i===8?2:1)
    assert.throws(()=>apply(grant,{id:grant.id,files}),reasons[i])
    assert.deepEqual(fs.readdirSync(base),['room'])
    original()
    assert.deepEqual(fs.readdirSync(room).sort(),[second,name])
  }
  const g=start(room,[name])
  assert.throws(()=>apply(g,{id:randomUUID(),files:[doc(name,next)]}),/wrong request/)
  const csv='예산.csv'
  const table='항목,금액,세금\n종이,500,=B2/10\n연필,100,=B3/10'
  write(csv,table)
  const cell=start(room,[csv])
  const change=body=>apply(cell,{id:cell.id,files:[doc(csv,body)]})
  assert.throws(()=>change(table.replace('=B2/10','500')),/review/)
  assert.throws(()=>change(table.replaceAll('00','11')),/review/)
  const updated=table.replace('500','600')
  const sheet=change(updated)
  assert.equal(read(csv),updated)
  assert.match(undo(room,sheet),/\.restored\./)
  assert.throws(()=>change(updated),/used request/)
  assert.equal(read(csv),table)
  write(name,'')
  assert.ok(publish(undefined,[doc(name,'빈 문서에 쓴 내용')]))
  assert.equal(read(name),'빈 문서에 쓴 내용')
  console.log('15 unsafe proposals, wrong id, CSV, empty document passed')
  reset()
  fs.rmSync(base,{recursive:true})
}

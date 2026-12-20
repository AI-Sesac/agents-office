// 폐기용 로컬 방 1개, 작업자 1개. 복구 자료는 방과 같은 볼륨의 별도 폴더에 둔다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {randomUUID} from 'node:crypto'

function valid(name) {
  assert.equal(typeof name,'string')
  assert.match(name,/^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_ -]{0,75}\.(txt|md|csv)$/u)
  assert.doesNotMatch(name,/^(con|nul|aux|prn|com\d|lpt\d|claude|gemini|agents|instructions|credentials?|secrets?) *\./i)
  return name
}
const key=name=>valid(name).normalize('NFC').toLowerCase()
const stat=f=>fs.lstatSync(f,{bigint:true,throwIfNoEntry:false})
const identity=s=>[s.dev,s.ino,s.birthtimeNs].join(':')
function directory(p){
  const s=stat(p)
  assert.ok(s?.isDirectory() && fs.realpathSync(p)===p)
  return identity(s)
}
function text(value) {
  assert.ok(typeof value==='string' && Buffer.byteLength(value)<=65536 && !value.includes('\0') &&
    Buffer.from(value).toString()===value)
  return value
}
function state(f,links=false){
  const s=stat(f)
  if(!s) return null
  assert.ok(s.isFile() && (links || s.nlink===1n) && s.size<=65536n && (s.mode&0o200n) && !(s.mode&0o111n),'unsafe file')
  const bytes=fs.readFileSync(f)
  const body=text(bytes.toString())
  assert.ok(bytes.equals(Buffer.from(body)))
  return {id:identity(s),body,mode:Number(s.mode&0o777n)}
}
const file=(room,name)=>path.join(room,valid(name))
const save=(f,content)=>fs.writeFileSync(f,content,{flag:'wx',mode:0o600,flush:true})
const pending=room=>room+'.pending'
export function inspect(room,names){
  directory(room)
  return names.map(name=>{
    const before=state(file(room,name))
    assert.ok(before)
    return {name,before}
  })
}
export function start(room,names,creates=0){
  assert.ok(!stat(pending(room)) && Number.isInteger(creates) && creates>=0 && creates<=5)
  const dir=directory(room)
  return {room,dir,inputs:inspect(room,names),creates,id:randomUUID()}
}

function small(name,old,next){
  if(!next.trim()) return false
  if(name.endsWith('.csv')){
    if(/["\r]/.test(old+next)) return false
    const cells=s=>s.split('\n').map(row=>row.split(','))
    const a=cells(old),b=cells(next)
    let changed=0
    return a.length===b.length && a.every((row,i)=>row.length===b[i].length && row.every((v,j)=>{
      const w=b[i][j]
      if(v===w) return true
      changed++
      return /^\d{1,12}$/.test(v) && /^\d{1,12}$/.test(w)
    })) && changed===1
  }
  if(!old.trim()) return true
  // 한 구간의 수정만 자동 허용한다. 떨어진 두 곳을 고치면 중간도 변경량에 포함한다.
  const a=[...old.trim()], b=[...next.trim()]
  let i=0,j=0
  while(i<a.length && a[i]===b[i]) i++
  while(j<Math.min(a.length,b.length)-i && a.at(-1-j)===b.at(-1-j)) j++
  const removed=a.length-i-j
  return removed<=400 && removed*2<a.length && b.length-i-j<=1024
}

function plan(grant,proposal){
  assert.deepEqual(Object.keys(proposal).sort(),['files','id'])
  assert.equal(proposal.id,grant.id,'wrong request')
  assert.ok(Array.isArray(proposal.files) && proposal.files.length>0 && proposal.files.length<=8)
  const seen=new Set()
  let added=0
  return proposal.files.map(item=>{
    assert.deepEqual(Object.keys(item).sort(),['body','name'])
    const {name,body}=item
    assert.ok(!seen.has(key(name)),'duplicate')
    seen.add(key(name))
    const before=grant.inputs.find(input=>input.name===name)?.before??null
    text(body)
    if(before) assert.ok(before.body!==body && small(name,before.body,body),'needs review')
    else assert.ok(++added<=grant.creates && !name.endsWith('.csv') && body.trim() &&
      !grant.inputs.some(input=>key(input.name)===key(name)),'not authorized')
    return {name,before,body}
  })
}

function matchInputs(grant){
  assert.equal(directory(grant.room),grant.dir)
  for(const {name,before} of grant.inputs) assert.ok(same(state(file(grant.room,name)),before),'input conflict')
}

// link는 대상이 생겼으면 실패한다. 새 이름으로 연결한 직후 이전 이름을 뗀다.
function moveNew(src,dst,linked){
  fs.linkSync(src,dst)
  linked?.()
  fs.unlinkSync(src)
}
function finish(p,kind,id){
  const archive=p+'.'+kind+'.'+id
  assert.ok(!stat(archive))
  fs.renameSync(p,archive)
  return archive
}
export function apply(grant,proposal,step=(_point)=>{}){
  const changes=plan(grant,proposal)
  const {room,dir,id}=grant
  const p=pending(room)
  assert.equal(directory(room),dir)
  assert.match(id,/^[a-f0-9-]{36}$/)
  for(const kind of ['done','restored','kept']) assert.ok(!stat(p+'.'+kind+'.'+id),'used request')
  fs.mkdirSync(p,{mode:0o700})
  try {
    const files=changes.map(({name,before,body},i)=>{
      const stage=path.join(p,'new'+i)
      save(stage,body)
      if(before) fs.chmodSync(stage,before.mode)
      const after=state(stage)
      assert.equal(after.body,body)
      return {name,before,after}
    })
    save(path.join(p,'record'),JSON.stringify({dir,id,files}))
    step('prepared')
    matchInputs(grant)
    for(const {name,before} of files) assert.ok(same(state(file(room,name)),before),'target conflict')
    // 원본을 옮기기 전에 이 볼륨에서 덮어쓰기 없는 복구가 가능한지 확인한다.
    const probe=path.join(p,'probe')
    fs.linkSync(path.join(p,'new0'),probe)
    fs.unlinkSync(probe)
    save(path.join(p,'started'),'')
    for(const [i,{name,before,after}] of files.entries()){
      const dest=file(room,name)
      assert.equal(directory(room),dir)
      assert.ok(same(state(dest),before),'target conflict')
      step('checked'+i)
      if(before){
        const backup=path.join(p,'old'+i)
        fs.renameSync(dest,backup)
        step('moved'+i)
        assert.ok(same(state(backup),before),'changed during swap')
      }
      const stage=path.join(p,'new'+i)
      assert.ok(same(state(stage),after))
      moveNew(stage,dest,()=>step('linked'+i))
      step('written'+i)
    }
    for(const {name,after} of files) assert.ok(same(state(file(room,name)),after),'output conflict')
    for(const {name,before} of grant.inputs) if(!files.some(f=>f.name===name))
      assert.ok(same(state(file(room,name)),before),'input conflict')
    return finish(p,'done',id)
  }catch(e){
    try { e.recovery=recover(room) }
    catch(failure){ throw new AggregateError([e,failure],'apply and recovery failed') }
    throw e
  }
}

// 성공한 작업의 되돌리기는 원본이 모두 그대로일 때만 시작한다. 새 문서 제거에는 별도 확인이 필요하다.
export function undo(room,archive,confirmed=false){
  assert.ok(archive.startsWith(pending(room)+'.done.') && path.dirname(archive)===path.dirname(room))
  directory(archive)
  const record=JSON.parse(fs.readFileSync(path.join(archive,'record'),'utf8'))
  assert.equal(directory(room),record.dir)
  for(const {name,before,after} of record.files){
    assert.ok(before||confirmed,'delete approval required')
    assert.ok(same(state(file(room,name)),after),'undo conflict')
  }
  assert.ok(!stat(pending(room)))
  fs.renameSync(archive,pending(room))
  return recover(room)
}

export function recover(room,step=(_point)=>{}){
  const p=pending(room)
  if(!stat(p)) return 'clean'
  directory(p)
  if(!stat(path.join(p,'started'))) return finish(p,'unapplied',randomUUID())
  const {dir,files,id}=JSON.parse(fs.readFileSync(path.join(p,'record'),'utf8'))
  assert.equal(directory(room),dir)
  assert.match(id,/^[a-f0-9-]{36}$/)
  let conflict=false
  for(let i=files.length-1;i>=0;i--){
    assert.equal(directory(room),dir)
    try {
      if(!restore(room,p,i,files[i],step)) conflict=true
    }catch{
      // 사용자가 바꾸거나 잠근 파일은 보류하고 나머지 파일은 계속 복구한다.
      conflict=true
    }
  }
  if(conflict) return 'conflict'
  return finish(p,'restored',id)
}

// 복구 후 남은 편집 충돌만 닫는다. 현재 문서는 건드리지 않고 원본과 제안을 함께 보관한다.
export function keepCurrent(room,expected){
  const p=pending(room)
  directory(p)
  assert.ok(stat(path.join(p,'started'))?.isFile())
  const {dir,id,files}=JSON.parse(fs.readFileSync(path.join(p,'record'),'utf8'))
  if(expected) assert.deepEqual(files.map(f=>f.name),expected,'wrong conflict group')
  assert.match(id,/^[a-f0-9-]{36}$/)
  assert.equal(directory(room),dir)
  let changed=false
  for(const [i,{name,before,after}] of files.entries()){
    const now=state(file(room,name))
    assert.ok(before && now && !same(now,after),'not a restored edit')
    if(same(now,before)) continue
    // 교체 직전 저장된 문서는 이미 제자리로 돌아갔다. 덮기 전 내용은 record에도 있다.
    const backup=path.join(p,'old'+i)
    if(stat(backup)) assert.ok(same(state(backup),before),'original changed')
    else {
      const copy=path.join(p,'original'+i)
      if(!stat(copy)) save(copy,text(before.body))
      assert.equal(state(copy).body,before.body)
    }
    changed=true
  }
  assert.ok(changed,'no conflict')
  return finish(p,'kept',id)
}

function restore(room,p,i,{name,before,after},step){
  const dest=file(room,name),backup=path.join(p,'old'+i),saved=path.join(p,'saved'+i)
  const stage=path.join(p,'new'+i)
  const now=state(dest,true)
  if(same(now,before)){
    if(now && stat(backup) && same(state(backup,true),now)) fs.unlinkSync(backup)
    return true
  }
  if(now){
    if(!same(now,after) || stat(saved)) return false
    if(stat(stage) && same(state(stage,true),now)) fs.unlinkSync(stage)
    fs.renameSync(dest,saved)
    step('saved'+i)
  }else if(!stat(saved) && !stat(stage)) return false
  if(stat(saved) && !same(state(saved),after)){
    moveNew(saved,dest)
    return false
  }
  if(!before) return true
  if(!stat(backup)) return false
  const displaced=state(backup)
  moveNew(backup,dest,()=>step('restored'+i))
  return same(displaced,before)
}

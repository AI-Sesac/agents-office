// 임시 앱과 같은 방을 쓰는 별도 작업자를 중간에 함께 끈다. 복구 호출은 앱 시작부에만 있다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {apply,start} from './document-batch.mjs'

const base=fs.realpathSync(import.meta.dirname)
const win=process.platform==='win32'
assert.match(path.basename(base),/^office-broker\.[a-zA-Z0-9]{8}$/)
assert.equal(path.dirname(base),win?fs.realpathSync(os.tmpdir()):'/private/tmp')
const data=path.join(base,'trial','data'),room=path.join(data,'rooms','room')
assert.equal(fs.realpathSync(room),room)
const ready=path.join(data,'ready.pid'), startup=path.join(base,'startup')
const exe=path.join(base,'app','src-tauri','target','debug',win?'agents-office.exe':'agents-office')
assert.equal(fs.realpathSync(exe),exe)
const read=f=>fs.readFileSync(f,'utf8')
const file=n=>path.join(room,n)
const names=['재시작1.txt','재시작2.txt']
const original='다음 모임은 오후 2시입니다.',edited=original.replace('2시','5시')
const contents=()=>names.map(n=>fs.existsSync(file(n))?read(file(n)):null)
const state=()=>JSON.parse(read(startup).trim().split('\n').at(-1))

if(process.argv[2]){
  assert.ok(process.connected && ['moved0','written1'].includes(process.argv[2]))
  const grant=start(room,names)
  assert.deepEqual(contents(),[original,original])
  apply(grant,{id:grant.id,files:names.map(name=>({name,body:edited}))},point=>{
    if(point===process.argv[2]){
      process.send(point)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60000)
      throw Error('writer timeout')
    }
  })
  assert.fail('missed interruption')
}else{
  const env={...process.env,OFFICE_DATA_DIR:data,WEBVIEW2_USER_DATA_FOLDER:path.join(base,'trial','profile')}
  let app,writer
  const alive=proc=>proc?.exitCode===null && proc.signalCode===null
  async function launch(){
    const prior=read(startup)
    if(fs.existsSync(ready)) fs.unlinkSync(ready)
    app=spawn(exe,[],{cwd:path.join(base,'app'),env,stdio:'inherit'})
    for(let i=0;i<300 && !fs.existsSync(ready) && alive(app);i++) await wait(100)
    assert.equal(read(ready),String(app.pid))
    await wait(450)
    assert.ok(alive(app))
    assert.ok(read(startup).startsWith(prior))
    assert.equal(state().pid,app.pid)
    console.log('ready',app.pid,state().found)
    return state().found
  }
  async function stop(proc){
    assert.ok(alive(proc),'process stopped before interruption')
    const done=once(proc,'exit')
    assert.ok(proc.kill('SIGKILL'))
    const [code,signal]=await done
    assert.ok(win?code!==0:signal==='SIGKILL')
  }
  async function interrupt(point,expected){
    writer=spawn(process.execPath,[import.meta.filename,point],{stdio:['ignore','inherit','inherit','ipc']})
    const [reached]=await once(writer,'message',{signal:AbortSignal.timeout(15000)})
    assert.equal(reached,point)
    assert.deepEqual(contents(),expected)
    assert.ok(fs.existsSync(room+'.pending'))
    assert.ok(alive(writer) && alive(app))
    await stop(app)
    await stop(writer)
    assert.deepEqual(contents(),expected)
    console.log('interrupted',point)
  }
  try{
    assert.deepEqual(await launch(),[])
    for(const n of names) fs.writeFileSync(file(n),original,{flag:'wx'})
    await interrupt('moved0',[null,original])
    const result=await launch()
    assert.equal(result.length,1)
    assert.match(result[0],/^room[.]pending[.]restored[.]/)
    assert.deepEqual(contents(),[original,original])
    assert.ok(!fs.existsSync(room+'.pending'))
    await stop(app)
    assert.deepEqual(await launch(),[])
    assert.deepEqual(contents(),[original,original])
    await interrupt('written1',[edited,edited])
    const user='사용자 수정 '+randomUUID()
    fs.writeFileSync(file(names[1]),user)
    for(let i=0;i<2;i++){
      assert.deepEqual(await launch(),['conflict'])
      assert.deepEqual(contents(),[original,user])
      assert.equal(read(path.join(room+'.pending','old1')),original)
      assert.throws(()=>start(room,names),assert.AssertionError)
      await stop(app)
    }
    const db=new DatabaseSync(path.join(data,'office.db'),{readOnly:true})
    const cards=db.prepare('SELECT status,kind,detail FROM confirms').all()
    db.close()
    assert.deepEqual(cards.map(c=>[c.status,c.kind,c.detail]),[['pending','delete','준비물 목록.txt']])
    assert.ok(fs.existsSync(file('준비물 목록.txt')))
    assert.equal(read(file('합계.csv')),'금액\n12000')
    console.log('restart: restored, repeated, preserved user edit and blocked re-entry twice')
  }finally{
    try { if(alive(writer)) await stop(writer) }
    finally { if(alive(app)) await stop(app) }
  }
}

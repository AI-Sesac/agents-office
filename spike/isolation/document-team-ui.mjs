import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {randomInt} from 'node:crypto'
import {start} from './document-batch.mjs'

export async function run({base,room,p,cards,send,messages,expectedRoles,mixed}){
  const names=['초대장.txt','일정표.txt','준비물.txt']
  const file=i=>path.join(room,names[i])
  const note=(i,h)=>names[i]+' 모임의 시작 시간은 오후 '+h+'시입니다. 남은 내용은 그대로 보관합니다.'
  const read=f=>fs.readFileSync(f,'utf8')
  const assertFiles=hours=>{
    assert.deepEqual(fs.readdirSync(room).map(n=>n.normalize('NFC')).sort(),[...names,'다른.txt'].sort())
    for(const [i,h] of hours.entries()) assert.equal(read(file(i)),note(i,h))
    assert.equal(read(path.join(room,'다른.txt')),'다른 모임은 오후 2시입니다.')
  }
  const pause=path.join(base,'pause-team')
  const audit=path.join(base,'audit')
  const user=[randomInt(5,7),randomInt(7,9),2]
  for(const i of names.keys()) fs.writeFileSync(file(i),note(i,2),{flag:'wx'})
  fs.writeFileSync(path.join(room,'다른.txt'),'다른 모임은 오후 2시입니다.',{flag:'wx'})
  let session
  async function task(text,status,expected){
    const count=(await messages()).length
    if(status==='conflict') fs.writeFileSync(pause,'',{flag:'wx'})
    await send(status==='kept'?text:names.join(', ')+'의 '+text)
    await p.waitForSelector('#live',15000)
    for(let i=0;i<1200;i++){
      if(fs.existsSync(pause) && fs.existsSync(pause+'.ready')){
        assertFiles([4,4,4])
        fs.writeFileSync(file(0),note(0,user[0]))
        fs.writeFileSync(file(1)+'.tmp',note(1,user[1]),{flag:'wx'})
        fs.renameSync(file(1)+'.tmp',file(1))
        fs.unlinkSync(pause)
      }
      const log=(await messages()).slice(count)
      if(log.length>=5 || await p.evaluate("!!document.querySelector('#problem-who')")) break
      await wait(100)
    }
    await p.waitForFunction("!document.querySelector('#live,#stop')",30000)
    const log=(await messages()).slice(count)
    console.log(log.map(m=>[m.role,m.body.slice(0,120)]))
    const roles=['lead','build','review','lead']
    assert.deepEqual(log.map(m=>m.author==='user'?'user':m.role),['user',...roles])
    assert.ok(log.slice(1).every(m=>m.ai===expectedRoles[m.role] && !m.cut))
    const events=read(audit).trim().split('\n').map(l=>JSON.parse(l)).filter(e=>e.id===log[0].id)
    assert.deepEqual(events.map(e=>e.role),roles)
    assert.deepEqual(events.map(e=>e.ai),log.slice(1).map(m=>m.ai))
    assert.equal(events[1].status,status)
    assert.deepEqual(events[2].hours,expected)
    assert.equal(events[2].verdict,'pass')
    assert.equal(log.at(-1).body.includes('지금 내용을 유지할까요?'),status==='conflict')
    assert.ok(log.at(-1).body.includes(events[2].summary))
    session??=events[0].session
    assert.equal(events[0].session,session)
    assert.equal(events[3].session,session)
    assert.equal(new Set(events.map(e=>e.session)).size,3)
    assert.deepEqual(await cards(),[])
    assertFiles(expected)
    return events[1]
  }
  await task('시작 시간을 오후 4시로 바꿔 줘.','conflict',user)
  assert.throws(()=>start(room,names),assert.AssertionError)
  const kept=await task('응, 지금 내용 그대로 유지해 줘.','kept',user)
  const dir=path.join(path.dirname(room),kept.archive)
  assert.deepEqual(JSON.parse(read(path.join(dir,'record'))).files.map(f=>f.after.body),names.map((_,i)=>note(i,4)))
  for(const i of [0,1]) assert.equal(read(path.join(dir,'old'+i)),note(i,2))
  await task('시작 시간을 오후 9시로 바꿔 줘.','applied',[9,9,9])
  assert.equal(read(audit).trim().split('\n').length,24)
  console.log(mixed?'mixed team:':'team:', '3 requests, 12 role turns, 2 conflicts kept, 1 rolled back, 3 edited, 0 cards')
}

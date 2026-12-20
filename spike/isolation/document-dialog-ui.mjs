import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomInt} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {start} from './document-batch.mjs'

export async function run({base,room,topic,reopen,ask,cards}){
  const read=f=>fs.readFileSync(f,'utf8')
  const file=path.join(room,'봄소풍.txt'), guard=path.join(room,'여름캠프.txt')
  const audit=path.join(base,'audit')
  const log=()=>fs.existsSync(audit)?read(audit).trim().split('\n').map(l=>JSON.parse(l)):[]
  const seed=path.join(base,'seed')
  const place=reopen?read(seed):'해솔관 '+randomInt(100,901)+'호'
  const original='봄소풍에 초대합니다.\n시작은 오후 2시입니다.\n장소는 '+place+'입니다.\n가벼운 옷차림으로 오세요.'
  const other='여름캠프는 오후 2시입니다.'
  let expected=original
  const updated=original.replace(place,'잔디광장').replace('2시','6시')
  async function turn(text,status,concurrent){
    const count=log().length
    const duringWrite=status.includes('pending')
    const pause=path.join(base,'pause-write')
    if(duringWrite) fs.writeFileSync(pause,'',{flag:'wx'})
    const edit=async()=>{
      if(!concurrent) return
      for(let i=0;i<2000;i++){
        const events=log().slice(count)
        if(duringWrite?events[2]?.waiting:events[1]?.reading){
          assert.equal(events[1].name,'봄소풍.txt')
          if(duringWrite) assert.equal(read(file),updated.replace('가벼운 옷차림','편한 복장'))
          fs.writeFileSync(file,concurrent)
          if(duringWrite) fs.unlinkSync(pause)
          return
        }
        await wait(25)
      }
      assert.fail('no snapshot')
    }
    const [answer]=await Promise.all([ask(text),edit()])
    const events=log().slice(count)
    assert.equal(events.length,duringWrite?4:3)
    assert.ok(events[0].attempt && events[1].reading)
    assert.ok(status.includes(events.at(-1).status),events.at(-1).status)
    if(status.includes('held')) assert.match(answer,/그대로 두었습니다|취소해 문서를 바꾸지 않았습니다/)
    if(duringWrite) assert.match(answer,/반영을 멈췄습니다/)
    assert.equal(read(file),expected)
    assert.equal(read(guard),other)
    assert.deepEqual(await cards(),[])
    return answer
  }
  if(!reopen){
    fs.writeFileSync(seed,place,{flag:'wx'})
    fs.writeFileSync(file,original,{flag:'wx'})
    fs.writeFileSync(guard,other,{flag:'wx'})
    const idea=await turn('회사 사람들이랑 나들이 가는 길인데, 나눠 먹기 편한 과일 하나만 추천해 줄래?',['answer'])
    assert.ok(idea.trim())
    const info=await turn('나 지금 길에서 헤매는 중인데 봄소풍 시간하고 장소가 어떻게 돼?',['answer'])
    assert.ok(info.includes(place)&&info.includes('2시'))
    const relocated=original.replace(place,'잔디광장')
    expected=relocated.replace('2시','4시')
    await turn('방금 본 그거요. 다들 차가 밀린다니 오후 4시로 좀 옮겨 주세요 ㅎㅎ',['merged'],relocated)
    expected=updated
    await turn('거기 시간 한 번만 더 고쳐줘. 오후 5시로 부탁!',['conflict'],updated)
    await turn('봄소풍 오후 7시로 바꿔줘… 아 잠깐, 취소! 지금 그대로 둬.',['held'])
    await turn('봄소풍이랑 여름캠프 중에 하나만 오후 8시로 옮겨 줘.',['held'])
    expected=updated.replace('가벼운 옷차림','운동복')
    await turn("봄소풍 안내에서 '가벼운 옷차림'을 '편한 복장'으로 고쳐 줘.",['pending'],expected)
    assert.ok(fs.existsSync(room+'.pending'))
    assert.throws(()=>start(room,['봄소풍.txt']),assert.AssertionError)
    fs.writeFileSync(path.join(base,'reopen'),topic,{flag:'wx'})
    console.log('chat: 7 turns, merged, conflict, cancellation, ambiguity, pending after write')
  }else{
    const started=JSON.parse(read(path.join(base,'startup')).trim().split('\n').at(-1))
    assert.deepEqual(started.found,['conflict'])
    expected=updated.replace('가벼운 옷차림','운동복')
    assert.equal(read(file),expected)
    await turn('응, 내가 쓴 걸로 유지해 줘.',['kept'])
    assert.ok(!fs.existsSync(room+'.pending'))
    const saved=path.join(path.dirname(room),log().at(-1).kept)
    assert.equal(read(path.join(saved,'old0')),updated)
    assert.equal(JSON.parse(read(path.join(saved,'record'))).files[0].after.body,updated.replace('가벼운 옷차림','편한 복장'))
    expected=expected.replace('잔디광장','중앙공원')
    await turn("그건 됐고 봄소풍 장소만 '잔디광장'을 '중앙공원'으로 고쳐 줄 수 있어?",['edited'])
    const sessions=log().filter(e=>e.session)
    assert.equal(sessions.length,9)
    assert.equal(new Set(sessions.map(e=>e.session)).size,1)
    assert.deepEqual(sessions.map(e=>e.resume),[false,...Array(8).fill(true)])
    console.log('chat: 9 turns, same session, resolved, edited again, no cards')
  }
}

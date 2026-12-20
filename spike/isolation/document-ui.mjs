import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomInt} from 'node:crypto'
import {undo} from './document-batch.mjs'

export async function run({base,room,ticket,ask,cards}){
  const file=n=>path.join(room,n)
  const read=n=>fs.readFileSync(file(n),'utf8')
  const audit=()=>fs.readFileSync(path.join(base,'audit'),'utf8').trim().split('\n').map(l=>JSON.parse(l))
  async function work(text,selected,creates=0,sum=false){
    fs.writeFileSync(ticket,JSON.stringify({selected,creates,sum}),{flag:'wx'})
    const answer=await ask(text)
    assert.deepEqual(await cards(),[])
    return answer
  }
  const location='해솔관 '+randomInt(100,901)+'호'
  const names=()=>fs.readdirSync(room).filter(n=>n.endsWith('.txt'))
  assert.equal(names().length,0)
  await work(`12월 29일 오후 2시, ${location}에서 독서 모임을 열어. 한 문단 안내문과 준비물 목록(책, 필기구)을 각각 새 txt 파일로 만들어 줘. 시간과 장소는 안내문에만 위와 똑같이 적어 줘.`,[],2)
  const created=names()
  assert.equal(created.length,2)
  const note=created.find(n=>read(n).includes(location))
  assert.ok(note)
  const list=created.find(n=>n!==note)
  const original=read(note),supplies=read(list)
  assert.ok(['12월 29일','오후 2시','독서'].every(s=>original.includes(s)))
  assert.ok(supplies.includes('책')&&supplies.includes('필기구'))
  assert.ok([location,'12월 29일','오후 2시'].every(s=>!supplies.includes(s)))
  await work("안내문의 '오후 2시'만 '오후 4시'로 고쳐 줘. 다른 글은 그대로 둬.",[note])
  assert.equal(read(note),original.replace('오후 2시','오후 4시'))
  assert.equal(read(list),supplies)
  const edited=audit().at(-1)
  assert.match(undo(room,path.join(path.dirname(room),edited.done)),/\.restored\./)
  assert.equal(read(note),original)
  assert.equal(read(list),supplies)
  console.log('free names, content, one edit and undo passed',created)
  const input='비용.txt',output='합계.csv'
  fs.writeFileSync(file(input),'9000\n2900',{flag:'wx'})
  fs.writeFileSync(file(output),'금액\n0',{flag:'wx'})
  for(const expected of ['11900','12000']){
    if(expected==='12000') fs.appendFileSync(file(input),'\n100')
    const answer=await work('비용.txt를 계산 도구로 합산해서 합계.csv의 금액을 고치고 결과를 알려 줘.',[input,output],0,true)
    assert.ok(answer.includes(expected))
    assert.equal(read(output),'금액\n'+expected)
  }
  const logs=audit()
  assert.equal(logs.filter(e=>e.attempt).length,4)
  assert.deepEqual(logs.filter(e=>e.done).map(e=>e.resume),[false,true,true,true])
  assert.deepEqual(logs.filter(e=>e.tool).map(e=>e.tool),['sum','sum'])
  console.log('4 turns, 0 cards, 2 tool executions')
}

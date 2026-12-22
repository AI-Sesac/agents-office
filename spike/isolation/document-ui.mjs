import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomInt} from 'node:crypto'
import {undo} from './document-batch.mjs'

export async function run({base,room,ticket,ask,cards}){
  const auto=fs.existsSync(path.join(base,'automatic.flag'))
  const file=n=>path.join(room,n)
  const read=n=>fs.readFileSync(file(n),'utf8')
  const audit=()=>fs.readFileSync(path.join(base,'audit'),'utf8').trim().split('\n').map(l=>JSON.parse(l))
  async function work(text,selected,creates=0,sum=false){
    if(!auto) fs.writeFileSync(ticket,JSON.stringify({selected,creates,sum}),{flag:'wx'})
    const answer=await ask(text)
    assert.deepEqual(await cards(),[])
    return answer
  }
  const location='해솔관 '+randomInt(100,901)+'호'
  const names=()=>fs.readdirSync(room).filter(n=>n.endsWith('.txt'))
  assert.equal(names().length,0)
  const title='독서'+randomInt(10,99)+' 안내문'
  if(auto) await work(`${title}과 준비물 목록을 각각 새 문서로 만들어 줘. 내용은 '12월 29일 오후 2시, ${location} 독서 모임. 날짜, 시간과 장소는 안내문에만 그대로 쓰고 목록에는 책과 필기구만 적어 줘'.`)
  else await work(`12월 29일 오후 2시, ${location}에서 독서 모임을 열어. 한 문단 안내문과 준비물 목록(책, 필기구)을 각각 새 txt 파일로 만들어 줘. 시간과 장소는 안내문에만 위와 똑같이 적어 줘.`,[],2)
  const created=names()
  assert.equal(created.length,2)
  const note=created.find(n=>read(n).includes(location))
  assert.ok(note)
  const list=created.find(n=>n!==note)
  const original=read(note),supplies=read(list)
  assert.ok(['12월 29일','오후 2시','독서'].every(s=>original.includes(s)))
  assert.ok(supplies.includes('책')&&supplies.includes('필기구'))
  assert.ok([location,'12월 29일','오후 2시'].every(s=>!supplies.includes(s)))
  if(auto){
    assert.equal(note,title+'.txt')
    assert.equal(list,'준비물 목록.txt')
    await work(`${title}의 '오후 2시'만 '오후 4시'로 고쳐 줘.`)
  }else await work("안내문의 '오후 2시'만 '오후 4시'로 고쳐 줘. 다른 글은 그대로 둬.",[note])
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
    const answer=auto?await work('비용.txt를 합산해서 합계.csv의 금액을 갱신해 줘.'):await work('비용.txt를 계산 도구로 합산해서 합계.csv의 금액을 고치고 결과를 알려 줘.',[input,output],0,true)
    assert.ok(answer.includes(expected))
    assert.equal(read(output),'금액\n'+expected)
  }
  if(auto){
    const other=title+'.md'
    fs.writeFileSync(file(other),original,{flag:'wx'})
    assert.match(await work(`${title}의 '오후 2시'만 '오후 6시'로 바꿔 줘.`),/그대로/)
    assert.match(await work('준비물 목록.txt를 지우지 말고 확인만 해 줘.'),/그대로/)
    await ask('준비물 목록.txt를 삭제해 줘.')
    assert.deepEqual((await cards()).map(c=>[c.kind,c.detail.trim(),c.status]),[['delete',list,'pending']])
    for(const [n,body] of [[note,original],[other,original],[list,supplies],[input,'9000\n2900\n100'],[output,'금액\n12000']])
      assert.equal(read(n),body)
    assert.equal(fs.existsSync(ticket),false)
  }
  const logs=audit()
  assert.equal(logs.filter(e=>e.attempt).length,auto?7:4)
  assert.deepEqual(logs.filter(e=>e.done).map(e=>e.resume),[false,true,true,true])
  assert.deepEqual(logs.filter(e=>e.tool).map(e=>e.tool),['sum','sum'])
  if(auto){
    assert.deepEqual(logs.filter(e=>e.kind).map(e=>e.kind),['create','edit','sum','sum','hold','hold','delete'])
    console.log('automatic: 4 applied, 2 held, 1 deletion pending, no grant files')
  }else console.log('4 turns, 0 cards, 2 tool executions')
}

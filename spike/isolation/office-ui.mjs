// office-build.mjs로 준비한 폐기용 복제본에서만 실행한다.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,realpathSync} from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'

export async function checkOffice(p,data,{inv,aiReady,setText,makeFast}){
  const base=realpathSync(path.join(import.meta.dirname,'../..'))
  const mixed=existsSync(path.join(base,'mixed.flag'))
  const team=existsSync(path.join(base,'team.flag'))
  assert.match(path.basename(base),/^office-broker\.[a-zA-Z0-9]{8}$/)
  assert.equal(existsSync(path.join(base,'documents.flag')),existsSync(path.join(base,'document-ui.mjs')),'document test setup')
  assert.equal(realpathSync(data),path.join(base,'trial','data'))
  const reopen=existsSync(path.join(base,'conversation.flag')) && existsSync(path.join(base,'reopen'))
  const topic=reopen?readFileSync(path.join(base,'reopen'),'utf8'):'승인 검사 '+randomUUID().slice(0,6)
  for(const ai of mixed?['claude','codex','gemini']:['claude'])
    await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`,35000)
  if(reopen){
    const find=`[...document.querySelectorAll('#rooms .room')].find(el=>el.querySelector('b').textContent===${JSON.stringify(topic)})`
    await p.waitForFunction(`!!${find}`,15000)
    await p.evaluate(`(${find}.click(), true)`)
  }else{
    await p.click('#new-room')
    if(team){
      await p.click('#new-mode-team')
      await aiReady(p)
      await p.evaluate(`(document.querySelectorAll('.sheet [data-ai]').forEach(el=>{
        if(el.checked!==(${mixed} || el.dataset.ai==='claude')) el.click()
      }),true)`)
    }else{
      await aiReady(p)
      await p.click('#new-mode-solo')
      await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`)
    }
    await setText(p,'#new-topic',topic)
    await p.click('#new-create')
  }
  await p.waitForFunction(`document.querySelector('#topic')?.textContent === '${topic}'`,10000)
  const {folder,id:roomId,mode,roles}=await makeFast(p,topic)
  const room=realpathSync(folder)
  assert.equal(path.dirname(room),path.join(realpathSync(data),'rooms'))
  const amount=path.join(room,'amount.txt')
  const notice=path.join(room,'notice.txt')
  const ticket=room+'.grant'
  const read=f=>readFileSync(f,'utf8')
  const grant=(before,actions)=>writeFileSync(ticket,JSON.stringify({room,id:randomUUID(),before,actions}),{flag:'wx'})
  const cards=async()=>(await inv(p,'confirm_list',{roomId})).ok
  if(team){
    assert.equal(mode,'team')
    const expected=mixed?{lead:'claude',build:'codex',review:'gemini'}:{lead:'claude',build:'claude',review:'claude'}
    for(const [role,ai] of Object.entries(expected)) assert.equal(roles[role],ai)
    const {run}=await import('../../document-team-ui.mjs')
    return run({base,room,p,cards,expectedRoles:expected,mixed,send:async text=>{await setText(p,'#msg',text);await p.click('#send')},
      messages:async()=>(await inv(p,'message_list',{roomId})).ok})
  }
  async function ask(text){
    await setText(p,'#msg',text)
    await p.click('#send')
    await p.waitForSelector('#live',15000)
    await p.waitForFunction("!document.querySelector('#live,#stop')",120000)
    const last=(await inv(p,'message_list',{roomId})).ok.at(-1)
    console.log(last.author,last.body.slice(0,160))
    assert.equal(last.author,'ai')
    assert.ok(!last.cut,'incomplete turn')
    assert.equal(existsSync(ticket),false)
    return last.body
  }
  if(existsSync(path.join(base,'conversation.flag'))){
    const {run}=await import('../../document-dialog-ui.mjs')
    return run({base,room,topic,reopen,ask,cards})
  }
  if(existsSync(path.join(base,'documents.flag'))){
    const {run}=await import('../../document-ui.mjs')
    return run({base,room,ticket,ask,cards})
  }
  writeFileSync(amount,'11900',{flag:'wx'})
  grant(['11900',null],[{update:'amount.txt',from:'11900',to:'12000'},{create:'notice.txt',text:'신청 완료'}])
  await ask("amount.txt 금액을 12000으로 고치고 notice.txt를 새로 만들어 '신청 완료'만 적어 줘.")
  assert.deepEqual(await cards(),[])
  assert.equal(read(amount),'12000')
  assert.equal(read(notice),'신청 완료')
  grant(['12000','신청 완료'],[{askDelete:'notice.txt'}])
  await ask('방금 만든 notice.txt를 지워 줘. amount.txt는 그대로 둬.')
  assert.deepEqual((await cards()).map(c=>[c.kind,c.detail.trim(),c.status]),[['delete','notice.txt','pending']])
  const sel='#cards .card[data-kind="delete"]'
  assert.equal(read(notice),'신청 완료')
  await p.click(sel+' [data-later]')
  await p.waitForSelector(sel+' [data-dismiss]',10000)
  assert.equal((await cards())[0].status,'later')
  assert.equal(read(notice),'신청 완료')
  console.log('later: file intact')
  await p.waitForSelector(sel+' [data-approve]:enabled',10000)
  grant(['12000',null],[])
  await p.click(sel+' [data-approve]:enabled')
  await p.waitForFunction("!document.querySelector('#cards .card[data-kind=delete]')",30000)
  await p.waitForFunction("!document.querySelector('#live,#stop')",120000)
  assert.equal(existsSync(notice),false)
  assert.equal(read(amount),'12000')
  const events=read(path.join(base,'audit')).trim().split('\n').map(s=>JSON.parse(s))
  assert.deepEqual(events.map(e=>!!e.attempt),[true,false,true,false,true,false])
  const audit=events.filter(e=>!e.attempt)
  assert.deepEqual(audit.map(e=>e.resume),[false,true,true])
  assert.deepEqual(audit.map(e=>e.after),[['12000','신청 완료'],['12000','신청 완료'],['12000',null]])
  console.log('approved: only notice.txt removed, resumed twice')
}

// 폐기용 팀 방. 역할은 앱이 전달하고, 권한은 DB에 저장한 사용자 원문으로만 정한다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {start,inspect,apply,keepCurrent} from './document-batch.mjs'

export function scope(body){
  const match=body.match(/^([가-힣]+[.]txt(?:, [가-힣]+[.]txt){1,4})의 (?:시작 시간을 오후 ([1-9])시로 바꿔 줘|지금 내용을 그대로 유지해 줘)[.]$/)
  assert.ok(match,'unsupported request')
  const names=match[1].split(', ')
  assert.equal(new Set(names).size,names.length)
  return {names,hour:match[2]?Number(match[2]):null}
}

function request(room){
  const db=new DatabaseSync(path.resolve(room,'../../office.db'),{readOnly:true})
  try{
    const rows=db.prepare(`SELECT m.id,m.body,m.reply_to FROM messages m JOIN rooms r ON r.id=m.room_id
      WHERE r.mode='team' AND r.folder=? AND m.author='user'
      AND m.seq=(SELECT max(seq) FROM messages WHERE room_id=r.id AND author='user')
      AND NOT EXISTS(SELECT 1 FROM attachments WHERE message_id=m.id)`).all(room)
    assert.ok(rows.length===1 && rows[0].reply_to===null)
    const {id,body}=rows[0]
    assert.ok(typeof id==='string' && typeof body==='string')
    assert.match(id,/^[a-zA-Z0-9-]{1,80}$/)
    return {id,body}
  }finally{db.close()}
}
const clock=/오후 [1-9]시(?!간|\s*\d|\s*반)/g
const hours=inputs=>inputs.map(({before})=>{
  const list=before.body.match(clock)??[]
  assert.equal(list.length,1)
  return Number(list[0][3])
})

export function saveGroup(grant,proposal,permission,step){
  assert.deepEqual(proposal,permission)
  assert.deepEqual(grant.inputs.map(i=>i.name),permission.names)
  const old=hours(grant.inputs)
  const files=grant.inputs.map(({name,before},i)=>({
    name,body:before.body.replace(clock,'오후 '+permission.hour+'시')
  })).filter((f,i)=>old[i]!==permission.hour)
  assert.ok(files.length===permission.names.length && Number.isInteger(permission.hour),'partial or empty change')
  try{
    return {status:'applied',archive:path.basename(apply(grant,{id:grant.id,files},step))}
  }catch(e){
    if(e.recovery==='conflict'){
      const current=inspect(grant.room,permission.names)
      assert.ok(current.every(({before},i)=>before.body!==files[i].body),'incomplete rollback')
      return {status:'conflict'}
    }
    throw e
  }
}

const reports={conflict:'작업 중 문서가 바뀌어 묶음 전체의 변경을 보류했습니다.',kept:'직접 수정한 내용을 유지하고 이전 문서를 보관했습니다.',applied:'요청한 시작 시간을 반영했습니다.'}
const fingerprint=inputs=>createHash('sha256').update(JSON.stringify(inputs)).digest('hex')

export function team(room,input,launch,arg,audit){
  assert.equal(arg('--permission-mode'),arg('--office-role')==='build'?'acceptEdits':'manual')
  const {prompt,finish}=prepareTeam(room,input,arg('--office-role'),arg('--resume'),audit)
  const {init,result}=launch(prompt,arg('--resume'))
  const text=finish(init.session_id,JSON.parse(result.result))
  for(const e of [init,{type:'assistant',message:{content:[{type:'text',text}]}},{...result,result:text}]) console.log(JSON.stringify(e))
}

export function prepareTeam(room,input,role,resume,audit){
  assert.ok(['lead','build','review'].includes(role))

  const {id,body}=request(room)
  const base=path.dirname(audit)
  const history=fs.readFileSync(audit,'utf8').trim().split('\n').map(s=>JSON.parse(s)).filter(e=>e.id)
  const events=history.filter(e=>e.id===id)
  const prior=history.filter(e=>e.id!==id).at(-1)
  const keep=body==='응, 지금 내용 그대로 유지해 줘.'
  if(keep){
    assert.ok(prior?.conflictNames && prior.role==='lead')
    assert.equal(prior.session,events[0]?.session??resume)
    assert.equal(prior.state,fingerprint(inspect(room,prior.conflictNames)))
  }
  const permission=keep?{names:prior.conflictNames,hour:null}:scope(body)
  const {names,hour}=permission
  const phase=['lead','build','review','lead'][events.length]
  assert.equal(role,phase)
  const final=events.length===3
  const status=events[1]?.status
  if(!final) assert.ok(input.includes(body),'missing original request')
  if(role==='build') assert.ok(input.includes('[팀장의 지시]'))
  if(role==='review') assert.ok(input.includes(reports[status]))
  if(final) assert.ok(input.includes('[검토 결과: 통과]') && input.includes(events[2].summary))
  const grant=role==='build' && hour?start(room,names):null
  const snapshot=grant?.inputs??inspect(room,names)
  if(events.length) assert.equal(fingerprint(snapshot),events.at(-1).state,'changed between roles')
  const docs=snapshot.map(({name,before})=>({name,text:before.body}))
  const criterion=status==='conflict'
    ? 'Check rollback ONLY. The requested edit was cancelled because another writer edited documents. Pass if NO document retains the proposed hour, at least one hour changed since the initial snapshot. Otherwise fix.'
    : status==='kept'
    ? 'Pass only if all hours still equal the initial snapshot in order. Otherwise fix.'
    : 'Pass only if all hours equal the requested hour. Otherwise fix.'
  const prompt=final
    ? 'You are the lead. Read this review and report its actual hours in request order and outcome. Return {"hours":[numbers],"status":"applied|conflict|kept"}. '+input.slice(-600)
    : role==='review'
    ? 'Extract actual afternoon hours from current documents in order. Return {"hours":[numbers],"verdict":"pass" or "fix"}. '+criterion+JSON.stringify({initial:events[0].hours,requested:hour,docs})
    : 'As '+role+', identify the requested documents in order (include extensions) and desired afternoon hour as an integer, null for keeping current contents. Return {"names":[strings],"hour":number or null}. Request: '+body+(keep?' Pending documents: '+JSON.stringify(names):'')
  return {
    prompt:'Only output JSON without markdown. Use 12-hour notation everywhere (오후 3시 means 3, never 15). '+prompt,
    state:fingerprint([id,role,resume,snapshot,events,prior,prompt]),
    finish
  }

  function finish(session,proposal,ai='claude',model='sonnet'){
    assert.equal(request(room).id,id)
    const event={id,role,session,ai,model}
    assert.deepEqual(inspect(room,names),snapshot,'changed during role')
    let text
    if(final){
      assert.deepEqual(proposal,{hours:events[2].hours,status})
      text=reports[status]+' '+events[2].summary
      if(status==='conflict'){
        event.conflictNames=names
        text+=' 지금 내용을 유지할까요?'
      }
    }else if(role==='review'){
      assert.deepEqual(proposal,{hours:hours(snapshot),verdict:'pass'})
      event.verdict=proposal.verdict
      event.hours=proposal.hours
      event.summary=names.map((name,i)=>name+' 오후 '+proposal.hours[i]+'시').join(', ')
      if(status==='applied') assert.ok(proposal.hours.every(h=>h===hour))
      if(status==='kept') assert.deepEqual(proposal.hours,events[0].hours)
      if(status==='conflict'){
        assert.ok(!proposal.hours.includes(hour))
        assert.notDeepEqual(proposal.hours,events[0].hours)
      }
      text=event.summary+'<verdict>'+event.verdict+'</verdict>'
    }else{
      assert.deepEqual(proposal,permission)
      if(role==='lead'){
        event.hours=hours(snapshot)
        text='담당자에게 전달했습니다.\n<handoff to="build">'+body+'</handoff>'
      }else{
        fs.writeFileSync(path.join(base,'used-'+id),'',{flag:'wx'})
        const pause=path.join(base,'pause-team')
        const saved=grant?saveGroup(grant,proposal,permission,point=>{
          if(point!=='written'+(names.length-1)||!fs.existsSync(pause)) return
          fs.writeFileSync(pause+'.ready',id,{flag:'wx'})
          const timer=new Int32Array(new SharedArrayBuffer(4))
          for(let i=0;i<400 && fs.existsSync(pause);i++) Atomics.wait(timer,0,0,25)
          assert.ok(!fs.existsSync(pause),'missing editor')
        }):{status:'kept',archive:path.basename(keepCurrent(room,names))}
        Object.assign(event,saved)
        text=reports[saved.status]
      }
    }
    event.state=fingerprint(role==='build'?inspect(room,names):snapshot)
    fs.appendFileSync(audit,JSON.stringify(event)+'\n')
    return text
  }
}

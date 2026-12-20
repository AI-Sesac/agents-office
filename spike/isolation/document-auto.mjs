// 제한된 한국어 문장만 인식한다. 인용한 내용과 모델 답변은 권한의 근거가 되지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {start} from './document-batch.mjs'

export function latest(room){
  const db=new DatabaseSync(path.resolve(room,'../../office.db'),{readOnly:true})
  try{
    const rows=db.prepare(`SELECT m.id,m.author,m.body,m.reply_to FROM messages m JOIN rooms r ON r.id=m.room_id
      WHERE r.mode='solo' AND r.folder=? AND m.seq=(SELECT max(seq) FROM messages WHERE room_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM attachments WHERE message_id=m.id)`).all(room)
    assert.ok(rows.length===1 && rows[0].author==='user' && rows[0].reply_to===null)
    return rows[0]
  }finally{db.close()}
}

const title='([가-힣a-zA-Z0-9_-][가-힣a-zA-Z0-9_ -]{0,39}?)'
const create=new RegExp("^"+title+"(?:(?:과|와) "+title+")?(?:을|를) (각각 )?새 문서로 (?:만들어|작성해) ?줘[.]? 내용은 '[^'\\r\\n]{1,400}'[.]?$")
const edit=new RegExp("^"+title+"의 '([^'\\r\\n]{1,80})'(?:만|을|를) '([^'\\r\\n]{1,80})'(?:으)?로 (?:고쳐|바꿔) ?줘[.]?$")
const sum=new RegExp('^'+title+'[.]txt(?:를|을) (?:합산|계산)해서 '+title+'[.]csv의 금액을 (?:고쳐|갱신해) ?줘[.]?$')
const remove=new RegExp('^'+title+'[.](txt|md)(?:을|를) (?:지워|삭제해) ?줘[.]?$')
const hold={kind:'hold',answer:'대상이나 변경 내용을 하나로 정할 수 없어 파일을 그대로 두었습니다.'}
const key=s=>s.normalize('NFC').toLowerCase()

export function decide(room,body){
  const names=fs.readdirSync(room)
  const make=body.match(create)
  if(make){
    if(!!make[2]!==!!make[3] || make.slice(1,3).some(t=>t && /[과와] /.test(t))) return hold
    const targets=make.slice(1,3).filter(Boolean).map(s=>s+'.txt')
    const keys=targets.map(key)
    if(new Set(keys).size!==keys.length || names.some(s=>keys.includes(key(s)))) return hold
    return {kind:'create',targets,grant:start(room,[],targets.length)}
  }
  const change=body.match(edit)
  if(change){
    const [,title,from,to]=change
    const matches=names.filter(n=>key(path.parse(n).name)===key(title))
    if(matches.length!==1 || !/\.(txt|md)$/.test(matches[0]) || from===to) return hold
    const grant=start(room,matches)
    const text=grant.inputs[0].before.body
    const parts=text.split(from)
    if(parts.length!==2 || text.indexOf(from)!==text.lastIndexOf(from)) return hold
    if((/\p{N}$/u.test(parts[0]) && /^\p{N}/u.test(from)) ||
       (/\p{N}$/u.test(from) && /^\p{N}/u.test(parts[1]))) return hold
    return {kind:'edit',targets:matches,expected:parts.join(to),grant}
  }
  const calc=body.match(sum)
  if(calc){
    const input=calc[1]+'.txt',out=calc[2]+'.csv'
    if(!names.includes(input)||!names.includes(out)) return hold
    const grant=start(room,[input,out])
    if(!/^\d{1,10}(\n\d{1,10}){0,99}$/.test(grant.inputs[0].before.body) ||
       !/^금액\n\d{1,12}$/.test(grant.inputs[1].before.body)) return hold
    return {kind:'sum',targets:[out],grant}
  }
  const del=body.match(remove)
  if(del){
    const name=del[1]+'.'+del[2]
    if(names.includes(name)){
      start(room,[name])
      return {kind:'delete',answer:'삭제 전에 확인해 주세요.\n<confirm kind="delete" summary="문서를 삭제할까요?">'+name+'</confirm>'}
    }
  }
  return hold
}

export function check(scope,proposal){
  assert.deepEqual(proposal.files.map(f=>f.name).sort(),[...scope.targets].sort())
  if(scope.kind==='edit') assert.equal(proposal.files[0].body,scope.expected)
}

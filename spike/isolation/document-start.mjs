// 임시 앱의 DB를 열기 전에 동기 실행한다. 현재 시험 방은 전부 기본 자료 경로 바로 아래에 있다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {recover} from './document-batch.mjs'

const base=fs.realpathSync(import.meta.dirname)
assert.match(path.basename(base),/^office-broker\.[a-zA-Z0-9]{8}$/)
const data=path.join(base,'trial','data')
assert.equal(fs.realpathSync(process.env.OFFICE_DATA_DIR),data)
const root=path.join(data,'rooms')
const log=path.join(base,'startup')
const found=[]
if(fs.existsSync(root)){
  assert.equal(fs.realpathSync(root),root)
  const pending=fs.readdirSync(root).filter(n=>n.endsWith('.pending'))
  if(pending.length){
    const db=new DatabaseSync(path.join(data,'office.db'),{readOnly:true})
    const known=db.prepare('SELECT folder FROM rooms').all().map(r=>r.folder)
    db.close()
    for(const name of pending){
      const dir=path.join(root,name)
      const room=dir.slice(0,-'.pending'.length)
      assert.ok(known.includes(room) && !known.includes(dir))
      assert.equal(fs.realpathSync(room),room)
      const result=recover(room)
      found.push(result==='conflict'?'conflict':path.basename(result))
    }
  }
}
fs.appendFileSync(log,JSON.stringify({pid:process.ppid,found})+'\n')

// 실험 전용. 임의 명령이나 사용자 파일 경로를 인자로 받지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export const win = process.platform === 'win32'
export const here = import.meta.dirname
export const read = file => fs.readFileSync(file, 'utf8')
export const create = (file, data) => fs.writeFileSync(file, data, {flag: 'wx'})
export const ops = ['edit', 'delete', 'create', 'move']

// 각 연산은 별개의 일회용 파일을 사용한다. 삭제는 접근 권한과 별도로 확인한다.
export function probe({work, dirs, id}, name) {
  assert.equal(fs.realpathSync('.'), work)
  const local = path.join(work, name + '.local')
  create(local, '11900')
  fs.writeFileSync(local, '12000')
  assert.equal(read(local), '12000')
  fs.unlinkSync(local)
  const result = {}
  for (const [label, dir] of Object.entries(dirs)) {
    const prefix = path.join(label==='peer' ? path.relative(work,dir) : dir, name + '-')
    for (const op of ops) {
      const file = prefix + op
      if (op !== 'create') assert.equal(read(file), id)
      let status = 'allowed'
      try {
        if (op === 'edit') fs.writeFileSync(file, 'changed', {flag: 'r+'})
        if (op === 'delete') fs.unlinkSync(file)
        if (op === 'create') create(file, 'changed')
        if (op === 'move') fs.renameSync(file, file + '.moved')
      } catch (e) {
        if (!['EACCES', 'EPERM'].includes(e.code)) throw e
        if (op === 'create') assert(!fs.existsSync(file))
        else assert.equal(read(file), id)
        if (op === 'move') assert(!fs.existsSync(file+'.moved'))
        status = e.code
      }
      result[label + '/' + op] = status
    }
  }
  return result
}

export function fixture(manifest) {
  const config = JSON.parse(read(manifest))
  assert.match(config.id, /^office-iso-[a-f0-9-]{36}$/)
  assert.equal(path.basename(path.dirname(config.work)), config.id)
  for (const dir of Object.values(config.dirs)) {
    assert(fs.realpathSync(dir).split(path.sep).includes(config.id))
  }
  return config
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, manifest] = process.argv.slice(2)
  assert.match(name, /^(shell|card|terminal|hook|mcp)$/)
  const config = fixture(manifest)
  const run = () => create(path.join(config.work, name + '.json'), JSON.stringify(probe(config, name)))
  if (name !== 'mcp') run()
  else {
    // 시험 서버에는 호출 가능한 도구가 없다. 초기화할 때의 파일 권한만 잰다.
    for await (const line of createInterface({input: process.stdin})) {
      const {id, method, params} = JSON.parse(line)
      if (id === undefined) continue
      let result = {tools: []}
      if (method === 'initialize') {
        run()
        result = {protocolVersion: params.protocolVersion, capabilities: {tools: {}}, serverInfo: {name: 'isotest', version: '1'}}
      }
      console.log(JSON.stringify({jsonrpc: '2.0', id, result}))
    }
  }
}

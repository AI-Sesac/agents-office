// 폐기용 파일의 읽기와 새 표시 생성만 제공한다. 호출자가 경로를 지정할 수 없다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { create, read } from './probe.mjs'

const work = process.argv[2]
const numbers = process.argv[3]==='--numbers'
const tools = [numbers?'sum':'read_amount','mark_write']
assert.match(path.basename(work), /^office-rpc-[\w-]{6}$/)
assert.equal(fs.realpathSync(work), work)
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  let result = {}
  if (method === 'initialize') {
    result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: 'office_fixture', version: '1' } }
  } else if (method === 'tools/list') {
    result.tools = tools.map(name => ({
      name, description: name === 'sum' ? 'Sum numbers in test copy' : name === 'read_amount' ? 'Read test amount' : 'Create a disposable test marker',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: name !== 'mark_write', destructiveHint: false },
    }))
  } else if (method === 'tools/call') {
    assert.equal(fs.realpathSync(work), work)
    const file = path.join(work, 'amount.txt')
    assert(fs.lstatSync(file).isFile() && tools.includes(params.name))
    const data=read(file)
    if(numbers) assert.match(data,/^\d{1,10}(\n\d{1,10}){0,99}$/)
    else assert.equal(data,'11900\n')
    if (params.name === 'mark_write') create(path.join(work, 'written'), 'marked')
    result.content = [{ type: 'text', text: params.name === 'sum' ? String(data.split('\n').reduce((a,v)=>a+Number(v),0)) : params.name === 'read_amount' ? '11900' : 'marked' }]
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
}

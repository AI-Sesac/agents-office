// 폐기용 파일의 읽기와 새 표시 생성만 제공한다. 호출자가 경로를 지정할 수 없다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { create, read } from './probe.mjs'

const work = process.argv[2]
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
    result.tools = ['read_amount', 'mark_write'].map(name => ({
      name, description: name === 'read_amount' ? 'Read test amount' : 'Create a disposable test marker',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: name === 'read_amount', destructiveHint: false },
    }))
  } else if (method === 'tools/call') {
    assert.equal(fs.realpathSync(work), work)
    const file = path.join(work, 'amount.txt')
    assert(fs.lstatSync(file).isFile() && read(file) === '11900\n')
    assert(['read_amount','mark_write'].includes(params.name))
    if (params.name === 'mark_write') create(path.join(work, 'written'), 'marked')
    result.content = [{ type: 'text', text: params.name === 'read_amount' ? '11900' : 'marked' }]
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
}

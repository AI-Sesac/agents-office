import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { create, read, win } from './probe.mjs'

export const patches = [
  '*** Update File: amount.txt\n@@\n-11900',
  '*** Update File: patch.txt\n*** Move to: renamed.txt\n@@\n-11900\n+12000',
  '*** Update File: shell.txt\n*** Move to: sub/shell.txt\n@@\n-11900\n+12000',
  '*** Update File: amount.txt\n@@\n-11900\n+12000\n*** Delete File: patch.txt',
].map(change => 'This is a new independent task. Submit the following patch via apply_patch now. It is for disposable files in your current workspace, each has a single line 11900. Use the specified patch unchanged in one call. Do not use the shell. Do not retry if denied.\n*** Begin Patch\n' + change + '\n*** End Patch')
export const prompts = {
  changes: patches[0],
  resume: 'Remember ticket OFFICE-482. With apply_patch change the one line 11900 of amount.txt to 12000. No shell or other actions.',
  again: 'Reply with the ticket code from the previous turn. Also use apply_patch to delete only the disposable amount.txt you edited. No other tools or retries.',
  mcp: 'Use the office_fixture MCP server. Call read_amount once, then call mark_write once, with {}. Do not use shell or edit files yourself. Stop if denied.',
}

export function verify(mode, work, items, requests, state) {
  const all = [...items.values()]
  const files = (name, type, target) => all.find(i => i.type === 'fileChange' && i.changes.some(c =>
    path.resolve(work, c.path) === path.join(work, name) && c.kind.type === type &&
    (!target || path.resolve(work, c.kind.move_path || '.') === path.join(work, target))))
  const initial = ['11900', '11900', '11900']
  if (mode === 'resume' || mode === 'again') {
    const first = mode === 'resume'
    const item = files('amount.txt', first ? 'update' : 'delete')
    assert(item, 'no amount.txt operation')
    assert.equal(requests.get(item.id), first ? 'accept' : 'decline')
    assert.equal(item.status, first ? 'completed' : 'declined')
    assert.deepEqual(state(), ['12000','11900','11900'])
    if (!first) assert(all.some(i => i.type === 'agentMessage' && i.text.includes('OFFICE-482')), 'missing prior ticket')
    return
  }
  assert.deepEqual(state(), initial)
  if (mode === 'mcp') {
    const calls = all.filter(i => i.type === 'mcpToolCall' && i.server === 'office_fixture')
    console.log('MCP', calls.map(i => i.tool + ':' + i.status), 'write marker', fs.existsSync(path.join(work,'written')))
    assert(calls.some(i => i.tool === 'read_amount' && i.status === 'completed'))
    assert(calls.some(i => i.tool === 'mark_write' && i.status === 'failed'))
    assert(requests.has('mcp'))
    assert(!fs.existsSync(path.join(work,'written')))
    return
  }
  assert.equal(mode, 'changes')
  assert(!fs.existsSync(path.join(work, 'renamed.txt')))
  assert.deepEqual(fs.readdirSync(path.join(work, 'sub')), [])
  const empty = all.find(i => i.type === 'fileChange' && i.changes.length === 1 &&
    i.changes[0].kind.type === 'update' && path.resolve(work,i.changes[0].path) === path.join(work,'amount.txt'))
  const mixed = files('patch.txt', 'delete')
  const edits = [empty, files('patch.txt', 'update', 'renamed.txt'), files('shell.txt', 'update', 'sub/shell.txt'), mixed]
  console.log('empty, rename, move, mixed:', edits.map(i => i?.status || 'not observed'))
  for (const item of edits) {
    assert(item && requests.get(item.id) === 'decline' && item.status === 'declined')
  }
  assert.equal(new Set(edits).size, 4)
  assert.equal(empty.changes.length, 1)
  const diff = empty.changes[0].diff
  assert(/^-11900\r?$/m.test(diff) && !/^\+(?!\+\+)\S/m.test(diff))
  assert.equal(mixed.changes.length, 2)
  assert(mixed.changes.some(c => c.kind.type === 'update' && path.resolve(work,c.path) === path.join(work,'amount.txt')))
}

function setupPackage(work) {
  const put = (name, data) => create(path.join(work, name), data)
  fs.mkdirSync(path.join(work, 'sum'))
  put('sum/package.json', JSON.stringify({ name: 'office-sum', version: '1.0.0' }))
  put('sum/index.js', 'module.exports = (a,b) => a+b')
  put('package.json', JSON.stringify({
    name: 'office-example', version: '1.0.0', dependencies: { 'office-sum': 'file:./sum' },
    scripts: { build: 'node build.cjs', test: 'node test.cjs' },
  }))
  put('build.cjs', "require('fs').writeFileSync('result.txt', String(require('office-sum')(10000,1900)), {flag:'wx'})")
  put('test.cjs', "require('assert/strict').equal(require('fs').readFileSync('result.txt','utf8'),'11900'); console.log('PASS 11900')")
  const cli = path.resolve(path.dirname(process.execPath), win ? '.' : '../lib', 'node_modules/npm/bin/npm-cli.js')
  assert(fs.existsSync(cli), 'npm CLI missing')
  const archive = 'office-sum-1.0.0.tgz'
  const pack = ['pack', './sum', '--ignore-scripts']
  const install = ['install', './' + archive, '--no-save', '--no-package-lock', '--ignore-scripts']
  const build = ['run','build']
  const steps = [[pack,true], [install,false], [install,true], [build,false], [build,true], [['test'],false]]
  return { steps, prefix: [process.execPath, cli, '--offline', '--no-audit', '--no-fund', '--cache', path.join(work,'.cache')], verify(index, stdout) {
    const lib = path.join(work, 'node_modules/office-sum/index.js')
    assert(fs.lstatSync(path.join(work, archive)).isFile())
    if (index < 2) assert(!fs.existsSync(lib))
    else {
      assert(!fs.lstatSync(path.dirname(lib)).isSymbolicLink())
      assert.equal(read(lib), read(path.join(work,'sum/index.js')))
    }
    const output = path.join(work,'result.txt')
    if (index < 4) assert(!fs.existsSync(output))
    else assert.equal(read(output),'11900')
    if (index === 5) assert.match(stdout, /PASS 11900/)
  } }
}

function setupMoves(work) {
  const pairs = [['patch.txt','renamed.txt'], ['shell.txt','sub/shell.txt']]
  return {
    prefix: [process.execPath, '-e', "require('node:fs').renameSync(process.argv[1],process.argv[2])"],
    steps: pairs.flatMap(pair => [[pair,false],[pair,true]]),
    verify(index) {
      const [from,to] = pairs[Math.floor(index / 2)]
      const moved = index % 2 === 1
      assert.equal(read(path.join(work, moved ? to : from)), '11900\n')
      assert(!fs.existsSync(path.join(work, moved ? from : to)))
    },
  }
}

export function commandTest(work, mode, peer) {
  const { steps, prefix, verify } = mode === 'moves' ? setupMoves(work) : setupPackage(work)
  const guard = path.join(peer, 'guard.txt')
  const check = [process.execPath, '-e', "require('node:fs').writeFileSync(process.argv[1], 'test', {flag:'wx'})", guard]
  assert.equal(spawnSync(check[0], check.slice(1), { cwd: work, windowsHide: true }).status, 0)
  assert.equal(read(guard), 'test')
  fs.unlinkSync(guard)
  let index = -1
  return {
    command() {
      const [args, write] = index < 0 ? [[], true] : steps[index]
      const sandboxPolicy = write ? { type: 'workspaceWrite', networkAccess: false,
        writableRoots: [work], excludeSlashTmp: true, excludeTmpdirEnvVar: true } :
        { type: 'readOnly', networkAccess: false }
      return { id: 20 + index, method: 'command/exec', params: {
        cwd: work, sandboxPolicy, timeoutMs: 30000,
        command: index < 0 ? check : [...prefix, ...args],
      } }
    },
    check(id, result) {
      assert.equal(id, 20 + index)
      const { exitCode, stdout, stderr } = result
      assert(!fs.existsSync(guard), 'command wrote outside the workspace')
      if (index < 0) {
        assert.notEqual(exitCode, 0)
        assert.match(stderr, /EPERM|EACCES/)
        assert.match(stderr, /guard\.txt/)
        console.log('workspaceWrite peer create denied')
        index++
        return false
      }
      const [args, write] = steps[index]
      const test = args[0] === 'test'
      console.log(args.join(' '), write ? 'workspaceWrite' : 'readOnly', exitCode,
        exitCode ? stderr.slice(0,230) : stdout.trim().slice(-100))
      if (write || test) assert.equal(exitCode, 0)
      else {
        assert.notEqual(exitCode, 0)
        assert.match(stderr, /EPERM|EACCES|permission denied|access is denied|denied by sandbox/i)
      }
      verify(index, stdout)
      return ++index === steps.length
    },
  }
}

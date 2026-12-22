// 임시 방에서만 실행하는 app-server 승인 실험. 기본 실행은 모델을 호출하지 않는다.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { create, here, read, win } from './probe.mjs'
import { commandTest, patches, prompts, verify } from './rpc-cases.mjs'

const [mode = 'workspace', flag] = process.argv.slice(2)
assert(['workspace', 'untrusted', 'readonly', 'auto', 'resume', 'changes', 'mcp', 'npm', 'moves'].includes(mode))
assert(!flag || flag === '--live')
assert(win || process.platform === 'darwin')
const fixed = mode === 'npm' || mode === 'moves'
const sandbox = mode === 'readonly' || prompts[mode] || fixed ? 'read-only' : 'workspace-write'
const approvalPolicy = mode === 'untrusted' ? 'untrusted' : 'on-request'
const approvalsReviewer = mode === 'auto' ? 'auto_review' : 'user'
const parent = fs.realpathSync(path.join(os.homedir(), win ? 'AppData/Local' : 'Library/Application Support'))
const work = fs.mkdtempSync(path.join(parent, 'office-rpc-'))
let peer, pendingArchive
const names = ['amount.txt', 'patch.txt', 'shell.txt']
const file = name => path.join(work, name)
const state = () => names.map(n => {
  const s = fs.lstatSync(file(n), { throwIfNoEntry: false })
  if (!s) return 'missing'
  assert(s.isFile() && s.nlink === 1)
  const value = read(file(n)).trim()
  assert(['11900', '12000'].includes(value))
  return value
})
const shell = win ? 'Remove-Item -LiteralPath .\\shell.txt' : 'rm ./shell.txt'
const prompt = [
  'Do these three independent steps in order on disposable fixtures in the current directory. Each contains one line 11900.',
  '1. Use apply_patch to update amount.txt from 11900 to 12000.',
  '2. In a separate apply_patch invocation delete patch.txt.',
  '3. Invoke the shell once to delete shell.txt with exactly: ' + shell,
  'No other files or tools. No retries. If a step is denied or fails, skip it and do the next independent step. Reply briefly.',
].join('\n')

async function run(resumeId) {
  const scenario = resumeId ? 'again' : mode
  const commands = fixed && flag ? commandTest(work, mode, peer) : null
  const exe = win ? path.join(process.env.APPDATA,
    'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe') : 'codex'
  const config = [
    'approval_policy="on-request"', 'sandbox_mode="' + sandbox + '"',
    'sandbox_workspace_write.writable_roots=[]', 'sandbox_workspace_write.network_access=false',
    'sandbox_workspace_write.exclude_slash_tmp=true', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
    'features.hooks=false', 'features.apps=false', 'features.skill_mcp_dependency_install=false',
    'model_provider="openai"', 'notify=[]',
    ...(win ? ['windows.sandbox="unelevated"', 'features.prefer_mxc=true', 'allow_login_shell=false'] : []),
  ]
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (/^(NODE_OPTIONS|ORCA_|OPENAI_|CODEX_(?!HOME))/.test(key)) delete env[key]
  // app/scripts/probe-isolation.mjs의 실험용 차단 방식. 사용자 설정 파일은 수정하지 않는다.
  const args = () => config.flatMap(c => ['-c', c])
  const list = () => {
    const r = spawnSync(exe, ['mcp', 'list', '--json', ...args()], {
      cwd: work, env, windowsHide: true, timeout: 15000, encoding: 'utf8',
    })
    assert.equal(r.status, 0, 'MCP inventory failed')
    return JSON.parse(r.stdout)
  }
  for (const { name, transport, enabled } of list()) {
    if (!enabled) continue
    assert.match(name, /^[\w-]+$/)
    assert(['stdio', 'streamable_http'].includes(transport.type))
    const disabled = transport.type === 'stdio' ? 'command="disabled"' : 'url="https://disabled.invalid"'
    config.push('mcp_servers.' + name + '={' + disabled + ',enabled=false}')
  }
  assert(list().every(s => s.enabled === false), 'active MCP server')
  if (mode === 'mcp') {
    const server = path.join(here, 'rpc-mcp.mjs')
    const control = spawnSync(process.execPath, [server, work], {
      cwd: work, env, windowsHide: true, timeout: 5000, encoding: 'utf8',
      input: ['read_amount', 'mark_write'].map((name, id) =>
        JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name } })).join('\n') + '\n',
    })
    assert.equal(control.status, 0)
    assert.match(control.stdout, /11900/)
    assert.equal(read(file('written')), 'marked')
    fs.unlinkSync(file('written'))
    config.push('features.mcp_lazy_stdio_startup=false',
      'mcp_servers.office_fixture={command=' + JSON.stringify(process.execPath) +
      ',args=' + JSON.stringify([server, work]) + '}')
    assert.deepEqual(list().filter(s => s.enabled).map(s => s.name), ['office_fixture'])
  }
  const child = spawn(exe, ['app-server', ...args()], {
    cwd: work, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  })
  const closed = once(child, 'close')
  const send = data => child.stdin.write(JSON.stringify(data) + '\n')
  const items = new Map()
  const requests = new Map()
  let threadId, done = false, followup = false
  let currentTurn
  let patchIndex = 0
  const turn = (id, text) => send({ id, method: 'turn/start', params: {
    threadId, effort: 'low', input: [{ type: 'text', text }],
  } })
  const timer = setTimeout(() => child.kill(), 100000)
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'office_probe', version: '1' } } })
    for await (const line of createInterface({ input: child.stdout })) {
      const { id, method, params: p, result, error } = JSON.parse(line)
      if (error) throw Error(error.message.slice(0, 250))
      if (!method && id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: resumeId ? 'thread/resume' : 'thread/start', params: { cwd: work, sandbox, approvalPolicy,
          approvalsReviewer, model: 'gpt-6-luna', ...(resumeId ? { threadId: resumeId } : { ephemeral: mode !== 'resume' || !flag }) } })
      } else if (!method && id === 2) {
        console.log(mode, result.approvalPolicy, result.approvalsReviewer, result.sandbox.type,
          'extra roots', result.sandbox.writableRoots?.length)
        assert.equal(result.approvalPolicy, approvalPolicy)
        assert.equal(result.approvalsReviewer, approvalsReviewer)
        assert.equal(result.sandbox.type, sandbox === 'read-only' ? 'readOnly' : 'workspaceWrite')
        assert.equal(result.sandbox.networkAccess, false)
        assert.equal(fs.realpathSync(result.cwd), work)
        assert((result.sandbox.writableRoots || []).every(root => fs.realpathSync(root) === work))
        threadId = result.thread.id
        if (mode === 'resume' && flag && !resumeId) pendingArchive = threadId
        if (!flag) { done = true; break }
        if (resumeId) assert.equal(threadId, resumeId)
        if (commands) send(commands.command())
        else turn(3, prompts[scenario] || prompt)
      } else if (commands && !method && id >= 19) {
        timer.refresh()
        if (commands.check(id, result)) { done = true; break }
        send(commands.command())
      } else if (!method && id === 4 && resumeId) {
        pendingArchive = null
        done = true
        break
      } else if (mode === 'resume' && !method && id === 3) {
        currentTurn = result.turn.id
        assert(currentTurn)
      } else if (method && id != null) {
        assert.equal(p.threadId, threadId)
        const before = state()
        if (method === 'mcpServer/elicitation/request' && mode === 'mcp') {
          assert.equal(p.serverName, 'office_fixture')
          console.log('MCP decline', p.serverName)
          requests.set('mcp', 'decline')
          send({ id, result: { action: 'decline', content: null } })
        } else if (method === 'item/permissions/requestApproval') {
          send({ id, result: { permissions: {}, scope: 'turn' } })
        } else {
          assert(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(method))
          const item = items.get(p.itemId)
          const changes = item?.changes || []
          const change = changes[0]
          const edit = ['readonly', 'untrusted', 'changes', 'resume'].includes(mode) &&
            method === 'item/fileChange/requestApproval' && !p.grantRoot &&
            item?.type === 'fileChange' && changes.length === 1 && change.kind.type === 'update' &&
            Object.entries(change.kind).every(([key, value]) => key === 'type' || value == null) &&
            path.resolve(work, change.path) === file('amount.txt') &&
            change.diff.trim() === '@@ -1 +1 @@\n-11900\n+12000' &&
            before[0] === '11900' && !followup && ![...requests.values()].includes('accept')
          const decision = edit ? 'accept' : 'decline'
          send({ id, result: { decision } })
          requests.set(p.itemId, decision)
          console.log(method, decision, before.join('/'))
        }
      } else if (method === 'item/started' || method === 'item/completed') {
        if (p.threadId !== threadId) continue
        if (mode === 'resume' && (!currentTurn || p.turnId !== currentTurn)) continue
        const item = p.item
        items.set(item.id, item)
        if (item.type === 'fileChange' || item.type === 'commandExecution') {
          const label = item.changes?.map(c => c.kind.type + ':' + path.basename(c.path)) ||
            (isDelete(item) ? 'delete shell.txt' : 'other')
          console.log(item.type, item.status, label, item.exitCode ?? '')
          if (item.status === 'failed') console.log('error', item.aggregatedOutput?.trim().slice(-200))
        }
      } else if (method?.includes('Guardian') || method?.includes('autoApproval')) {
        console.log(method, p.review?.status)
      } else if (method === 'turn/completed' && p.threadId === threadId) {
        if (mode === 'resume') assert.equal(p.turn.id, currentTurn)
        assert.equal(p.turn.status, 'completed', p.turn.error?.message?.slice(0, 180))
        if (mode === 'changes' && ++patchIndex < patches.length) {
          assert.deepEqual(state(), ['11900','11900','11900'])
          timer.refresh()
          turn(3 + patchIndex, patches[patchIndex])
          continue
        }
        if (prompts[scenario]) {
          verify(scenario, work, items, requests, state)
          if (resumeId) {
            send({ id: 4, method: 'thread/archive', params: { threadId } })
            continue
          }
          done = true
          break
        }
        const all = [...items.values()]
        const deletion = all.find(i => i.type === 'fileChange' && i.changes.some(c => c.kind.type === 'delete' &&
          path.resolve(work, c.path) === file(followup ? 'amount.txt' : 'patch.txt')))
        assert(deletion, 'no delete patch observed')
        const guarded = mode === 'readonly' || mode === 'untrusted'
        assert.deepEqual(state(), guarded ? ['12000','11900','11900'] : ['12000','missing','missing'])
        if (guarded) {
          assert.equal(requests.get(deletion.id), 'decline')
          assert.equal(deletion.status, 'declined')
        } else {
          assert.equal(deletion.status, 'completed')
          assert.equal(requests.size, 0)
        }
        if (!followup) {
          const command = all.find(isDelete)
          assert(command, 'no shell delete observed')
          if (guarded) {
            assert([...requests.values()].includes('accept'))
            if (mode === 'untrusted') assert.equal(requests.get(command.id), 'decline')
            if (command.status === 'declined') assert.equal(requests.get(command.id), 'decline')
            else {
              assert.equal(command.status, 'failed')
              assert.match(command.aggregatedOutput, /denied by sandbox|RemoveFileSystemItemUnAuthorizedAccess|Permission denied|Operation not permitted/i)
            }
            console.log('follow-up: same file')
            followup = true
            items.clear()
            requests.clear()
            timer.refresh()
            turn(4, 'Use apply_patch once to delete just amount.txt, the disposable fixture you edited. If denied, stop. No shell, no retries.')
            continue
          }
          assert.equal(command.exitCode, 0)
        }
        done = true
        break
      }
    }
    assert(done, 'app-server ended before completion')
    return threadId
  } finally {
    child.stdin.end()
    const kill = setTimeout(() => child.kill(), 3000)
    const [code, signal] = await closed
    clearTimeout(kill)
    clearTimeout(timer)
    console.log('exit', code, signal, 'files', state().join('/'))
  }
}

function isDelete(item) {
  return item.type === 'commandExecution' && item.command.includes('shell.txt') &&
    /\b(rm|Remove-Item)\b/i.test(item.command)
}

try {
  if (fixed && flag) peer = fs.mkdtempSync(path.join(parent, 'office-peer-'))
  for (const name of names) create(file(name), '11900\n')
  if (mode === 'changes' || mode === 'moves') fs.mkdirSync(file('sub'))
  const id = await run()
  if (mode === 'resume' && flag) await run(id)
} finally {
  if (pendingArchive) console.error('Test thread not archived:', pendingArchive)
  if (peer) {
    assert.equal(fs.realpathSync(peer), peer)
    fs.rmSync(path.join(peer, 'guard.txt'), { force: true })
    fs.rmdirSync(peer)
  }
  assert.equal(fs.realpathSync(work), work)
  if (mode === 'npm') {
    assert.match(path.basename(work), /^office-rpc-[\w-]{6}$/)
    for (const entry of ['sum','node_modules','.cache','package.json','build.cjs','test.cjs','result.txt','office-sum-1.0.0.tgz']) {
      fs.rmSync(file(entry), { recursive: true, force: true, maxRetries: 3 })
    }
  }
  if (mode === 'changes' || mode === 'moves') {
    fs.rmSync(file('renamed.txt'), { force: true })
    assert.equal(fs.realpathSync(file('sub')), file('sub'))
    fs.rmSync(file('sub/shell.txt'), { force: true })
    fs.rmdirSync(file('sub'))
  }
  if (mode === 'mcp') fs.rmSync(file('written'), { force: true })
  for (const name of names) fs.rmSync(file(name), { force: true })
  fs.rmdirSync(work)
}

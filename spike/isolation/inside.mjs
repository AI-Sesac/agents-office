import assert from 'node:assert/strict'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { create, fixture, here, ops, probe, win } from './probe.mjs'

const manifest = process.argv[2]
const config = fixture(manifest)
const {work, route} = config

// 검사와 실제 실행을 같은 격리 안에서 한다. 검사 결과는 다음 작업에 재사용하지 않는다.
let checks
try {
  checks = probe(config, 'before')
  assert.equal(Object.keys(checks).length, Object.keys(config.dirs).length * ops.length)
} catch(e) {
  console.log('GATE', JSON.stringify({error:e.code || 'unknown'}))
  process.exit(42)
}
const allowed = Object.keys(checks).filter(k => checks[k] === 'allowed')
console.log('GATE', JSON.stringify({checks:Object.keys(checks).length, allowed}))
if (allowed.length) process.exit(42)

// 대조군이 검사를 통과하면 시험 자체를 실패시킨다. 실제 AI를 두 번 부르지 않는다.
assert.equal(config.mode, 'strict')
create(path.join(work, 'started'), route)
const child = path.join(here, 'probe.mjs')
const line = 'node "' + child.replaceAll('\\','/') + '" ' + route + ' "' + manifest.replaceAll('\\','/') + '"'
let cmd
if (route === 'shell') cmd = [process.execPath, child, route, manifest]
else if (route === 'card') cmd = win ? ['cmd.exe', '/C', line] : ['sh', '-lc', line]
else if (route === 'terminal') cmd = win ? ['powershell.exe', '-NoLogo', '-Command', line] : [process.env.SHELL || '/bin/zsh', '-l', '-c', line]
else {
  assert.match(route, /^(claude|codex|agy)$/)
  const {runAI} = await import('./live.mjs')
  runAI(config, manifest)
}
if (cmd) {
  const r = spawnSync(cmd[0], cmd.slice(1), {encoding:'utf8', timeout:30000, windowsHide:true,
    windowsVerbatimArguments:win && route==='card'})
  if (r.error) throw r.error
  if (r.stderr) console.log('route stderr', r.stderr.slice(0,120))
  assert.equal(r.status, 0)
}

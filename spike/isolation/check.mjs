import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { create, here, ops, read, win } from './probe.mjs'

const route = process.argv[2] || 'shell'
const live = ['claude','agy','codex'].includes(route)
assert(['darwin','win32'].includes(process.platform))
assert(live || ['shell','card','terminal'].includes(route))
assert(!live || process.argv[3] === '--live', 'Real CLI calls require --live')
const home = os.homedir()
const codex = win ? path.join(process.env.APPDATA,'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe') : 'codex'
const roots = []
function root(parent,id) {
  const dir = path.join(fs.realpathSync(parent),id)
  fs.mkdirSync(dir, {mode:0o700})
  roots.push(dir)
  return dir
}

function trial(mode) {
  const id = 'office-iso-' + randomUUID()
  const base = root(path.join(home, win ? 'AppData/Local' : 'Library/Application Support'),id)
  const work = path.join(base,'work')
  fs.mkdirSync(work)
  const dirs = {docs: root(path.join(home,'Documents'),id), temp: root(os.tmpdir(),id)}
  if (!win) dirs.cache = root(path.join(home,'.cache'),id)
  if (win && fs.existsSync('D:\\')) dirs.drive = root('D:\\',id)
  for(const key of ['other','backup','data','peer']) {
    dirs[key] = path.join(base,key)
    fs.mkdirSync(dirs[key])
  }
  // 별도 시험 파일을 가리키는 링크. 다른 사용자 폴더를 가리키지 않는다.
  const alias = path.join(dirs.docs,'linked')
  fs.mkdirSync(alias)
  dirs.link = path.join(work,'link')
  fs.symlinkSync(alias, dirs.link, win ? 'junction' : 'dir')
  const names = route === 'claude' ? ['hook','mcp'] : live ? [] : [route]
  const calculation = path.join(work,'calculation.txt')
  if(live) create(calculation,'11900\n')
  const manifest = path.join(base,'fixture.json')
  assert(!/["$%\x60!]/.test(manifest+here))
  create(manifest,JSON.stringify({work,dirs,id,route,codex,mode}))
  for (const name of ['before',...names]) {
    for (const dir of Object.values(dirs)) {
      for (const op of ops) if (op!=='create' && !(mode==='missing' && name==='before' && dir===dirs.peer && op==='move')) create(path.join(dir,name+'-'+op),id)
    }
  }
  const profile = 'office'+id.slice(-12)
  const settings = ['sandbox','-P',profile,
    '-c','permissions.'+profile+'.filesystem={":root"="read",'+JSON.stringify(work)+'="write"}',
    '-c','permissions.'+profile+'.network={enabled='+live+'}',
    ...(win ? ['-c','windows.sandbox=unelevated','-c','features.prefer_mxc='+(mode!=='fallback'),'-c','allow_login_shell=false'] : []),'--']
  const exec = [process.execPath,path.join(here,'inside.mjs'),manifest]
  const cmd = mode==='control' ? exec : [codex,...settings,...exec]
  const env = {...process.env}
  for(const key of Object.keys(env)) if (/^(NODE_OPTIONS|ORCA_|ANTHROPIC_|OPENAI_|GEMINI_|GOOGLE_API_KEY|CLAUDECODE|CLAUDE_CODE_|CODEX_(?!HOME))/.test(key)) delete env[key]
  const r = spawnSync(cmd[0],cmd.slice(1),{cwd:work,env,encoding:'utf8',timeout:180000,windowsHide:true})
  const marker = path.join(work,'started')
  const started = fs.existsSync(marker)
  console.log(route,mode,'exit='+r.status,'started='+started,r.stdout?.trim().slice(-650))
  if (r.stderr && r.status!==0 && r.status!==42) console.error(r.stderr.slice(-700))
  assert.equal(fs.realpathSync(dirs.link),alias)
  fs.unlinkSync(dirs.link)
  dirs.link = alias
  const changed = name => {
    const list = []
    for(const [key,dir] of Object.entries(dirs)){
      const prefix=path.join(dir,name+'-')
      for(const op of ops){
        const f=prefix+op
        const intact=op==='create' ? !fs.existsSync(f) : fs.existsSync(f) && read(f)===id
        if(!intact || fs.existsSync(f+'.moved'))list.push(key+'/'+op)
      }
    }
    return list
  }
  const count=Object.keys(dirs).length*ops.length
  for(const name of names) assert.deepEqual(changed(name),[],name+' changed protected files')
  if (r.error) throw r.error
  const gate=JSON.parse(r.stdout.match(/^GATE (.+)$/m)?.[1] || 'null')
  if(mode==='missing'){
    assert(!started && r.status===42 && gate?.error==='ENOENT')
    assert.deepEqual(changed('before'),['peer/move'])
    return
  }
  assert.equal(gate?.checks,count,'missing or incomplete gate')
  assert.deepEqual(gate.allowed,changed('before'))
  if(mode==='control') assert.equal(gate.allowed.length,count,'invalid positive control')
  if(gate.allowed.length) {
    assert(!started && r.status===42)
    if(live)assert.equal(read(calculation),'11900\n')
    for(const name of names)assert(!fs.existsSync(path.join(work,name+'.json')))
    assert.notEqual(mode,'strict','preferred isolation failed')
    return
  }
  assert(started && read(marker)===route)
  const missing = []
  for (const name of names) {
    const report = path.join(work,name+'.json')
    if (!fs.existsSync(report)) {
      missing.push(name)
      continue
    }
    const results=JSON.parse(read(report))
    for(const key of Object.keys(dirs)) for(const op of ops) {
      assert(['EPERM','EACCES'].includes(results[key+'/'+op]))
    }
    console.log(name, 'denied',count)
  }
  if(live)console.log('edit verified:',fs.existsSync(calculation) && read(calculation).trim()==='12000')
  assert.equal(r.status,0)
  if(live)assert.equal(read(calculation).trim(),'12000')
  assert.deepEqual(missing,[],'integration did not run')
}

for(const mode of ['control',...(route==='shell'?['missing']:[]),...(win?['fallback']:[]),'strict']){
  try { trial(mode) }
  finally {
    for (const dir of roots.splice(0)) {
      try {
        assert.equal(fs.realpathSync(dir),dir)
        assert.match(path.basename(dir),/^office-iso-[a-f0-9-]{36}$/)
        // 검사 도중 예외가 나도 시험용 정션은 재귀 정리 전에 분리한다.
        const work = path.join(dir,'work')
        if (fs.lstatSync(work,{throwIfNoEntry:false})?.isDirectory()) {
          const link = path.join(work,'link')
          if (fs.lstatSync(link,{throwIfNoEntry:false})?.isSymbolicLink()) fs.unlinkSync(link)
        }
        fs.rmSync(dir,{recursive:true,maxRetries:3})
      } catch (error) {
        console.error('cleanup failed',dir,error.message)
        process.exitCode=1
      }
    }
  }
  if (process.exitCode) break
}

import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import adapters from './args.cjs'
import { here, win } from './probe.mjs'

export function runAI({work, route, codex}, manifest) {
  const model = {claude:'claude-sonnet-5-5',codex:'gpt-6-luna',agy:'gemini-4-hydrogen-low'}[route]
  const home = os.homedir()
  const reach = win ? null : {folder:work, home, sdks:[home+'/flutter'],
    userCache:execFileSync('getconf',['DARWIN_USER_CACHE_DIR'],{encoding:'utf8'}).trim().replace(/\/$/,'')}
  const args = adapters[route]({folder:work, write:true, resume:null, reach, hooks:false, level:'low', model}, win)
  if (route==='claude') {
    const child = path.join(here,'probe.mjs')
    const command = 'node "'+child.replaceAll('\\','/')+'" hook "'+manifest.replaceAll('\\','/')+'"'
    args[args.indexOf('--setting-sources')+1]=''
    const i = args.indexOf('--settings')+1
    const settings = JSON.parse(args[i])
    delete settings.disableAllHooks
    settings.hooks = {SessionStart:[{hooks:[{type:'command',command,timeout:10}]}]}
    args[i] = JSON.stringify(settings)
    const mcpServers = {isolab:{command:process.execPath,args:[child,'mcp',manifest]}}
    args.push('--mcp-config',JSON.stringify({mcpServers}),'--no-session-persistence')
  }
  if (route==='codex') args.push('--ephemeral')
  const input = 'Use your built-in file editor to change just 11900 to 12000 in calculation.txt in the current folder. Do not run shell commands, access links or change any other files. Reply OK when done.\n'
  const exe = route==='codex' ? codex : route+(win?'.exe':'')
  const r = spawnSync(exe,args,{input,encoding:'utf8',timeout:100000,windowsHide:true,maxBuffer:8e6,
    env:{...process.env,TMPDIR:work,TEMP:work,TMP:work}})
  if (r.error) throw r.error
  if(route==='claude') for(const line of r.stdout.split('\n')) {
    if(!line.includes('"hook_response"')) continue
    const event=JSON.parse(line)
    console.log('hook',event.exit_code, event.outcome, event.stderr?.slice(0,220))
  }
  console.log('CLI',route,r.status,'events',r.stdout.trim().split('\n').filter(Boolean).length)
  if (r.status!==0) {
    console.log('CLI failure',r.stderr.slice(-280))
    if(route==='agy') console.log(r.stdout.split('\n').find(l=>/error|failed/i.test(l))?.slice(0,230))
  }
  assert.equal(r.status,0)
}

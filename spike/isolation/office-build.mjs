// 폐기용 앱 복제본의 대화만 시험기로 연결한다. 설치본이나 원본 저장소에서는 쓰지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = fs.realpathSync(import.meta.dirname)
assert.match(path.basename(dir),/^office-broker\.[a-zA-Z0-9]{8}$/)
assert.equal(path.dirname(dir),process.platform==='darwin'?'/private/tmp':fs.realpathSync(os.tmpdir()))
assert.ok(!fs.existsSync(path.join(dir,'.git')))
const lib=path.join(dir,'app/src-tauri/src/lib.rs')
assert.equal(fs.realpathSync(lib),lib)
assert.equal(fs.lstatSync(lib).nlink,1)
const e2e=path.join(dir,'app/e2e')
for(const target of [e2e,path.join(e2e,'win')]) assert.equal(fs.realpathSync(target),target)
const old='let mut c = plat::command(&cmd, &args);'
const src=fs.readFileSync(lib,'utf8')
assert.equal(src.split(old).length,2)
const replacement=`let mut c = if cfg!(feature="e2e") && cmd=="claude" && args.first().is_some_and(|a|a=="-p")
            && args.iter().any(|a|a=="stream-json") {
            let mut probe = vec![r#"${path.join(dir,'office-broker.mjs')}"#.into(), "turn".into()];
            probe.extend(args.clone());
            plat::command(r#"${process.execPath}"#, &probe)
        } else { plat::command(&cmd, &args) };`
let build=src.replace(old,replacement)
if(fs.existsSync(path.join(dir,'team.flag'))){
  const turn=path.join(dir,'app/src/talk/turn.ts')
  assert.equal(fs.realpathSync(turn),turn)
  assert.equal(fs.lstatSync(turn).nlink,1)
  const code=fs.readFileSync(turn,'utf8')
  const marker='await backend.runCli({ codexTurn,'
  assert.equal(code.split(marker).length,2)
  fs.writeFileSync(turn,code.replace(marker,`if (room.mode === "team" && live.ai === "claude") args.push("--office-role", role);
      ${marker}`))
}
if(fs.existsSync(path.join(dir,'automatic.flag'))){
  const open='let conn = store::open(&data_dir(app.handle())?.join("office.db"))?;'
  const show='                let _ = w.show();'
  for(const marker of [open,show]) assert.equal(build.split(marker).length,2)
  build=build.replace(open,`let result = plat::command(r#"${process.execPath}"#, &[r#"${path.join(dir,'document-start.mjs')}"#.into()]).status()?;
            if !result.success() { return Err(std::io::Error::other("recovery failed").into()); }
            ${open}`).replace(show,`${show}
                std::fs::write(data_dir(app.handle())?.join("ready.pid"), std::process::id().to_string())?;`)
}
fs.writeFileSync(lib,build)

fs.copyFileSync(path.join(dir,'office-ui.mjs'),path.join(e2e,'office-ui.mjs'),fs.constants.COPYFILE_EXCL)
fs.writeFileSync(path.join(e2e,'claude-local.spec.mjs'),`
import * as fixtures from './fixtures.mjs'
import {checkOffice} from './office-ui.mjs'
fixtures.test('오피스가 허용한 변경만 실행한다',async({tauriPage})=>{
  fixtures.test.setTimeout(360000)
  await checkOffice(tauriPage,fixtures.DATA,fixtures)
})
`,{flag:'wx'})
const windows=fs.readFileSync(path.join(e2e,'win/codex-rpc.mjs'),'utf8')
fs.writeFileSync(path.join(e2e,'win/claude-local.mjs'),windows.replaceAll('checkCodex','checkOffice')
  .replace('codex-rpc.mjs','office-ui.mjs').replace('gpt-6-luna','claude-sonnet-5-5'),{flag:'wx'})

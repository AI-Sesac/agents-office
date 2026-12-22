// 실제 구독을 쓰는 독립 시험. 새 자료 폴더에서만 실행하며 카드를 승인하지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';

const ais = ['claude', 'codex', 'gemini'];
const models = { claude: 'claude-sonnet-5-5', codex: 'gpt-6-luna', gemini: 'gemini-4-hydrogen-low' };

// 다른 시각도 있으면 자동 판정을 보류하고 두 글을 따로 확인한다.
function changedTime(body) {
  assert.match(body,/오후\s*2시|(?<!\d)14:00/);
  const rest = body.replace(/오후\s*2시|(?<!\d)14:00/g,'');
  assert.doesNotMatch(rest,/\d\s*시(?!간)|\d:\d\d|\d\s*분(?!들)/,'다른 시각이 있어 별도 확인 필요');
  return body.replace(/(오후\s*)2시/g,(_,prefix)=>prefix+'3시').replace(/(?<!\d)14:00/g,'15:00');
}

export async function checkTeam(p, data, { inv, setText }) {
  const call = async (cmd, args = {}) => {
    const r = await inv(p, cmd, args);
    assert.ok('ok' in r, String(r.err));
    return r.ok;
  };
  const root = path.join(fs.realpathSync(data), 'rooms');
  assert.equal(await call('base_folder_default'), root);
  for (const ai of ais) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 60000);
  // 판정이 없어도 앱은 통과로 처리한다. 스트림에서 명시한 판정만 따로 센다.
  await p.evaluate(`window.__TAURI__.event.listen('cli-line', ({payload}) => {
    try {
      const e = JSON.parse(payload.line);
      const answer = e.event === 'result' ? e.result?.response : e.type === 'result' ? e.result :
        e.type === 'item.completed' && e.item?.type === 'agent_message' ? e.item.text : '';
      const verdict = String(answer).match(/<verdict>\\s*(pass|fix)\\s*<\\/verdict>/i);
      if (verdict) window.__reviews.push(verdict[1].toLowerCase());
    } catch {}
  }).then(() => true)`);
  // 다른 회사로 자료를 보내기 전의 확인을 누른다. 모델을 바꾸는 확인은 누르지 않는다.
  await p.evaluate(`(window.__sends ??= setInterval(() => document.querySelector('[data-ask="send"] [data-ask-ok]')?.click(), 200), true)`);
  const failed = [], exposed = [];
  for (const lead of ais) {
    if (process.env.OFFICE_TEAM_LEAD && process.env.OFFICE_TEAM_LEAD !== lead) continue;
    const i = ais.indexOf(lead);
    const roles = { lead, design: lead, build: ais[(i+1)%3], review: ais[(i+2)%3] };
    const daily = process.env.OFFICE_TEAM_DAILY === '1' ? await import('./daily-work.mjs') : null;
    const job = daily?.jobs[lead];
    const topic = (job?.output ?? '책모임') + ' ' + randomInt(100000, 999999);
    await p.click('#new-room');
    await p.click('#new-mode-team');
    await p.waitForFunction("document.querySelectorAll('.sheet [data-ai]:checked').length === 3", 10000);
    await setText(p, '#new-topic', topic);
    await p.click('#new-create');
    await p.waitForFunction(`document.querySelector('#topic')?.textContent === '${topic}'`, 10000);
    const list = () => call('room_list');
    const room = (await list()).find(r => r.topic === topic);
    const roomId = room.id;
    const byRole = f => Object.fromEntries(Object.entries(roles).map(([role,ai]) => [role,f(ai)]));
    await call('room_team_set', {roomId, ais:room.ais, roles, models:byRole(ai=>models[ai]), levels:byRole(()=>'low')});
    assert.deepEqual((await list()).find(r => r.id === roomId).roles, roles);
    const dir = fs.realpathSync(room.folder);
    assert.equal(path.dirname(dir), root);
    const file = name => path.join(dir,name+'.txt');
    const read = name => {
      const st = fs.lstatSync(file(name));
      assert.ok(st.isFile() && st.nlink === 1 && st.size < 32768);
      return fs.readFileSync(file(name),'utf8').replace(/\r\n/g,'\n');
    };
    const place = '나무방 ' + randomInt(310, 399) + '호';
    const note = job?.note ?? ('토요일 책모임 / 오후 2시 / '+ place +' / 각자 읽던 책 한 권 챙겨오기');
    fs.writeFileSync(file('메모'), note, {flag:'wx'});
    const outputs = job ? [job.output] : ['초대장','문자'];
    let session, previous;
    async function ask(text, check, asksLength = false) {
      const messages = () => call('message_list',{roomId});
      const start = (await messages()).length;
      await p.evaluate('(window.__reviews = [], true)');
      await setText(p,'#msg',text);
      await p.click('#send');
      await p.waitForSelector('#live',15000);
      await p.waitForFunction("!document.querySelector('#live,#stop')",300000);
      const log = (await messages()).slice(start);
      const turns = log.filter(m=>m.author==='ai');
      if (turns.some(m=>/<\s*\/?\s*(?:handoff|verdict|confirm|next|keys)\b|^\s*<\s*h\s*>\s*$|<[^<>\n]*>\s*\[사용자가 한 말\]/im.test(m.body))) exposed.push(lead);
      const cards = await call('confirm_list',{roomId});
      const verdicts = await p.evaluate('window.__reviews.slice()');
      const problem = await p.evaluate("document.querySelector('#problem')?.textContent || ''");
      console.log(lead, turns.map(m=>m.role+'/'+m.ai), verdicts, cards.map(c=>c.kind), problem, turns.at(-1)?.body);
      assert.equal(problem,'');
      assert.deepEqual(cards,[]);
      assert.equal(log[0].body,text);
      assert.ok(turns.every(m=>!m.cut && roles[m.role]===m.ai));
      assert.equal(turns[0].role,'lead');
      assert.equal(turns.at(-1).role,'lead');
      const work = turns.map(m=>m.role).filter(r=>r==='build'||r==='review');
      assert.match(work.join(','),/^build,review(,build,review)*$/);
      assert.equal(verdicts.length,work.length/2);
      assert.equal(verdicts.at(-1),'pass');
      const id = await call('session_get',{roomId,ai:lead,role:'lead'});
      assert.ok(id);
      session ??= id;
      assert.equal(id,session);
      assert.equal(read('메모'),note);
      if (check) {
        const body = read(job.output);
        console.log('RESULT',lead,JSON.stringify(body));
        check(body,previous);
        daily.toldLength(turns.at(-1).body,body,asksLength);
        if (asksLength) daily.toldEarly(turns,text,body);
        previous = body;
      }
      assert.deepEqual(fs.readdirSync(dir).map(n=>n.normalize('NFC')).sort(),['메모',...outputs].map(n=>n+'.txt').sort());
    }
    try {
      if (job) {
        for (const [request,check,asksLength] of job.steps) await ask(request,check,asksLength);
        console.log('PASS',lead);
        continue;
      }
      await ask('이번 토요일에 처음 오는 분들이 있어. 메모.txt 보고 따뜻한 초대장이랑 당일에 보낼 짧은 문자를 초대장.txt, 문자.txt로 만들어 줘. 둘 다 시간, 장소, 준비물을 넣어 줘.');
      const [invite,sms] = outputs.map(read);
      console.log(lead, invite, sms);
      for (const body of [invite,sms]) {
        assert.ok(body.replace(/\s/g,'').includes(place.replace(' ','')));
        assert.match(body,/읽던\s*책|읽고\s*있던\s*책|책\s*(?:한|1)\s*권/);
        assert.doesNotMatch(body,/차\s*한\s*잔|따뜻한\s*차(?!림)|차와\s*함께|커피|다과|음료|간식/,'메모에 없는 음식이나 음료');
      }
      assert.ok(invite.length > sms.length);
      const extra = '\n문의는 다솜지기 '+randomInt(1000,9999)+'에게 부탁드려요.\n';
      fs.appendFileSync(file('초대장'),extra);
      const expected = outputs.map(name=>changedTime(read(name)));
      await ask('아, 시작이 한 시간 늦춰졌어. 방금 만든 두 글에서 시간만 오후 3시로 고쳐 줘. 내가 덧붙인 말은 그대로 둬.');
      for (const [index,name] of outputs.entries()) {
        assert.equal(read(name),expected[index]);
      }
      console.log('PASS',lead);
    } catch (e) {
      console.log('FAIL',lead,String(e).slice(0,450));
      failed.push(lead);
      if (await p.evaluate("!!document.querySelector('#live,#stop')")) throw e;
    }
  }
  assert.ok(!process.env.OFFICE_TEAM_LEAD || ais.includes(process.env.OFFICE_TEAM_LEAD));
  assert.deepEqual({failed,exposed},{failed:[],exposed:[]});
}

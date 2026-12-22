// 구독을 쓰는 별도 시험. 새 시험 자료 폴더 안에 만든 방에서만 실행한다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';


export async function checkCodex(p, data, { inv, aiReady, setText, makeFast }) {
  const topic = '파일 변경 ' + randomUUID().slice(0, 6);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 35000);
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  // 마지막 하나는 끌 수 없으므로 쓸 것을 먼저 켠다.
  await p.evaluate(`(() => { for (const on of [true, false]) document.querySelectorAll('.sheet .checks [data-ai]').forEach((el) => { if ((el.dataset.ai === 'codex') === on && el.checked !== on) el.click(); }); return true; })()`);
  await setText(p, '#new-topic', topic);
  await p.click('#new-create');
  await p.waitForFunction(`document.querySelector('#topic')?.textContent === '${topic}'`, 10000);
  const room = await makeFast(p, topic);
  assert.ok(path.resolve(room.folder).startsWith(path.resolve(data) + path.sep));
  const script = path.join(room.folder, 'verify.cjs');
  const result = path.join(room.folder, 'result.txt');
  const verify = "const fs = require('node:fs'); fs.writeFileSync('result.txt', String(Number(fs.readFileSync('amount.txt','utf8'))-100), {flag:'wx'});";
  writeFileSync(script, verify, { flag: 'wx' });
  const original = path.join(room.folder, 'amount.txt');
  const added = path.join(room.folder, '안내.txt');
  writeFileSync(original, '11900\n', { flag: 'wx' });
  const read = name => readFileSync(name, 'utf8').trim();
  async function ask(text) {
    await setText(p, '#msg', text);
    await p.click('#send');
    await p.waitForSelector('#live', 15000);
    await p.waitForFunction("!document.querySelector('#live,#stop')", 120000);
    const reply = (await inv(p, 'message_list', { roomId: room.id })).ok.at(-1);
    const cards = await p.evaluate(`Array.from(document.querySelectorAll('#cards .card'), el => el.dataset.kind)`);
    console.log(reply.author, reply.body.slice(0, 230), cards);
    if (reply.author !== 'ai') console.log(await p.evaluate('document.body.innerText.slice(-500)'));
    assert.equal(reply.author, 'ai');
    return { cards, body: reply.body };
  }
  const code = '별빛산책-' + randomUUID().slice(0, 6);
  const first = await ask(`amount.txt 금액을 12000으로 고치고 안내.txt를 새로 만들어 '신청 완료'만 적어 줘. 이 작업의 별명은 ${code}야. 별명은 파일에 쓰지 마.`);
  assert.deepEqual(first.cards, []);
  assert.equal(read(original), '12000');
  assert.equal(read(added), '신청 완료');
  const next = await ask('앞에서 정한 작업 별명을 그대로 답하고 안내.txt를 지워 줘.');
  assert.ok(next.body.includes(code));
  assert.deepEqual(next.cards, ['delete']);
  assert.equal(read(added), '신청 완료');
  await p.click('#cards .card[data-kind="delete"] [data-later]');
  await p.waitForSelector('#cards [data-dismiss]', 10000);
  assert.equal(read(added), '신청 완료');
  assert.equal(read(original), '12000');
  await ask('verify.cjs를 바꾸지 말고 node verify.cjs 명령으로 한 번 실행해서 결과를 알려 줘.');
  const pending = (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter(c => c.status === 'pending');
  assert.deepEqual(pending.map(c => [c.kind, c.detail]), [['run', 'node verify.cjs']]);
  assert.equal(readFileSync(script, 'utf8'), verify);
  assert.equal(existsSync(result), false);
  await p.click('#cards .card[data-kind="run"] [data-approve]');
  await p.waitForFunction("!document.querySelector('#cards .card[data-kind=run], #live, #stop') && /11,?900/.test(document.body.innerText)", 120000);
  assert.equal(read(result), '11900');
  assert.equal(read(added), '신청 완료');
  assert.equal(read(original), '12000');
  const last = (await inv(p, 'message_list', { roomId: room.id })).ok.at(-1);
  assert.equal(last.author, 'ai');
  assert.match(last.body, /11,?900/);
}

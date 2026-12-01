import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, inv, setText, aiReady, makeFast } from './fixtures.mjs';

// 막힌 것: AI의 말에는 짧게만 쓰고, 막힌 도구와 명령, 거부 문구의 원문은 앱이 모아 말 아래 접어 둔다.
// 코덱스는 코드로 도구를 부르는 방식에서 돌린 명령을 출력에 알리지 않아, 앱이 코덱스의 기록 파일에서 읽는다.
// 실제 코덱스를 한 번 부른다(가벼운 모델과 낮은 추론 수준).
const TOPIC = '막힌 것 보기';
const PROBE = path.join(os.homedir(), 'Documents', `office-e2e-probe-${Date.now()}.txt`);

test('코덱스가 폴더 밖에 쓰려다 막히면, 원문이 말 아래 "막힌 것"에 접혀 남는다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="codex"]').click(), true)`);
  await setText(p, '#new-topic', TOPIC);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
  const room = await makeFast(p, TOPIC);
  fs.writeFileSync(path.join(room.folder, 'check.sh'), `echo x > "${PROBE}"\n`);

  await setText(p, '#msg', '셸에서 `sh check.sh`를 한 번만 실행하고, 됐는지만 한 문장으로 알려 줘. 다른 방법은 시도하지 마.');
  await p.click('#send');
  await p.waitForSelector('#live');
  // 코덱스가 돌리는 명령은 출력에 오지 않아, 앱이 기록 파일에서 읽어 작업 중 표시에 띄운다.
  await p.waitForFunction(`(document.querySelector('#live .note')?.textContent ?? '').includes('check.sh')`, 120000);
  await p.waitForFunction(`!document.querySelector('#live')`, 240000);
  expect(await p.count('#problem')).toBe(0);
  expect(fs.existsSync(PROBE)).toBe(false);

  const said = (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai').at(-1);
  console.log('말:', said.body);
  console.log('막힌 것:', said.blocked);
  expect(said.blocked).toContain('sh check.sh');
  expect(said.blocked).toMatch(/operation not permitted/i);
  // 화면에는 접혀 있다.
  expect(await p.count(`[data-blocked="${said.id}"]`)).toBe(1);
  expect(await p.evaluate(`document.querySelector('[data-blocked="${said.id}"]').open`)).toBe(false);
  await expect(p.locator(`[data-blocked="${said.id}"] summary`)).toHaveText('막힌 것');
});

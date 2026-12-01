import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test, expect, inv, start, setText, aiReady, makeFast, DATA } from './fixtures.mjs';

// 맥에서 창을 닫아도 앱은 남아 하던 일을 계속한다. 실제 클로드를 한 번 부른다(가벼운 모델과 낮은 추론 수준).
// 창이 숨은 동안에는 화면을 거치지 않고 저장 파일을 직접 읽어, 숨은 화면이 멈춰 있어도 알아챌 수 있게 한다.
const TOPIC = `닫아도 도는 방 ${Date.now() % 100000}`;
const sql = (q) => execFileSync('/usr/bin/sqlite3', [path.join(DATA, 'office.db'), q], { encoding: 'utf8' }).trim();
const visible = async (p, action) => (await inv(p, 'e2e_window', { action })).ok;
/** 창을 닫는다. 닫기는 이벤트로 가서 조금 뒤에 숨는다. 숨을 때까지 기다린다. */
async function close(p) {
  await visible(p, 'close');
  for (let i = 0; i < 50 && (await visible(p, 'visible')); i++) await new Promise((r) => setTimeout(r, 100));
  return visible(p, 'visible');
}

test('창을 닫으면 숨기만 하고, 다시 보이면 그대로다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms');
  expect(await visible(p, 'visible')).toBe(true);
  expect(await close(p)).toBe(false);
  expect(await visible(p, 'show')).toBe(true);
  await p.waitForSelector('#rooms');
});

test('숨은 동안에도 화면이 실행의 출력을 계속 받는다(1분)', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  // AI 없이 1초마다 한 줄씩 60줄을 내는 실행. 숨은 창의 화면이 잠들면 줄이 밀리거나 끝을 받지 못한다.
  await start(p, '__bg', 'run_cli', { runId: 'bg', cmd: 'sh', args: ['-c', 'i=0; while [ $i -lt 60 ]; do echo $i; i=$((i+1)); sleep 1; done'], prompt: '' });
  expect(await close(p)).toBe(false);
  await new Promise((r) => setTimeout(r, 62000));
  // 숨은 채로 화면에 묻는다: 실행이 끝났다는 것과 60줄을 다 받았는지.
  const got = await p.evaluate(`Promise.race([window.__bg, new Promise((r) => setTimeout(() => r('pending'), 3000))]).then((r) => ({ r, n: (window.__lines.bg || []).length, gap: Math.max(...(window.__lines.bg || []).map((x, i, a) => (i ? x.t - a[i - 1].t : 0))) }))`);
  expect(got.r).toEqual({ ok: 0 });
  expect(got.n).toBe(60);
  // 줄 사이가 크게 벌어지지 않았다(잠들었다 몰아서 받지 않았다).
  expect(got.gap).toBeLessThan(5000);
  expect(await visible(p, 'show')).toBe(true);
});

test('창을 닫아 둔 동안에도 AI가 답하고, 답이 남는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', TOPIC);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
  const room = await makeFast(p, TOPIC);

  await setText(p, '#msg', '"네" 한 글자로만 답해.');
  await p.click('#send');
  await p.waitForSelector('#live');
  expect(await close(p)).toBe(false);
  // 숨은 동안 답이 저장될 때까지 기다린다.
  const deadline = Date.now() + 180000;
  let said = '';
  while (Date.now() < deadline && !said) {
    said = sql(`select body from messages where room_id = '${room.id}' and author = 'ai' limit 1`);
    if (!said) await new Promise((r) => setTimeout(r, 1000));
  }
  expect(said).not.toBe('');
  expect(await visible(p, 'show')).toBe(true);
  await p.waitForFunction(`!document.querySelector('#live') && document.querySelectorAll('#log .line.theirs').length === 1`, 30000);
  expect(await p.count('#problem')).toBe(0);
});

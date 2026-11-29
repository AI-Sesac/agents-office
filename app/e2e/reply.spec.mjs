import { execFileSync } from 'node:child_process';
import { test, expect, inv, setText, createRoom, openRoom } from './fixtures.mjs';

// 답글과 복사: 앞의 말 하나를 가리켜 답하고, 답글의 인용을 누르면 그 말로 간다. 말마다 복사 버튼이 있다. AI의 답은 기다리지 않는다(말을 남기고 바로 멈춘다).
const FIRST = '00000000-0000-4000-8000-000000000001';
const inView = (id) => `(() => { const el = document.getElementById('m-${id}'); const log = document.getElementById('log').getBoundingClientRect(); const r = el.getBoundingClientRect(); return r.top >= log.top && r.bottom <= log.bottom; })()`;
let room;

test('말마다 답글 버튼이 있고, 누르면 입력창에 가리킨 말이 뜬다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '답글 방', ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '답글 방');
  // 화면을 넘길 만큼 말을 넣어 둔다. 첫 말은 AI의 것이다.
  const add = (id, author, body) => inv(p, 'message_add', { message: { id, roomId: room.id, author, ai: author === 'ai' ? 'claude' : null, role: author === 'ai' ? 'lead' : null, body, createdAt: new Date().toISOString(), attachments: [] } });
  expect((await add(FIRST, 'ai', '**메뉴판**은 세 가지로 정리했습니다.\n1. 커피\n2. 차\n3. 빵')).ok).toBe(1);
  for (let i = 2; i <= 30; i++) await add(crypto.randomUUID(), i % 2 ? 'ai' : 'user', `${i}번째 말\n둘째 줄\n셋째 줄`);
  await openRoom(p, '지울 방');
  await openRoom(p, '답글 방');
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 30`);
  expect(await p.count('#log [data-reply]')).toBe(30);
  expect(await p.getAttribute(`[data-reply="${FIRST}"]`, 'aria-label')).toBe('답글');

  await p.evaluate(`(document.querySelector('[data-reply="${FIRST}"]').click(), true)`);
  await p.waitForSelector('#replying');
  await expect(p.locator('#replying b')).toHaveText('클로드 (팀장)');
  await expect(p.locator('#replying span')).toHaveText('메뉴판은 세 가지로 정리했습니다. 1. 커피 2. 차 3. 빵');
  expect(await p.evaluate(`document.activeElement.id`)).toBe('msg');
  await p.click('#reply-cancel');
  await p.waitForFunction(`!document.querySelector('#replying')`);
});

test('답글로 보내면 가리킨 말이 함께 남는다', async ({ tauriPage: p }) => {
  await p.evaluate(`(document.querySelector('[data-reply="${FIRST}"]').click(), true)`);
  await p.waitForSelector('#replying');
  await setText(p, '#msg', '빵은 빼 줘');
  await p.click('#send');
  await p.click('#stop');
  await p.waitForSelector('#send');
  expect(await p.count('#replying')).toBe(0);
  const last = (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'user').at(-1);
  expect([last.body, last.replyTo]).toEqual(['빵은 빼 줘', FIRST]);
  await expect(p.locator(`#m-${last.id} .quote b`)).toHaveText('클로드 (팀장)');
  await expect(p.locator(`#m-${last.id} .quote span`)).toHaveText('메뉴판은 세 가지로 정리했습니다. 1. 커피 2. 차 3. 빵');
  // 답글이 아닌 말에는 인용이 없다.
  expect(await p.count('#log .quote')).toBe(1);
});

test('인용을 누르면 가리킨 말로 간다. 방을 다시 열어도 같다', async ({ tauriPage: p }) => {
  await openRoom(p, '지울 방');
  await openRoom(p, '답글 방');
  await p.waitForSelector('#log .quote');
  expect(await p.evaluate(inView(FIRST))).toBe(false);
  await p.click('#log .quote');
  await p.waitForFunction(inView(FIRST), 5000);
  expect(await p.evaluate(`document.getElementById('m-${FIRST}').classList.contains('flash')`)).toBe(true);
});

test('복사 버튼은 그 말의 글을 클립보드에 넣는다', async ({ tauriPage: p }) => {
  expect(await p.count('#log [data-copy]')).toBe(await p.count('#log .line'));
  expect(await p.getAttribute(`[data-copy="${FIRST}"]`, 'aria-label')).toBe('복사');
  await p.evaluate(`(document.querySelector('[data-copy="${FIRST}"]').click(), true)`);
  await p.waitForSelector(`[data-copy="${FIRST}"][data-copied]`);
  // 시험에서는 쓰던 클립보드를 건드리지 않게 다른 보드에 넣는다.
  const out = execFileSync('/usr/bin/pbpaste', ['-pboard', 'ruler'], { env: { LANG: 'en_US.UTF-8' } }).toString();
  expect(out).toBe('**메뉴판**은 세 가지로 정리했습니다.\n1. 커피\n2. 차\n3. 빵');
  // 잠시 뒤 원래 모양으로 돌아온다.
  await p.waitForFunction(`!document.querySelector('[data-copy="${FIRST}"][data-copied]')`, 5000);
});

test('없는 말을 가리키는 답글은 받지 않는다', async ({ tauriPage: p }) => {
  const r = await inv(p, 'message_add', { message: { id: crypto.randomUUID(), roomId: room.id, author: 'user', ai: null, role: null, body: 'x', createdAt: 't', attachments: [], replyTo: 'none' } });
  expect(r).toEqual({ err: 'no_reply' });
});

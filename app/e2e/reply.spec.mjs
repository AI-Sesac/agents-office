import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, openRoom, DATA } from './fixtures.mjs';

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
  const context = await p.getAttribute(`[data-copy="${FIRST}"]`, 'aria-describedby');
  expect(context).toBeTruthy();
  await expect(p.locator(`[data-reply="${FIRST}"]`)).toHaveAttribute('aria-describedby', context);
  expect(await p.evaluate(`document.getElementById(${JSON.stringify(context)}).textContent`)).toMatch(/^\d+번째 말$/);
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

// 아이디로 가리키기: 오른쪽 버튼 메뉴에서 말과 방의 아이디를 복사하고, 글에 적으면 어느 방에서든 그 말과 방을 가리킨다.
const pasted = () => execFileSync('/usr/bin/pbpaste', ['-pboard', 'ruler'], { env: { LANG: 'en_US.UTF-8' } }).toString();
const rightClick = (p, sel) => p.evaluate(`(document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })), true)`);
const pick = async (p, label) => {
  await p.waitForSelector('#menu');
  await p.evaluate(`([...document.querySelectorAll('#menu button')].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`);
  await p.waitForFunction(`!document.querySelector('#menu')`);
};

test('말을 오른쪽 버튼으로 누르면 아이디를 복사할 수 있다', async ({ tauriPage: p }) => {
  await rightClick(p, `#m-${FIRST}`);
  await p.waitForSelector('#menu');
  expect(await p.allTextContents('#menu button')).toEqual(['답글', '복사', '메시지 아이디 복사']);
  await pick(p, '메시지 아이디 복사');
  expect(pasted()).toBe('#말:00000000');
  // 메뉴의 답글도 버튼과 같다.
  await rightClick(p, `#m-${FIRST}`);
  await pick(p, '답글');
  await p.waitForSelector('#replying');
  await p.click('#reply-cancel');
});

test('메뉴의 복사는 그 말에서 끌어 고른 글이 있으면 그것만, 없으면 말 전체를 넣는다', async ({ tauriPage: p }) => {
  // 오른쪽 버튼을 누르는 순간(mousedown)의 선택을 본다.
  const press = (sel) => p.evaluate(`(document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 })), true)`);
  expect(await p.evaluate(`(() => { const w = document.createTreeWalker(document.getElementById('m-${FIRST}'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.includes('커피')); const i = n.data.indexOf('커피'); const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 2); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); })()`)).toBe('커피');
  await press(`#m-${FIRST}`);
  await rightClick(p, `#m-${FIRST}`);
  await pick(p, '복사');
  expect(pasted()).toBe('커피');
  // 다른 말에서 고른 글은 이 말의 복사에 쓰지 않는다.
  await p.evaluate(`(() => { const other = document.querySelectorAll('#log .line')[1]; const r = document.createRange(); r.selectNodeContents(other); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
  await press(`#m-${FIRST}`);
  await rightClick(p, `#m-${FIRST}`);
  await pick(p, '복사');
  expect(pasted()).toBe('**메뉴판**은 세 가지로 정리했습니다.\n1. 커피\n2. 차\n3. 빵');
  // 고른 것이 없으면 말 전체.
  await p.evaluate(`(getSelection().removeAllRanges(), true)`);
  await press(`#m-${FIRST}`);
  await rightClick(p, `#m-${FIRST}`);
  await pick(p, '복사');
  expect(pasted()).toBe('**메뉴판**은 세 가지로 정리했습니다.\n1. 커피\n2. 차\n3. 빵');
});

test('방을 오른쪽 버튼으로 누르면 방의 아이디를 복사할 수 있다', async ({ tauriPage: p }) => {
  await rightClick(p, `#rooms [data-room="${room.id}"]`);
  await p.waitForSelector('#menu');
  expect(await p.allTextContents('#menu button')).toEqual(['방 아이디 복사', '삭제']);
  await pick(p, '방 아이디 복사');
  expect(pasted()).toBe(`#방:${room.id.slice(0, 8)}`);
  // 누르지 않고 닫을 수 있다.
  await rightClick(p, `#rooms [data-room="${room.id}"]`);
  await p.waitForSelector('#menu');
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.waitForFunction(`!document.querySelector('#menu')`);
});

test('글에 적은 아이디는 그 말과 방으로 가는 버튼이 된다. 다른 방의 말도 찾아간다', async ({ tauriPage: p }) => {
  const other = (await inv(p, 'room_list')).ok.find((r) => r.topic === '지울 방');
  const add = (roomId, body) => inv(p, 'message_add', { message: { id: crypto.randomUUID(), roomId, author: 'user', ai: null, role: null, body, createdAt: new Date().toISOString(), attachments: [] } });
  await add(room.id, `#말:00000000 대로 #방:${other.id.slice(0, 8)} 에 반영하고 #말:ffffffff 는 무시`);
  await add(other.id, '#말:00000000 참고');
  expect((await inv(p, 'message_find', { prefix: '00000000' })).ok.id).toBe(FIRST);
  expect(await inv(p, 'message_find', { prefix: 'ffffffff' })).toEqual({ ok: null });
  expect(await inv(p, 'message_find', { prefix: '%' })).toEqual({ ok: null });

  await openRoom(p, '지울 방');
  // 다른 방의 말은 찾아서 보인다.
  await p.waitForSelector('#log .ref');
  expect(await p.textContent('#log .ref')).toContain('클로드 (팀장): 메뉴판은');
  await p.click('#log .ref');
  await expect(p.locator('#topic')).toHaveText('답글 방');
  await p.waitForFunction(`!!document.getElementById('m-${FIRST}') && ${inView(FIRST)}`, 10000);

  const refs = await p.allTextContents('#log .ref');
  expect(refs.length).toBe(2);
  expect(refs[0]).toContain('클로드 (팀장): 메뉴판은');
  expect(refs[1]).toBe('방: 지울 방');
  // 찾지 못한 아이디는 적힌 그대로 둔다.
  expect((await p.allTextContents('#log .mine .bubble')).at(-1)).toContain('#말:ffffffff 는 무시');
  await p.evaluate(`(document.querySelectorAll('#log .ref')[1].click(), true)`);
  await expect(p.locator('#topic')).toHaveText('지울 방');
});

test('답에 쓴 마크다운(표, 인용, 취소선, 할 일)이 모양대로 보인다', async ({ tauriPage: p }) => {
  const id = crypto.randomUUID();
  const body = '> 비교했습니다.\n\n~~예전 값~~\n\n- [x] 끝\n- [ ] 남음\n\n| 항목 | 클로드 | 코덱스 |\n|:---|:---:|---:|\n| **속도** | 빠름 | `보통` |\n| 비용 | 구독 | 구독 |';
  expect((await inv(p, 'message_add', { message: { id, roomId: room.id, author: 'ai', ai: 'claude', role: 'lead', body, createdAt: new Date().toISOString(), attachments: [] } })).ok).toBeGreaterThan(0);
  await openRoom(p, '지울 방');
  await openRoom(p, '답글 방');
  await p.waitForSelector(`#m-${id} table`);
  expect(await p.allTextContents(`#m-${id} th`)).toEqual(['항목', '클로드', '코덱스']);
  expect(await p.allTextContents(`#m-${id} td`)).toEqual(['속도', '빠름', '보통', '비용', '구독', '구독']);
  expect(await p.count(`#m-${id} td strong`)).toBe(1);
  expect((await p.textContent(`#m-${id} blockquote`)).trim()).toBe('비교했습니다.');
  expect(await p.textContent(`#m-${id} del`)).toBe('예전 값');
  expect(await p.count(`#m-${id} [role="checkbox"]`)).toBe(2);
  expect(await p.count(`#m-${id} [role="checkbox"][aria-checked="true"] svg`)).toBe(1);
  expect(await p.count(`#m-${id} td code`)).toBe(1);
  expect(await p.evaluate(`[...document.querySelectorAll('#m-${id} tr:first-child td')].map((td) => getComputedStyle(td).textAlign).join(',')`)).toBe('left,center,right');
  // 표의 세로줄 글자는 보이지 않는다.
  expect(await p.textContent(`#m-${id} .bubble`)).not.toMatch(/[|>~]|\[x\]/);
});

test('답의 웹 링크를 누르면 브라우저로 열고, 앱 창은 그대로다. 파일 링크는 글자만 남는다', async ({ tauriPage: p }) => {
  const id = crypto.randomUUID();
  const url = 'https://example.com/docs?a=1&b=2';
  const body = `[문서](${url})를 참고하세요. [메모](file:///tmp/note.txt)도 있습니다.`;
  expect((await inv(p, 'message_add', { message: { id, roomId: room.id, author: 'ai', ai: 'claude', role: 'lead', body, createdAt: new Date().toISOString(), attachments: [] } })).ok).toBeGreaterThan(0);
  await openRoom(p, '지울 방');
  await openRoom(p, '답글 방');
  await p.waitForSelector(`#m-${id} a[data-web]`);
  expect(await p.count(`#m-${id} a`)).toBe(1);
  expect(await p.textContent(`#m-${id} .bubble`)).toBe('문서를 참고하세요. 메모도 있습니다.');
  const log = path.join(DATA, 'opened.txt');
  fs.rmSync(log, { force: true });
  await p.evaluate(`(document.querySelector('#m-${id} a[data-web]').click(), true)`);
  await expect.poll(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8')).toBe(`${url}\n`);
  await expect(p.locator('#topic')).toHaveText('답글 방');
  expect(await p.evaluate('location.href')).not.toContain('example.com');
});

test('참조한 방을 지우면 인용과 이동 버튼이 사라지고 원문만 남는다', async ({ tauriPage: p }) => {
  await createRoom(p, '인용 원본 방', ['claude']);
  const source = (await inv(p, 'room_list')).ok.find((r) => r.topic === '인용 원본 방');
  const id = crypto.randomUUID();
  const token = '#말:' + id.slice(0, 8);
  const reference = crypto.randomUUID();
  const add = (roomId, id, body) => inv(p, 'message_add', { message: { id, roomId, author: 'user', ai: null, role: null, body, createdAt: new Date().toISOString(), attachments: [] } });
  await add(source.id, id, '삭제될 인용문');
  await add(room.id, reference, token);
  await openRoom(p, '답글 방');
  const bubble = `#m-${reference} .bubble`;
  await p.waitForSelector(bubble + ' .ref');
  expect(await p.textContent(bubble)).toContain('삭제될 인용문');
  await rightClick(p, `#rooms [data-room="${source.id}"]`);
  await pick(p, '삭제');
  await p.click('#delete-confirm');
  await p.waitForFunction("!document.querySelector('#delete-confirm')");
  await expect(p.locator(bubble)).toHaveText(token);
  expect(await p.count(bubble + ' .ref')).toBe(0);
  expect(await inv(p, 'message_find', { prefix: id.slice(0, 8) })).toEqual({ ok: null });
});

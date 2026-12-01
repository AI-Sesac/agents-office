import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 방의 터미널. 사용자가 여는 셸, 승인한 계속 실행 카드의 명령, 키 넣기, 끝남, 닫기.
// 계속 실행 카드를 승인하면 팀장이 결과를 알리느라 실제 AI를 한 번 부른다(가벼운 모델).
let room;
const rows = (p, id) => p.evaluate(`document.querySelector('.term-view[data-term="${id}"] .xterm-rows')?.textContent ?? ''`);
const terms = async (p) => (await inv(p, 'term_list', { roomId: room.id })).ok;

test('터미널 탭에서 셸을 열고, 친 명령의 출력이 보인다. 한글도 깨지지 않는다', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '터미널 방', ['claude']);
  room = await makeFast(p, '터미널 방');
  await expect(p.locator('#pane-term')).toHaveText('터미널');
  await p.click('#pane-term');
  await p.waitForSelector('#term-empty');
  await p.click('#term-new');
  await p.waitForSelector('#term-tabs [data-term-tab="1"]');
  const [t] = await terms(p);
  expect([t.n, t.command, t.running]).toEqual([1, null, true]);
  await expect(p.locator('#term-tabs [data-term-tab="1"]')).toHaveText('1: 셸');
  await expect(p.locator('#pane-term')).toHaveText('터미널 (1)');
  await p.waitForSelector(`.term-view[data-term="${t.id}"] .xterm-rows`);
  // 화면에서 친 것처럼 키를 넣는다(xterm의 입력이 term_write로 가는 길은 아래 화면 입력 시험이 본다).
  expect(await inv(p, 'term_write', { id: t.id, data: 'echo "터미널-$((40+2))"\r' })).toEqual({ ok: null });
  await p.waitForFunction(`(document.querySelector('.term-view[data-term="${t.id}"] .xterm-rows')?.textContent ?? '').includes('터미널-42')`, 20000);
  // 셸은 방의 폴더에서 열린다.
  expect(await inv(p, 'term_write', { id: t.id, data: 'pwd\r' })).toEqual({ ok: null });
  await p.waitForFunction(`(document.querySelector('.term-view[data-term="${t.id}"] .xterm-rows')?.textContent ?? '').includes(${JSON.stringify(room.folder.split('/').pop())})`, 20000);
});

test('화면의 터미널에 친 키가 셸로 들어간다', async ({ tauriPage: p }) => {
  const [t] = await terms(p);
  // xterm의 입력칸은 숨겨져 있어 시험 도구의 type이 기다리다 실패한다. 브라우저가 내는 것과 같은 입력 이벤트와 Enter 키를 보낸다.
  await p.evaluate(`(() => {
    const ta = document.querySelector('.term-view[data-term="${t.id}"] .xterm-helper-textarea');
    ta.focus();
    ta.dispatchEvent(new InputEvent('input', { data: 'echo typed-$((6*7))', inputType: 'insertText', bubbles: true }));
    const enter = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(enter, 'keyCode', { get: () => 13 });
    ta.dispatchEvent(enter);
    return true;
  })()`);
  await p.waitForFunction(`(document.querySelector('.term-view[data-term="${t.id}"] .xterm-rows')?.textContent ?? '').includes('typed-42')`, 20000);
});

test('계속 실행 카드를 승인하면 그 명령이 새 터미널에서 돌고, 키를 넣으면 받는다', async ({ tauriPage: p }) => {
  test.setTimeout(240000);
  await p.click('#pane-talk');
  const c = { id: `card-start-${Date.now()}`, roomId: room.id, kind: 'start', summary: '받아 적는 프로그램을 띄워 둘까요?', detail: "printf 'ready\\n'; cat", createdAt: new Date().toISOString() };
  expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  await p.evaluate(`(document.querySelector('#rooms .room[aria-current="false"]').click(), true)`);
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === '터미널 방').click(), true)`);
  await p.waitForSelector(`[data-card="${c.id}"]`);
  await expect(p.locator(`[data-card="${c.id}"] .effect`)).toHaveText('제한 없이 터미널에서 계속 실행됩니다.');
  await expect(p.locator(`[data-card="${c.id}"] [data-approve]`)).toHaveText('실행');
  await p.click(`[data-card="${c.id}"] [data-approve]`);
  await p.waitForFunction(`!document.querySelector('[data-card="${c.id}"]')`, 60000);
  const started = (await terms(p)).find((t) => t.command === c.detail);
  expect([started.n, started.running]).toEqual([2, true]);
  await expect(p.locator('#pane-term')).toHaveText('터미널 (2)');
  // 팀장이 결과를 알린다.
  await p.waitForFunction(`!document.querySelector('#live')`, 180000);
  expect(await p.count('#problem')).toBe(0);
  await p.click('#pane-term');
  await p.click('#term-tabs [data-term-tab="2"]');
  await p.waitForFunction(`(document.querySelector('.term-view[data-term="${started.id}"] .xterm-rows')?.textContent ?? '').includes('ready')`, 20000);
  expect(await inv(p, 'term_write', { id: started.id, data: 'echo-back\r' })).toEqual({ ok: null });
  await p.waitForFunction(`(document.querySelector('.term-view[data-term="${started.id}"] .xterm-rows')?.textContent.match(/echo-back/g) ?? []).length >= 2`, 20000);
});

test('명령이 끝나면 끝남으로 남고 키를 받지 않는다. 닫으면 목록에서 빠진다', async ({ tauriPage: p }) => {
  const r = await inv(p, 'term_open', { roomId: room.id, cwd: room.folder, command: 'exit 3', cols: 80, rows: 24 });
  // waitForFunction은 약속을 기다리지 않는다. 뒤쪽을 직접 몇 번 읽는다.
  let ended;
  for (let i = 0; i < 40 && !(ended && !ended.running); i++) {
    ended = (await terms(p)).find((t) => t.id === r.ok.id);
    if (ended.running) await new Promise((ok) => setTimeout(ok, 250));
  }
  expect([ended.running, ended.code]).toEqual([false, 3]);
  expect(await inv(p, 'term_write', { id: ended.id, data: 'x' })).toEqual({ err: 'ended' });
  await p.waitForFunction(`document.querySelector('#term-tabs [data-term-tab="${ended.n}"]')?.dataset.running === 'false'`, 20000);
  await expect(p.locator(`#term-tabs [data-term-tab="${ended.n}"]`)).toHaveText(`${ended.n}: exit 3 (끝남)`);
  await p.click(`#term-tabs [data-term-tab="${ended.n}"]`);
  await p.click('#term-close');
  await p.waitForFunction(`!document.querySelector('#term-tabs [data-term-tab="${ended.n}"]')`);
  expect((await terms(p)).map((t) => t.n)).toEqual([1, 2]);
});

test('실제 AI: 터미널에 입력해 달라고 하면 팀장이 키를 보내고, 그 뒤의 출력을 보고 알린다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  const cat = (await terms(p)).find((t) => t.n === 2);
  await p.click('#pane-talk');
  const before = (await inv(p, 'message_list', { roomId: room.id })).ok.length;
  await setText(p, '#msg', '터미널 2에 ping-42 라고 입력하고 Enter를 눌러 줘. 다른 일은 하지 마.');
  await p.click('#send');
  // 키를 보낸 뒤 결과를 받아 한 번 더 답한다.
  for (let i = 0; i < 240; i++) {
    const out = (await inv(p, 'term_buffer', { id: cat.id })).ok.data;
    const said = (await inv(p, 'message_list', { roomId: room.id })).ok.slice(before).filter((m) => m.author === 'ai');
    if ((out.match(/ping-42/g) ?? []).length >= 2 && said.length >= 2 && !(await p.count('#live'))) break;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  // cat은 받은 줄을 되풀이하므로 입력과 출력으로 두 번 보인다.
  expect(((await inv(p, 'term_buffer', { id: cat.id })).ok.data.match(/ping-42/g) ?? []).length).toBeGreaterThanOrEqual(2);
  const said = (await inv(p, 'message_list', { roomId: room.id })).ok.slice(before).filter((m) => m.author === 'ai').map((m) => m.body);
  console.log('팀장:', JSON.stringify(said));
  expect(said.length).toBeGreaterThanOrEqual(2);
  expect(said.join('\n')).not.toContain('<keys');
  expect(await p.count('#problem')).toBe(0);
});

test('방을 지우면 그 방의 터미널도 끝난다', async ({ tauriPage: p }) => {
  expect((await terms(p)).length).toBe(2);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  // 앞서 돌린 시험이 남긴 같은 이름의 방이 있을 수 있어, 이름이 아니라 id로 본다.
  for (let i = 0; i < 40 && (await inv(p, 'room_list')).ok.some((r) => r.id === room.id); i++) await new Promise((ok) => setTimeout(ok, 250));
  expect((await inv(p, 'room_list')).ok.some((r) => r.id === room.id)).toBe(false);
  expect(await terms(p)).toEqual([]);
});

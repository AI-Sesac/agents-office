import { test, expect, inv, keep, setText, createRoom, aiReady, openSections } from './fixtures.mjs';

// 실제 창의 포커스 대신 hasFocus의 반환값을 고정한다. 답은 fake-slow/claude가 보낸다.
const key = 'office.notify';
const notices = async (p) => (await inv(p, 'e2e_notices')).ok;
const notifyTab = async (p) => {
  await p.click('#settings');
  await p.click('#settings-tab-notify');
};
const send = async (p, text) => {
  await setText(p, '#msg', text);
  await p.click('#send');
};
const roomFor = async (p, topic) => (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);

let restore;
let rooms;
test.beforeEach(async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  restore = await keep(p, key);
  rooms = [];
  await notices(p);
});
test.afterEach(async ({ tauriPage: p }) => {
  try {
    await p.evaluate('(delete document.hasFocus, true)');
    if (await p.count('#settings-sheet')) await p.click('#settings-close');
    for (const topic of rooms) {
      const room = await roomFor(p, topic);
      if (room) expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ ok: null });
    }
  } finally {
    await restore();
  }
});

const create = async (p, label, solo = false) => {
  const topic = `알림 ${label} ${Date.now()}`;
  rooms.push(topic);
  if (solo) {
    await p.click('#new-room');
    await aiReady(p);
    await p.click('#new-mode-solo');
    await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
    await setText(p, '#new-topic', topic);
    await p.click('#new-create');
    await expect(p.locator('#topic')).toHaveText(topic);
    await openSections(p);
  } else {
    await createRoom(p, topic, ['claude']);
  }
  return roomFor(p, topic);
};
const completed = (p, replies) => p.waitForFunction(`
  document.querySelectorAll('#log .said').length === ${replies} && !document.querySelector('#working')
`, 30000);
const expectCompletionNotice = async (p, room) => {
  // 화면에서 작업 중 표시가 사라진 뒤에도 Rust 명령은 아직 처리 중일 수 있다.
  const recorded = [];
  await expect.poll(async () => {
    recorded.push(...await notices(p));
    return recorded;
  }).toEqual([{ title: room.topic, body: '작업을 마쳤습니다.', roomId: room.id }]);
};

for (const [name, enabled, focused] of [
  ['기본으로 꺼져 있으면 답을 마쳐도 기록하지 않는다', false, false],
  ['켜져 있고 창에 포커스가 없으면 방의 완료를 한 번 기록한다', true, false],
  ['켜져 있어도 창에 포커스가 있으면 기록하지 않는다', true, true],
]) {
  test(name, async ({ tauriPage: p }) => {
    await p.evaluate(`(document.hasFocus = () => ${focused}, ${enabled
      ? "localStorage.setItem('office.notify', '1')" : "localStorage.removeItem('office.notify')"}, true)`);
    const room = await create(p, '완료');
    await send(p, '첫 말');
    await completed(p, 1);
    if (enabled && !focused) await expectCompletionNotice(p, room);
    else expect(await notices(p)).toEqual([]);
  });
}

test('쌓은 말까지 끝난 뒤에만 한 번 기록한다', async ({ tauriPage: p }) => {
  await p.evaluate("(document.hasFocus = () => false, localStorage.setItem('office.notify', '1'), true)");
  const room = await create(p, '쌓기');
  await send(p, '첫 말');
  await p.waitForSelector('#live');
  await send(p, '쌓은 말');
  await p.waitForSelector('#queue [data-queued]');
  await p.waitForFunction(`document.querySelectorAll('#log .sent').length === 2 && !!document.querySelector('#working')`, 30000);
  expect(await notices(p)).toEqual([]);
  await completed(p, 2);
  await expectCompletionNotice(p, room);
});

const tapNotice = async (p, roomId) => {
  // 앱과 같은 이벤트를 받은 뒤 다음 프레임까지 기다려 방 선택을 확인한다.
  await p.evaluate(`(window.noticeOpen = new Promise(resolve => {
    window.__TAURI__.event.once('notice-open', () => requestAnimationFrame(() => resolve(true)))
      .then(() => { window.noticeOpenReady = true; });
  }), true)`);
  await p.waitForFunction('window.noticeOpenReady === true');
  expect(await inv(p, 'e2e_notice_tap', { roomId })).toEqual({ ok: null });
  await p.evaluate('window.noticeOpen.then(() => (window.noticeOpenReady = false, true))');
};

test('알림을 누르면 대상 방을 열고 없는 방은 무시한다', async ({ tauriPage: p }) => {
  const other = await create(p, '대상 방');
  await create(p, '현재 방');
  await tapNotice(p, other.id);
  await expect(p.locator('#topic')).toHaveText(other.topic);
  await tapNotice(p, crypto.randomUUID());
  await expect(p.locator('#topic')).toHaveText(other.topic);
});

for (const [label, solo, convert] of [
  ['팀 역할', false, false],
  ['1:1 역할', true, false],
  ['팀 전환', true, true],
]) {
  test(`${label} 편집 중 알림을 눌러도 처음 방에 저장한다`, async ({ tauriPage: p }) => {
    const other = await create(p, '알림 대상', solo);
    const editing = await create(p, '편집 대상', solo);
    const soloSheet = solo && !convert;
    const level = soloSheet ? '#solo-level' : '#team tr[data-role="lead"] [data-level]';
    const save = soloSheet ? '#solo-save' : '#team-save';
    await p.click(convert ? '#to-team' : '#roles-edit');
    await p.waitForSelector(level);
    await p.evaluate(`(() => {
      const select = document.querySelector('${level}');
      select.value = 'low';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await tapNotice(p, other.id);
    await expect(p.locator('#topic')).toHaveText(other.topic);
    await p.click(save);
    await p.waitForFunction(`!document.querySelector('${save}')`);
    const saved = await roomFor(p, editing.topic);
    expect(saved.levels.lead).toBe('low');
    expect(saved.mode).toBe(soloSheet ? 'solo' : 'team');
    expect(await roomFor(p, other.topic)).toEqual(other);
  });
}

test('알림 탭은 켬과 끔을 저장하고 테스트 알림을 5초 뒤에 보낸다', async ({ tauriPage: p }) => {
  await p.evaluate("(localStorage.removeItem('office.notify'), true)");
  await notifyTab(p);
  await expect(p.locator('#settings-notify-switch')).toHaveAttribute('aria-checked', 'false');
  for (const [on, saved] of [[true, '1'], [false, null]]) {
    await p.click('#settings-notify-switch');
    expect(await p.evaluate("localStorage.getItem('office.notify')")).toBe(saved);
    await p.click('#settings-close');
    await notifyTab(p);
    await expect(p.locator('#settings-notify-switch')).toHaveAttribute('aria-checked', String(on));
  }
  expect(await notices(p)).toEqual([]);
  const start = await p.evaluate('performance.now()');
  await p.click('#settings-notify-test');
  await expect(p.locator('#settings-notify-line')).toHaveText('5초 뒤에 보냅니다.');
  expect(await notices(p)).toEqual([]);
  await p.waitForFunction("document.querySelector('#settings-notify-line').textContent === '보냈습니다.'", 10000);
  expect(await p.evaluate('performance.now()') - start).toBeGreaterThanOrEqual(5000);
  expect(await notices(p)).toEqual([{ title: 'Agent Office', body: '알림이 이렇게 표시됩니다.', roomId: null }]);
  await p.click('#settings-notify-system');
  expect(await inv(p, 'notify_settings_open')).toEqual({ ok: null });
  expect(await p.getAttribute('#settings-sheet', 'data-tab')).toBe('notify');
  expect(await notices(p)).toEqual([]);
});

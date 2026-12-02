import { test, expect, inv, setText, openRoom } from './fixtures.mjs';

// 저장이 실패했을 때의 표시와, 대화 상자 안의 키보드 이동. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '오류 확인 방';
/** 뒤쪽 명령 하나를 실패하게 한다. 앱 코드에 시험용 통로를 두지 않고 화면과 뒤쪽 사이(fetch)에서 오류 답을 돌려준다. */
const breakCmd = (p, cmd) =>
  p.evaluate(`(() => { window.__realFetch ??= window.fetch; window.fetch = (url, ...a) => (String(url).endsWith('/' + ${JSON.stringify(cmd)}) ? Promise.resolve(new Response(JSON.stringify('시험'), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'error' } })) : window.__realFetch.call(window, url, ...a)); return true; })()`);
const mend = (p) => p.evaluate(`(() => { if (window.__realFetch) window.fetch = window.__realFetch; return true; })()`);
const active = (p) => p.evaluate(`(() => { const el = document.activeElement; return el.id || el.className || el.tagName; })()`);
const key = (p, k, shift = false) => p.evaluate(`(document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: ${shift}, bubbles: true, cancelable: true })), true)`);
const focus = (p, sel) => p.evaluate(`(document.querySelector(${JSON.stringify(sel)}).focus(), true)`);
const gone = (p, sel) => p.waitForFunction(`!document.querySelector(${JSON.stringify(sel)})`);

test('방을 만들지 못하면 새 방 창에 알리고, 다시 누르면 만들어진다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await p.click('#new-room');
  await p.waitForFunction(`!!document.querySelector('.sheet [data-ai]:checked')`, 30000);
  await setText(p, '#new-topic', TOPIC);
  await breakCmd(p, 'room_create');
  await p.click('#new-create');
  await expect(p.locator('#new-failed')).toHaveText('방을 만들지 못했습니다.');
  expect((await inv(p, 'room_list')).ok.some((r) => r.topic === TOPIC)).toBe(false);
  await mend(p);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
});

test('주제, 역할, 삭제가 실패하면 그 자리에 알리고 창이 닫히지 않는다', async ({ tauriPage: p }) => {
  await p.click('#topic-edit');
  await setText(p, '#topic-input', '바꾼 주제');
  await breakCmd(p, 'room_set_topic');
  await p.click('#topic-save');
  await expect(p.locator('#topic-failed')).toHaveText('저장하지 못했습니다.');
  await mend(p);
  await p.click('#topic-cancel');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
  // 다시 열면 앞의 실패 표시는 없다.
  await p.click('#topic-edit');
  expect(await p.count('#topic-failed')).toBe(0);
  await p.click('#topic-cancel');

  await p.click('#roles-edit');
  await breakCmd(p, 'room_team_set');
  await p.click('#team-save');
  await expect(p.locator('#team-failed')).toHaveText('저장하지 못했습니다.');
  await mend(p);
  await p.click('#team-save');
  await gone(p, '#team');

  await p.click('#room-delete');
  await breakCmd(p, 'room_delete');
  await p.click('#delete-confirm');
  await expect(p.locator('#delete-failed')).toHaveText('삭제하지 못했습니다.');
  expect((await inv(p, 'room_list')).ok.some((r) => r.topic === TOPIC)).toBe(true);
  await mend(p);
  await p.click('#delete-cancel');
  await gone(p, '#delete-confirm');
});

test('대화 상자 안에서 Tab이 돌고, 닫으면 열기 전의 자리로 포커스가 돌아간다', async ({ tauriPage: p }) => {
  // 입력칸이 있는 창: 그 칸이 포커스를 받는다.
  await focus(p, '#new-room');
  await p.click('#new-room');
  await p.waitForSelector('#new-topic');
  expect(await active(p)).toBe('new-topic');
  // 처음 칸에서 Shift+Tab은 마지막 단추로, 마지막 단추에서 Tab은 처음 칸으로. 못 누르는 단추(만들기)는 건너뛴다.
  await key(p, 'Tab', true);
  expect(await active(p)).toBe('new-cancel');
  await key(p, 'Tab');
  expect(await active(p)).toBe('new-topic');
  await key(p, 'Escape');
  await gone(p, '#new-topic');
  expect(await active(p)).toBe('new-room');

  // 포커스를 받는 칸이 없는 창: 창 자체가 받아 Esc가 듣는다.
  await focus(p, '#roles-edit');
  await p.click('#roles-edit');
  await p.waitForSelector('#team');
  expect(await p.evaluate(`document.activeElement.matches('.sheet')`)).toBe(true);
  await key(p, 'Tab', true);
  expect(await active(p)).toBe('team-save');
  await key(p, 'Escape');
  await gone(p, '#team');
  expect(await active(p)).toBe('roles-edit');
});

test('만든 방을 지운다', async ({ tauriPage: p }) => {
  // 앞의 시험이 실패해 방이 없으면 여기서 멈춘다. 다른 방을 지우지 않는다.
  await openRoom(p, TOPIC);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(TOPIC)})`);
});

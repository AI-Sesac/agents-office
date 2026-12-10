import { test, expect, setText, aiReady, openRoom, inv, keep, keepSize, shortcut } from './fixtures.mjs';

// 다른 방 실행 칩. 몇 초 걸려 답하는 가짜 claude(e2e/fake-slow)로 띄운다(e2e/all.sh). AI를 부르지 않는다.
const RUN = Date.now() % 100000;
const [A, B, C] = ['가', '나', '다'].map((n) => `${n} 방 ${RUN}`);
async function soloRoom(p, topic) {
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', topic);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(topic);
}
async function say(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
}

test('다른 방이 일하는 동안 칩에 그 수가 보이고, 목록에서 그 방으로 간다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  for (const t of [A, B, C]) await soloRoom(p, t);
  expect(await p.count('#others')).toBe(0);
  await openRoom(p, A);
  await say(p, '하나');
  await expect(p.locator('#bar-room .bar-work')).toHaveText('클로드 작업 중');
  // 지금 보는 방이 일하는 것은 세지 않는다.
  expect(await p.count('#others')).toBe(0);
  await openRoom(p, B);
  await say(p, '둘');
  await openRoom(p, C);
  await expect(p.locator('#others')).toHaveText('다른 방 2개 실행 중');
  expect(await p.count('#statusbar #bar-global #others')).toBe(1);
  expect(await p.count('.floaters #others')).toBe(0);
  const restoreSize = await keepSize(p);
  const restoreRight = await keep(p, 'office.info.rail');
  const rightFolded = !!await p.count('#info[data-rail]');
  const size = (width) => inv(p, 'e2e_window', { action: 'size', width, height: 900 });
  try {
    await p.click('#pane-term');
    expect(await p.count('#statusbar #others')).toBe(1);
    await p.click('#pane-talk');
    if (rightFolded) await p.click('#info-side');
    await p.waitForSelector('#office-mini[data-ready]');
    await p.click('#office-mini');
    await p.waitForSelector('#view-chat');
    expect(await p.count('#statusbar #others')).toBe(1);
    await p.click('#view-chat');

    expect(await size(1100)).toEqual({ ok: true });
    await shortcut(p, 'Digit0', '0');
    await shortcut(p, 'Equal', '+');
    await shortcut(p, 'Equal', '+');
    await p.waitForFunction('innerWidth === 880');
    expect(await p.evaluate("document.querySelector('#others').textContent")).toBe('다른 방 2개 실행 중');
    await p.waitForFunction("document.querySelector('#others .tail')?.offsetWidth === 0");
    await p.click('#side-rail');
    expect(await p.evaluate(`(() => {
      const button = document.querySelector('#others').getBoundingClientRect();
      const bar = document.querySelector('#statusbar').getBoundingClientRect();
      const ais = document.querySelector('#rail-ais').getBoundingClientRect();
      return button.width > 0 && button.left >= ais.right && button.right <= bar.right
        && button.top >= bar.top && button.bottom <= bar.bottom;
    })()`)).toBe(true);
    await p.click('#side-rail');
  } finally {
    if (await p.count('#view-chat')) await p.click('#view-chat');
    if (rightFolded !== !!await p.count('#info[data-rail]')) await p.click('#info-side');
    await restoreRight();
    await size(1440);
    await restoreSize();
  }
  // 일하는 방은 오른쪽 버튼 메뉴에서도 삭제할 수 없다. 방 머리의 삭제와 같다.
  const del = async (topic) => {
    await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === ${JSON.stringify(topic)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })), true)`);
    await p.waitForSelector('#menu');
    const off = await p.evaluate(`[...document.querySelectorAll('#menu button')].find((b) => b.textContent === '삭제').disabled`);
    await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
    await p.waitForFunction(`!document.querySelector('#menu')`);
    return off;
  };
  expect(await del(B)).toBe(true);
  expect(await del(C)).toBe(false);
  await p.click('#others');
  await p.waitForSelector('#others-list');
  expect(await p.evaluate(`(() => {
    const list = document.querySelector('#others-list').getBoundingClientRect();
    const bar = document.querySelector('#statusbar').getBoundingClientRect();
    const hit = document.elementFromPoint(list.left + 8, list.top + 8);
    return list.left >= 0 && list.top >= 0 && list.right <= innerWidth && list.bottom <= bar.top
      && !!hit?.closest('#others-list');
  })()`)).toBe(true);
  expect(await p.getAttribute('#others', 'aria-expanded')).toBe('true');
  expect(await p.allTextContents('#others-list [data-other] b')).toEqual(expect.arrayContaining([A, B]));
  expect(await p.count('#others-list [data-other]')).toBe(2);
  for (const t of await p.allTextContents('#others-list [data-other] .who')) expect(t).toBe('클로드');
  for (const t of await p.allTextContents('#others-list [data-other] .took')) expect(t).toMatch(/^\d+초$/);
  // 1:1 방이라 역할은 없다.
  expect(await p.count('#others-list .role')).toBe(0);
  await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await p.waitForFunction(`!document.getElementById('others-list')`, 5000);

  await p.click('#others');
  await p.waitForSelector('#others-list');
  await p.evaluate(`([...document.querySelectorAll('#others-list [data-other]')].find((b) => b.querySelector('b').textContent === ${JSON.stringify(A)}).click(), true)`);
  await expect(p.locator('#topic')).toHaveText(A);
  // 가 방에서는 나 방만 다른 방이다.
  await expect(p.locator('#others')).toHaveText('다른 방 1개 실행 중');
});

test('다른 방의 일이 끝나면 잠깐 완료를 보이고, 누르면 그 방으로 간다', async ({ tauriPage: p }) => {
  await openRoom(p, C);
  await p.waitForSelector('#others[data-done]', 30000);
  const text = await p.textContent('#others');
  expect(text === `${A}: 완료` || text === `${B}: 완료`).toBe(true);
  const target = text.slice(0, -': 완료'.length);
  await p.click('#others');
  await expect(p.locator('#topic')).toHaveText(target);
  await p.waitForFunction(`document.querySelectorAll('#log .line.theirs').length === 1`, 10000);
});

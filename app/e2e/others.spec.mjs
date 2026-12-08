import { test, expect, setText, aiReady, openRoom } from './fixtures.mjs';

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
  // 지금 보는 방이 일하는 것은 세지 않는다.
  expect(await p.count('#others')).toBe(0);
  await openRoom(p, B);
  await say(p, '둘');
  await openRoom(p, C);
  await expect(p.locator('#others')).toHaveText('다른 방 2개 실행 중');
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

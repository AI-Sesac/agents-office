import { test, expect, inv, keep, keepSize, shortcut, openTour, tourStep, nextTour, deleteSample } from './fixtures.mjs';

const size = (p, width, height) => inv(p, 'e2e_window', { action: 'size', width, height });
const stepTargets = ['#log', '#log [data-role="review"]', '#room-roles', '.office.mini', '#my-ais', '.brand .tools', '#sample-new'];

test('기존 방 위에서 다시 보기, 클릭 차단, 배율 추적과 접힌 역할을 확인한다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room[aria-current="true"]');
  const original = await p.getAttribute('#rooms .room[aria-current="true"]', 'data-room');
  const before = (await inv(p, 'room_list')).ok;
  const restore = await keep(p, 'office.tour');
  const restoreRail = await keep(p, 'office.info.rail');
  const restoreSize = await keepSize(p);
  const restoreRoles = await keep(p, 'office.roles.folded');
  const restoreOffice = await keep(p, 'office.mini.folded');
  const railed = () => p.count('#info[data-rail]');
  const wasRailed = await railed();
  try {
    if (wasRailed) await p.click('#info-side');
    for (const id of ['roles-fold', 'office-fold']) {
      if (await p.count(`#${id}[aria-expanded="true"]`)) await p.click(`#${id}`);
    }
    const stored = () => p.evaluate("['office.roles.folded', 'office.mini.folded'].map(key => localStorage.getItem(key))");
    const folded = await stored();
    await openTour(p);
    expect(await p.count('#help-sheet')).toBe(0);
    expect(await p.getAttribute('#rooms li:first-child .room', 'aria-current')).toBe('true');
    await expect(p.locator('#topic')).toHaveText('시작 가이드');
    const overlay = await p.evaluate(`(() => {
      const bounds = document.querySelector(` + JSON.stringify(`[data-room="${original}"]`) + `).getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.left + 8, bounds.top + 8);
      hit.click();
      return hit.className;
    })()`);
    expect(overlay).toBe('tour-shield');
    await expect(p.locator('#topic')).toHaveText('시작 가이드');

    await shortcut(p, 'Digit0', '0');
    await shortcut(p, 'Minus', '-');
    await shortcut(p, 'Minus', '-');
    await p.waitForFunction("localStorage.getItem('office.size') === '85'");
    for (const [i, target] of stepTargets.entries()) {
      if (i) await nextTour(p);
      await tourStep(p, i + 1, target);
      if (i === 2) {
        expect(await p.count('#room-roles .roles li')).toBe(4);
        expect(await p.getAttribute('#roles-fold', 'aria-expanded')).toBe('true');
      }
      if (i === 3) expect(await p.count('#office-mini')).toBe(1);
    }
    expect(await size(p, 900, 640)).toEqual({ ok: true });
    await shortcut(p, 'Digit0', '0');
    await shortcut(p, 'Equal', '+');
    await shortcut(p, 'Equal', '+');
    await p.waitForFunction("Math.abs(innerWidth - 720) <= 1 && localStorage.getItem('office.size') === '125'");
    await tourStep(p, 7, '#sample-new');
    for (let i = 5; i >= 0; i--) {
      await p.click('.tour-actions button:nth-child(2)');
      // 720 CSS px에서는 펼친 양쪽 칸 사이에 검토 말풍선이 들어갈 폭이 없다.
      await tourStep(p, i + 1, i === 1 ? '#log' : stepTargets[i]);
    }
    await p.click('.tour-actions button:first-child');
    expect(await p.evaluate('document.activeElement.id')).toBe('help');
    expect(await p.getAttribute('#roles-fold', 'aria-expanded')).toBe('false');
    expect(await p.count('#office-mini')).toBe(0);
    expect(await stored()).toEqual(folded);

    await shortcut(p, 'Digit0', '0');
    await size(p, 1440, 900);
    await p.click('#info-side');
    await openTour(p);
    await nextTour(p);
    await tourStep(p, 2, stepTargets[1]);
    await nextTour(p);
    await tourStep(p, 3, '#info-rail');
    await nextTour(p);
    await p.waitForFunction('!!document.querySelector(\'.tour-card[data-step="5"]\')', 1200);
    await tourStep(p, 5, '#my-ais');
    expect(await p.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))")).toBe(false);
    expect(await p.count('.tour')).toBe(0);
    expect(await p.evaluate('document.activeElement.id')).toBe('help');
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    await deleteSample(p);
    await p.click(`[data-room="${original}"]`);
    if (await railed() !== wasRailed) await p.click('#info-side');
    await restoreRail();
    await restore();
    await restoreSize();
    await restoreRoles();
    await restoreOffice();
    await size(p, 1440, 900);
  }
  expect((await inv(p, 'room_list')).ok).toEqual(before);
  expect(await p.getAttribute('#rooms .room[aria-current="true"]', 'data-room')).toBe(original);
});

test('왼쪽 띠에서 시작 가이드는 상태 줄, 설정과 도움말, 샘플의 새 방을 가리킨다', async ({ tauriPage: p }) => {
  const restore = await keep(p, 'office.tour');
  const original = await p.getAttribute('#rooms .room[aria-current="true"]', 'data-room');
  const rightWasFolded = !!await p.count('#info[data-rail]');
  try {
    if (rightWasFolded) await p.click('#info-side');
    await p.click('#side-rail');
    await openTour(p);
    const targets = [...stepTargets];
    targets[4] = '#rail-ais';
    for (const [i, target] of targets.entries()) {
      if (i) await nextTour(p);
      await tourStep(p, i + 1, target);
    }
    await shortcut(p, 'Escape', 'Escape', false);
    expect(await p.count('nav.side[data-rail]')).toBe(1);
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    await p.click('#side-rail[aria-expanded="false"]');
    await deleteSample(p);
    await p.click(`[data-room="${original}"]`);
    if (rightWasFolded) await p.click('#info-side');
    await restore();
  }
});

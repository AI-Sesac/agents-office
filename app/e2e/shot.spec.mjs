import { test, expect, setText, openRoom, aiReady, keep, keepSize, inv, shortcut, openTour, tourStep, nextTour, deleteSample } from './fixtures.mjs';
// 화면 모양을 그림으로 남긴다(e2e/shot-*.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 다른 시험이 만든 자료가 있어야 한다: npm run e2e 다음에 e2e/run.sh shot.spec.mjs
// 화면이 바뀐 직후에 찍으면 바뀌기 전 모습이 찍힌다. 잠깐 기다린다.
const settle = () => new Promise((r) => setTimeout(r, 400));

test('화면 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await p.waitForSelector('#my-ais [data-status]:not([data-status=""])');
  await openRoom(p, '인사 파일');
  await p.waitForSelector('#log .bubble');
  await settle();
  await p.screenshot({ path: 'e2e/shot-main.png' });
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector('#office[data-ready]', 30000);
  await new Promise((r) => setTimeout(r, 1500));
  await p.screenshot({ path: 'e2e/shot-office.png' });
  await p.click('#view-chat');
  await p.click('#ai-manage');
  await settle();
  await p.screenshot({ path: 'e2e/shot-ai.png' });
  await p.click('#ai-close');
  await p.click('#roles-edit');
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
  await p.evaluate(`(document.querySelector('#team tr[data-role="review"] input[data-ai="codex"]').click(), true)`);
  await settle();
  await p.screenshot({ path: 'e2e/shot-roles.png' });
  await p.click('#team-cancel');
  await openRoom(p, '인사 파일');
  await p.click('#room-delete');
  await settle();
  await p.screenshot({ path: 'e2e/shot-delete.png' });
  await p.click('#delete-cancel');
  await openRoom(p, '카드 방');
  await p.waitForSelector('#cards .card');
  await settle();
  await p.screenshot({ path: 'e2e/shot-card.png' });
  await openRoom(p, '색 묻기');
  await p.waitForSelector('#log .bubble');
  await setText(p, '#msg', '이것도 봐 줘 @영');
  await p.waitForSelector('#at-list li');
  await settle();
  await p.screenshot({ path: 'e2e/shot-at.png' });
  await setText(p, '#msg', '');
  await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-enter', { paths: [], position: { x: 1, y: 1 } }).then(() => true)`);
  await settle();
  await p.screenshot({ path: 'e2e/shot-drop.png' });
  await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-leave', {}).then(() => true)`);
  await p.click('#new-room');
  await aiReady(p);
  await setText(p, '#new-topic', '블로그 글');
  await settle();
  await p.screenshot({ path: 'e2e/shot-new.png' });
  await setText(p, '#new-folder-name', '블로그');
  await settle();
  await p.screenshot({ path: 'e2e/shot-new-hangul.png' });
  await p.click('#new-cancel');
});

test('설정 창 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restoreTheme = await keep(p, 'office.theme');
  const restoreNotify = await keep(p, 'office.notify');
  const restoreSize = await keepSize(p);
  const initial = await p.evaluate("localStorage.getItem('office.theme')");
  try {
    await shortcut(p, 'Digit0', '0');
    expect(await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 900 })).toEqual({ ok: true });
    await p.waitForFunction('innerWidth === 1440');
    const height = await p.evaluate('innerHeight');
    if (height !== 900) expect(await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 1800 - height })).toEqual({ ok: true });
    await p.waitForFunction('innerWidth === 1440 && innerHeight === 900');
    await p.click('#settings');
    await p.click('#settings-theme [data-item="light"]');
    await settle();
    await p.screenshot({ path: 'e2e/shot-settings.png' });
    const prefix = process.env.OFFICE_SETTINGS_SHOT_PREFIX;
    if (prefix) {
      for (const tab of ['theme', 'size', 'update', 'newroom', 'allow']) {
        await p.click('#settings-tab-' + tab);
        if (tab === 'allow') await p.waitForSelector('#allow-empty, [data-allow]');
        if (tab === 'newroom') await p.waitForFunction("!!document.querySelector('#settings-base')?.textContent");
        await settle();
        await p.screenshot({ path: prefix + tab + '.png' });
      }
    }
    for (const theme of ['light', 'dark']) {
      await p.click('#settings-tab-theme');
      await p.click(`#settings-theme [data-item="${theme}"]`);
      await p.waitForFunction(`document.documentElement.dataset.palette === '${theme}'`);
      await p.click('#settings-tab-notify');
      await expect(p.locator('#settings-tab-notify')).toHaveText('알림');
      await settle();
      await p.screenshot({ path: `/tmp/settings-tab-notify-${theme}.png` });
      await p.click('#settings-tab-control');
      await expect(p.locator('#settings-browser-on')).toHaveAttribute('aria-pressed', 'true');
      await settle();
      await p.screenshot({ path: `/tmp/settings-tab-control-${theme}.png` });
      await p.click('#settings-tab-privacy');
      await expect(p.locator('#settings-privacy-title')).toHaveText('개인정보 처리 방침 및 보안 안내');
      await settle();
      await p.screenshot({ path: `/tmp/settings-tab-privacy-${theme}.png` });
    }
  } finally {
    try {
      if (await p.count('#settings-sheet')) {
        await p.click('#settings-tab-theme');
        const id = await p.evaluate(`[...document.querySelectorAll('#settings-theme [data-item]')].find(el => el.dataset.item === ${JSON.stringify(initial)})?.dataset.item ?? 'system'`);
        await p.click(`#settings-theme [data-item="${id}"]`);
        await p.click('#settings-close');
      }
    } finally {
      await restoreTheme();
      await restoreNotify();
      await restoreSize();
    }
  }
});

test('라이트 테마 샘플 방과 시작 가이드 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restoreSize = await keepSize(p);
  const restoreRail = await keep(p, 'office.info.rail');
  const restoreTheme = await keep(p, 'office.theme');
  const initialTheme = await p.evaluate("localStorage.getItem('office.theme') ?? 'system'");
  const before = (await inv(p, 'room_list')).ok;
  const original = await p.evaluate("document.querySelector('#rooms .room[aria-current=true]')?.dataset.room ?? null");
  const wasRailed = await p.count('#info[data-rail]');
  const theme = async (mode) => {
    await p.click('#settings');
    await p.click(`#settings-theme [data-item="${mode}"]`);
    await p.click('#settings-close');
  };
  try {
    await shortcut(p, 'Digit0', '0');
    expect(await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 900 })).toEqual({ ok: true });
    await p.waitForFunction("innerWidth === 1440");
    await theme('light');
    if (wasRailed) await p.click('#info-side');
    await openTour(p);
    await shortcut(p, 'Escape', 'Escape', false);
    await p.waitForSelector('#log [data-role="review"]');
    await p.waitForSelector('#office-mini[data-ready]', 30000);
    await settle();
    await p.screenshot({ path: 'e2e/shot-tour-sample-room.png' });

    await openTour(p);
    await nextTour(p);
    await tourStep(p, 2, '#log [data-role="review"]');
    await settle();
    await p.screenshot({ path: 'e2e/shot-tour-step2-review.png' });
    for (let i = 2; i < 7; i++) await nextTour(p);
    await tourStep(p, 7, '#sample-new');
    await settle();
    await p.screenshot({ path: 'e2e/shot-tour-step7-newroom.png' });
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    if (wasRailed && !await p.count('#info[data-rail]')) await p.click('#info-side');
    if (!before.some((room) => room.kind === 'sample')) await deleteSample(p);
    if (original) await p.click(`[data-room="${original}"]`);
    if (await p.count('#settings-sheet')) await p.click('#settings-close');
    await theme(initialTheme);
    await restoreTheme();
    await restoreRail();
    await restoreSize();
  }
});

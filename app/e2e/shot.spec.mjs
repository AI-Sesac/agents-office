import fs from 'node:fs';
import path from 'node:path';
import { test, expect, setText, openRoom, createRoom, openSections, aiReady, keep, keepMyAisExpanded, keepSize, inv, shortcut, openTour, tourStep, nextTour, deleteSample } from './fixtures.mjs';
// 화면 모양을 그림으로 남긴다(e2e/shot-*.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 앞 시험에서 캡처할 방이 만들어지지 않았으면 AI 없이 예시 방을 준비한다.
// 화면이 바뀐 직후에 찍으면 바뀌기 전 모습이 찍힌다. 잠깐 기다린다.
const settle = () => new Promise((r) => setTimeout(r, 400));
const shotDir = process.env.OFFICE_SHOT_DIR ?? 'e2e';
const shot = (name) => path.join(shotDir, name);

test('화면 캡처', async ({ tauriPage: p }) => {
  const before = (await inv(p, 'room_list')).ok;
  const topics = before.map((room) => room.topic);
  let example;
  const mainRoom = '인사 파일';
  const cardRoom = '카드 방';
  const filesRoom = '색 묻기';
  const complete = [mainRoom, cardRoom, filesRoom].every((topic) => topics.includes(topic));
  const fallback = '화면 확인 방';
  const restoreRail = await keep(p, 'office.info.rail');
  const restoreAis = await keepMyAisExpanded(p);
  const wasRailed = !!await p.count('#info[data-rail]');
  try {
    if (wasRailed) await p.click('#info-side');
    if (!complete) {
      await p.waitForSelector('#rooms .room');
      await createRoom(p, fallback);
      example = (await inv(p, 'room_list')).ok.find((room) => room.topic === fallback);
      const createdAt = new Date().toISOString();
      expect(await inv(p, 'message_add', { message: {
        id: crypto.randomUUID(), roomId: example.id, author: 'user', body: '작업 내용을 확인해 주세요.', createdAt, attachments: [],
      } })).toEqual({ ok: 1 });
      expect(await inv(p, 'confirm_add', { confirm: {
        id: crypto.randomUUID(), roomId: example.id, kind: 'run', summary: '시험을 돌릴까요?', detail: 'echo 확인', createdAt,
      } })).toEqual({ ok: null });
      fs.writeFileSync(path.join(example.folder, '영업시간.txt'), '평일 9시~18시');
      await openRoom(p, before[0].topic);
    }
    await p.waitForSelector('#my-ais [data-status]:not([data-status=""])');
    await openRoom(p, complete ? mainRoom : fallback);
    await p.waitForSelector('#log .bubble');
    await settle();
    await p.screenshot({ path: shot('shot-main.png') });
    await p.waitForSelector('#office-mini[data-ready]', 30000);
    await p.click('#office-mini');
    await p.waitForSelector('#office[data-ready]', 30000);
    await new Promise((r) => setTimeout(r, 1500));
    await p.screenshot({ path: shot('shot-office.png') });
    await p.click('#view-chat');
    await p.click('#ai-manage');
    await settle();
    await p.screenshot({ path: shot('shot-ai.png') });
    await p.click('#ai-close');
    await p.click('#roles-edit');
    await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
    await p.evaluate(`(document.querySelector('#team tr[data-role="review"] input[data-ai="codex"]').click(), true)`);
    await settle();
    await p.screenshot({ path: shot('shot-roles.png') });
    await p.click('#team-cancel');
    await openRoom(p, complete ? mainRoom : fallback);
    await p.click('#room-delete');
    await settle();
    await p.screenshot({ path: shot('shot-delete.png') });
    await p.click('#delete-cancel');
    await openRoom(p, complete ? cardRoom : fallback);
    await p.waitForSelector('#cards .card');
    await settle();
    await p.screenshot({ path: shot('shot-card.png') });
    await p.click('#office-fold');
    await p.click('#roles-fold');
    await expect(p.locator('#office-fold')).toHaveAttribute('aria-expanded', 'false');
    await expect(p.locator('#roles-fold')).toHaveAttribute('aria-expanded', 'false');
    await settle();
    await p.screenshot({ path: shot('shot-right-folded.png') });
    await openSections(p);
    await openRoom(p, complete ? filesRoom : fallback);
    await p.waitForSelector('#log .bubble');
    await setText(p, '#msg', '이것도 봐 줘 @영');
    await p.waitForSelector('#at-list li');
    await settle();
    await p.screenshot({ path: shot('shot-at.png') });
    await setText(p, '#msg', '');
    await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-enter', { paths: [], position: { x: 1, y: 1 } }).then(() => true)`);
    await settle();
    await p.screenshot({ path: shot('shot-drop.png') });
    await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-leave', {}).then(() => true)`);
    await p.click('#new-room');
    await aiReady(p);
    await setText(p, '#new-topic', '블로그 글');
    await settle();
    await p.screenshot({ path: shot('shot-new.png') });
    await setText(p, '#new-folder-name', '블로그');
    await settle();
    await p.screenshot({ path: shot('shot-new-hangul.png') });
    await p.click('#new-cancel');
  } finally {
    if (example) {
      await inv(p, 'room_delete', { id: example.id });
      await openRoom(p, before[0].topic);
    }
    if (wasRailed && await p.count('#info-side[aria-expanded="true"]')) await p.click('#info-side');
    await restoreRail();
    await restoreAis();
  }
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
    await p.screenshot({ path: shot('shot-settings.png') });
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
    for (const theme of ['light', 'dark', 'solarized-dark']) {
      await p.click('#settings-tab-theme');
      await p.click(`#settings-theme [data-item="${theme}"]`);
      await p.waitForFunction(`document.documentElement.dataset.palette === '${theme}'`);
      await p.click('#settings-tab-notify');
      await expect(p.locator('#settings-tab-notify')).toHaveText('알림');
      await settle();
      await p.screenshot({ path: theme === 'solarized-dark' ? '/tmp/settings-notify-solarized.png' : `/tmp/settings-tab-notify-${theme}.png` });
      await p.click('#settings-tab-control');
      await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'true');
      if (theme === 'solarized-dark') {
        await p.evaluate(`document.querySelector('[data-mcp-refresh="codex"]').scrollIntoView({ block: 'nearest' })`);
      }
      await settle();
      await p.screenshot({ path: theme === 'solarized-dark' ? '/tmp/settings-control-solarized.png' : `/tmp/settings-tab-control-${theme}.png` });
      if (theme === 'solarized-dark') continue;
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
    await openSections(p);
    await p.waitForSelector('#office-mini[data-ready]', 30000);
    await settle();
    await p.screenshot({ path: shot('shot-tour-sample-room.png') });

    await openTour(p);
    await nextTour(p);
    await tourStep(p, 2, '#log [data-role="review"]');
    await settle();
    await p.screenshot({ path: shot('shot-tour-step2-review.png') });
    for (let i = 2; i < 7; i++) await nextTour(p);
    await tourStep(p, 7, '#sample-new');
    await settle();
    await p.screenshot({ path: shot('shot-tour-step7-newroom.png') });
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

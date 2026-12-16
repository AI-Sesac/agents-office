import fs from 'node:fs';
import path from 'node:path';
import {
  test, expect, inv, DATA, openRoom, openSections, keep, keepMyAisExpanded, keepSize, shortcut,
  openTour, nextTour, tourStep, aiReady, chooseLanguage, storedLanguage, restoreLanguage,
  restorePaneState, restartLangFile, languageBeforeTest,
} from './fixtures.mjs';

import { checkNarrowButtons, englishScreen, inspectScreen, resize, screenLang, setTextSize } from './en-check.mjs';

const sizes = [[1440, 900], [1100, 640]];
async function checkScreens(p, percent) {
  expect(fs.existsSync(restartLangFile), '이전 재시작 시험의 언어를 먼저 복구해야 합니다').toBe(false);
  const originalLanguage = await storedLanguage(p);
  const restoreTour = await keep(p, 'office.tour');
  const restoreRail = await keep(p, 'office.info.rail');
  const restoreSize = await keepSize(p);
  const restoreAis = await keepMyAisExpanded(p);
  const wasRailed = !!await p.count('#info[data-rail]');
  const before = (await inv(p, 'room_list')).ok;
  await p.waitForSelector(before.length ? '#rooms .room[aria-current="true"]' : '#empty-tour');
  const originalRoom = await p.evaluate("document.querySelector('#rooms .room[aria-current=true]')?.dataset.room ?? null");
  const id = crypto.randomUUID();
  const topic = 'English screen check';
  const folder = fs.mkdtempSync(path.join(DATA, 'english-screen-'));
  const createdAt = new Date().toISOString();
  const problems = [];
  const inspect = async (name, width) => {
    const issues = await inspectScreen(p, `shot-${screenLang}-${name}-${width}-${percent}.png`, { checkHangul: englishScreen });
    problems.push(...issues.map(issue => `${width} ${percent}% ${name}: ${issue}`));
  };
  let initialSize;
  try {
    await shortcut(p, 'Digit0', '0');
    initialSize = await p.evaluate('[innerWidth, innerHeight]');
    await chooseLanguage(p, screenLang);
    await p.waitForSelector('#my-ais[data-folded=false]');
    if (!before.length) {
      for (const [width, height] of sizes) {
        await shortcut(p, 'Digit0', '0');
        await resize(p, width, height);
        await setTextSize(p, width, percent);
        const [first, second, verticalGap] = await p.evaluate(`(() => {
          const [a, b] = [...document.querySelectorAll('#empty > button')].map(el => el.getBoundingClientRect());
          return [Math.round(a.width), Math.round(b.width), Math.round(b.top - a.bottom)];
        })()`);
        expect(first).toBeGreaterThanOrEqual(180);
        expect(second).toBe(first);
        if (verticalGap >= 0) expect(verticalGap).toBe(12);
        await inspect('empty', width);
      }
    }
    const roles = ['lead', 'design', 'build', 'review'];
    expect(await inv(p, 'room_create', { room: {
      id, topic, folder, createdAt, kind: 'normal', mode: 'team', ais: ['claude'],
      roles: Object.fromEntries(roles.map(role => [role, 'claude'])),
      levels: Object.fromEntries(roles.map(role => [role, 'low'])), models: {},
    } })).toEqual({ ok: null });
    expect(await inv(p, 'message_add', { message: {
      id: crypto.randomUUID(), roomId: id, author: 'user', body: 'Please check the work.', createdAt, attachments: [],
    } })).toEqual({ ok: 1 });
    expect(await inv(p, 'confirm_add', { confirm: {
      id: crypto.randomUUID(), roomId: id, kind: 'run', summary: 'Run the checks?', detail: 'npm test', createdAt,
    } })).toEqual({ ok: null });
    for (const [width, height] of sizes) {
      await shortcut(p, 'Digit0', '0');
      await resize(p, width, height);
      await setTextSize(p, width, percent);
      const check = (name) => inspect(name, width);
      if (width === 1440) {
        // 샘플 가이드를 열면 앱이 방 목록을 다시 읽는다.
        await openTour(p);
        await shortcut(p, 'Escape', 'Escape', false);
        await openRoom(p, topic);
        if (wasRailed) await p.click('#info-side');
        await openSections(p);
        await p.waitForSelector('#cards .card');
        await p.waitForSelector('#office-mini[data-ready]', 30000);
      }
      await check('main');
      await p.click('#side-rail');
      await check('status');
      await p.click('#side-rail');
      await p.click('#office-mini');
      await p.waitForSelector('#office[data-ready]', 30000);
      await check('office');
      await p.click('#view-chat');
      const narrow = englishScreen && width === 1440 && percent === 100;
      for (const [open, name, close] of [
        ['#ai-manage', 'ai', '#ai-close'],
        ['#roles-edit', 'roles', '#team-cancel'],
        ['#room-delete', 'delete', '#delete-cancel'],
      ]) {
        await p.click(open);
        await p.waitForSelector(close);
        if (name === 'roles') {
          await p.waitForFunction("document.querySelectorAll('#team select[data-model] option').length > 4", 30000);
        }
        if (narrow && name === 'roles') await checkNarrowButtons(p, '.sheet:has(> #team)', [
          ['#team-save', 96, 46], ['#team-cancel', 96, 46], ['#team-recommend', 96, 46],
        ]);
        if (narrow && name === 'delete') await checkNarrowButtons(p, '.sheet:has(> #delete-title)', [
          ['#delete-confirm', 96, 46], ['#delete-cancel', 96, 46],
        ]);
        if (narrow && name === 'ai') await checkNarrowButtons(p, '.ai-setup-sheet', [['#ai-find', 112, 46]]);
        await check(name);
        await p.click(close);
      }
      await p.evaluate("(document.querySelector('#cards').scrollIntoView({ block: 'end' }), true)");
      await check('card');
      await p.evaluate("(document.querySelector('#info').scrollTop = 0, true)");
      await p.click('#new-room');
      await p.click('#new-mode-team');
      await aiReady(p);
      await check('new');
      await p.click('#new-roles-edit');
      if (narrow) await checkNarrowButtons(p, '.sheet.new-team', [
        ['#new-roles-done', 96, 38], ['#new-team-recommend', 96, 38],
        ['#new-create', 96, 46], ['#new-cancel', 96, 46],
      ]);
      await check('new-roles');
      await p.click('#new-cancel');
      await p.click('#settings');
      const tabs = await p.evaluate("[...document.querySelectorAll('#settings-sheet button[data-tab]')].map(el => el.dataset.tab)");
      expect(tabs).toHaveLength(10);
      for (const tab of tabs) {
        await p.click('#settings-tab-' + tab);
        await p.waitForSelector(`#settings-sheet[data-tab="${tab}"]`);
        if (tab === 'licenses') await p.waitForSelector('#settings-licenses [data-package="react"]');
        if (tab === 'allow') await p.waitForSelector('#allow-empty, [data-allow]');
        if (tab === 'newroom') await p.waitForFunction("!!document.querySelector('#settings-base')?.textContent");
        if (narrow && tab === 'newroom') await checkNarrowButtons(p, '#settings-sheet', [
          ['#settings-base-pick', 96, 46], ['#settings-base-reset', 96, 46],
        ]);
        if (narrow && tab === 'control') {
          await p.waitForSelector('#settings-browser-open, #settings-browser-get');
          const browserAction = await p.count('#settings-browser-open') ? '#settings-browser-open' : '#settings-browser-get';
          await checkNarrowButtons(p, '#settings-sheet', [[browserAction, 128, 38], ['#settings-browser-clear', 128, 38]]);
        }
        await check('settings-' + tab);
      }
      await p.click('#settings-close');
      await p.click('#help');
      const helpTabs = await p.evaluate("[...document.querySelectorAll('[id^=help-tab-]')].map(el => el.id)");
      for (const tab of helpTabs) {
        await p.click('#' + tab);
        await p.evaluate("document.querySelectorAll('#help-body details').forEach(el => { el.open = true })");
        await check(tab);
      }
      await p.click('#help-tour');
      for (const step of [1, 2, 3]) {
        if (step > 1) await nextTour(p);
        await tourStep(p, step);
        await check('tour-' + step);
      }
      await shortcut(p, 'Escape', 'Escape', false);
      await openRoom(p, topic);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  } finally {
    try {
      if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
      for (const close of ['#help-close', '#settings-close', '#new-cancel', '#delete-cancel', '#team-cancel', '#ai-close']) {
        if (await p.count(close)) await p.click(close);
      }
      const samples = (await inv(p, 'room_list')).ok.filter(room => room.kind === 'sample' && !before.some(saved => saved.id === room.id));
      for (const roomId of [id, ...samples.map(room => room.id)]) {
        if (await p.count(`#rooms [data-room="${roomId}"]`)) {
          await p.click(`#rooms [data-room="${roomId}"]`);
          await p.click('#room-delete');
          await p.click('#delete-confirm');
          await p.waitForFunction(`!document.querySelector('#rooms [data-room="${roomId}"]')`);
        } else {
          await inv(p, 'room_delete', { id: roomId });
        }
      }
      if (originalRoom) await p.click(`#rooms [data-room="${originalRoom}"]`);
      if (!!await p.count('#info[data-rail]') !== wasRailed && await p.count('#info-side')) await p.click('#info-side');
    } finally {
      try {
        fs.rmdirSync(folder);
        await shortcut(p, 'Digit0', '0');
        if (initialSize) await resize(p, ...initialSize);
        await restoreSize();
        await restoreRail();
        await restoreAis();
        await restoreTour();
      } finally {
        await restoreLanguage(p, originalLanguage);
      }
    }
  }

  // 재시작 시험이 읽을 원래 값을 e2e/.data에 먼저 보관한다. 중간에 끊기면
  // en-restart.spec을 실행해 원래 언어를 복구한다.
  if (!englishScreen || percent !== 125) return;
  const original = languageBeforeTest(p);
  fs.writeFileSync(restartLangFile, JSON.stringify(original), { flag: 'wx' });
  try {
    await chooseLanguage(p, screenLang);
    await restorePaneState(p, { restoreLang: false });
  } catch (error) {
    await restoreLanguage(p, original);
    fs.unlinkSync(restartLangFile);
    throw error;
  }
}

test.describe.configure({ mode: 'serial' });
for (const percent of [100, 115, 125]) {
  test(`${screenLang} 화면 ${percent}%의 잘림과 필수 칸을 확인한다`, async ({ tauriPage: p }) => {
    test.setTimeout(300000);
    await checkScreens(p, percent);
  });
}

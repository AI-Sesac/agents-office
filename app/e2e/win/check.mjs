// 실행 및 정리는 이 폴더의 README.md를 따른다.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as waitMs } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { checkChat, seedChat } from './chat.mjs';
import { inspectScreen } from '../en-inspect.mjs';

const [dataDir, lang = 'en', endpoint = 'http://127.0.0.1:19226'] = process.argv.slice(2);
assert.ok(path.win32.isAbsolute(dataDir ?? ''), 'Pass the Windows OFFICE_DATA_DIR');
assert.ok(['en', 'ko'].includes(lang), 'Pass en or ko');
process.env.OFFICE_SHOT_DIR ??= `office-${lang}-win-shots`;

const browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 });
try {
  const findPage = () => browser.contexts().flatMap(context => context.pages()).find(p => /tauri\.localhost/.test(p.url()));
  let page = findPage();
  for (let attempt = 0; !page && attempt < 40; attempt++) {
    await waitMs(250);
    page = findPage();
  }
  assert.ok(page, 'Agent Office WebView2 page missing');
  const cdp = await page.context().newCDPSession(page);
  const inspectPage = {
    evaluate: script => page.evaluate(script),
    // Playwright uses the CSS viewport and crops the WebView2 image at native zoom.
    async screenshot({ path: filename }) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(filename, Buffer.from(data, 'base64'));
    },
  };
  const inspectNativeSelects = () => page.evaluate(() => {
    const issues = [];
    for (const select of document.querySelectorAll('select')) {
      const option = select.selectedOptions[0];
      if (!option?.textContent || !select.getClientRects().length || getComputedStyle(select).visibility !== 'visible') continue;
      // Native controls reserve space for the arrow that DOM text ranges cannot measure.
      const probe = select.cloneNode(false);
      probe.removeAttribute('id');
      probe.append(option.cloneNode(true));
      const style = getComputedStyle(select);
      Object.assign(probe.style, {
        position: 'absolute', visibility: 'hidden', width: 'max-content', minWidth: '0', maxWidth: 'none',
        font: style.font, padding: style.padding, border: style.border,
      });
      select.after(probe);
      const needed = probe.getBoundingClientRect().width;
      probe.remove();
      if (needed > select.getBoundingClientRect().width + 1) {
        issues.push(`Native select clipped (${select.getAttribute('aria-label') ?? select.id}): ${option.textContent}`);
      }
    }
    return issues;
  });
  page.setDefaultTimeout(15000);
  const visible = selector => page.locator(selector).waitFor();
  const click = selector => page.locator(selector).click();
  const invoke = (cmd, args) => page.evaluate(({ cmd, args }) => window.__TAURI__.core.invoke(cmd, args), { cmd, args });
  await visible('#side-rail');
  assert.equal(await invoke('base_folder_default'), path.win32.join(dataDir, 'rooms'));

  const waitSize = (w, h) => page.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 1 && Math.abs(innerHeight - height) <= 1, [w, h]);
  let problemCount = 0;
  const checkAtSizes = async (visit, smallSizes = false) => {
    for (const [width, height] of [[1440, 900], [1100, 640]]) {
      for (const percent of smallSizes ? [85, 90, 100, 115, 125] : [100, 115, 125]) {
        const key = async code => page.evaluate(code => {
          window.dispatchEvent(new KeyboardEvent('keydown', {
            code, key: { Digit0: '0', Minus: '-', Equal: '=' }[code], ctrlKey: true, bubbles: true, cancelable: true,
          }));
        }, code);
        await key('Digit0');
        await page.waitForFunction(() => localStorage.getItem('office.size') === '100' || !localStorage.getItem('office.size'));
        await invoke('e2e_window', { action: 'size', width, height });
        await waitSize(width, height);
        const steps = percent < 100 ? [90, 85].filter(step => step >= percent) : [115, 125].filter(step => step <= percent);
        for (const step of steps) {
          await key(percent < 100 ? 'Minus' : 'Equal');
          await page.waitForFunction(value => localStorage.getItem('office.size') === value, String(step));
        }
        await waitSize(width * 100 / percent, height * 100 / percent);
        const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        console.log(JSON.stringify({ lang, width, height, percent, viewport }));
        const check = async (screen, selector, required = []) => {
          if (selector) await visible(selector);
          const file = `${screen}-${width}-${percent}.png`;
          const issues = [...await inspectScreen(inspectPage, file, { checkHangul: lang === 'en', required }), ...await inspectNativeSelects()];
          problemCount += issues.length;
          console.log(JSON.stringify({ screen, width, percent, file, issues }));
        };

        await visit(check, percent);
      }
    }
  };

  const chat = process.env.OFFICE_WIN_CHAT === '1';
  if (chat) {
    const intro = '.tour-card[data-step="0"][data-waiting="false"]';
    assert.equal(await invoke('tour_auto'), true);
    await visible(intro);
    const sample = await invoke('room_list');
    assert.deepEqual(sample.map(room => room.kind), ['sample']);
    if (await page.evaluate(() => document.documentElement.lang) !== lang) {
      // 초기 언어를 바꾸면 빈 자료에서 그 언어로 샘플을 다시 만든다.
      await invoke('room_delete', { id: sample[0].id });
      assert.deepEqual(await invoke('room_list'), []);
      await page.evaluate(() => localStorage.clear());
      await page.addInitScript(lang => {
        Object.defineProperty(navigator, 'languages', { value: [lang] });
      }, lang);
      await page.reload();
      await visible(intro);
    }
    assert.deepEqual((await invoke('room_list')).map(({ kind, topic }) => [kind, topic]), [
      ['sample', lang === 'en' ? 'Getting started' : '시작 가이드'],
    ]);
    assert.equal(await page.evaluate(() => localStorage.getItem('office.tour')), null);
    assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
    await checkAtSizes(check => check('tour-intro', intro, [
      '#tour-title', '#tour-description', `${intro} .tour-actions button:first-child`, `${intro} .primary`,
    ]));
    await click(`${intro} .tour-actions button:first-child`);
  }

  const topic = 'English screen check';
  const saved = (await invoke('room_list')).find(room => room.topic === topic);
  const id = saved?.id ?? randomUUID();
  const ais = ['claude', 'codex', 'gemini'];
  const room = {
    id, topic, folder: path.win32.join(dataDir, 'english-check'),
    createdAt: new Date().toISOString(), kind: 'normal', mode: 'team', ais,
    roles: { lead: 'claude', design: 'codex', build: 'codex', review: 'gemini' },
    levels: { lead: 'high', design: 'medium', build: 'medium', review: 'high' }, models: {},
  };
  if (!saved) await invoke('room_create', { room });
  const chatRoom = { ...room, id: randomUUID(), topic: 'Draft review', folder: path.win32.join(dataDir, 'draft-review') };
  if (chat) {
    assert.match(await invoke('which', { cmd: 'claude' }), /[\\/]e2e[\\/]win[\\/]fake[\\/]claude\.cmd$/i);
    await seedChat(invoke, chatRoom);
  }
  if (!saved || chat) await page.reload();
  await visible('#side-rail');
  await click('#settings');
  await click('#settings-tab-lang');
  await click(`#settings-lang [data-item="${lang}"]`);
  await page.waitForFunction(value => document.documentElement.lang === value, lang);
  await click('#settings-close');

  if (await page.locator('#my-ais[data-folded=true]').count()) await click('#ais-fold');

  const openRoom = async () => {
    await click(`#rooms [data-room="${id}"]`);
    await page.waitForFunction(() => document.querySelector('#topic')?.textContent === 'English screen check');
    for (const toggle of ['office-fold', 'roles-fold']) {
      if (await page.locator(`#${toggle}[aria-expanded="false"]`).count()) await click('#' + toggle);
    }
  };
  await checkAtSizes(async (check, percent) => {
    await openRoom();
    if (percent < 100) {
      const usageLabel = '#my-ais .ai-row[data-ai="claude"] .sub > span:first-child';
      await visible(usageLabel);
      await check('main', '#room-roles', [usageLabel]);
      return;
    }
    await check('main', '#room-roles');
    await click('#roles-edit');
    await page.waitForFunction(() => document.querySelectorAll('#team input[type=checkbox]:checked').length === 3 && document.querySelectorAll('#team select[data-model] option').length > 4);
    await check('room-roles', '#team');
    await click('#team-cancel');

    await click('#new-room');
    await click('#new-mode-team');
    await page.waitForFunction(() => document.querySelectorAll('.sheet .checks input:checked').length === 3);
    await check('new-team', '#new-roles-edit');
    await click('#new-roles-edit');
    await page.waitForFunction(() => document.querySelector('#new-team [data-role=review] select[data-model]')?.selectedOptions[0]?.textContent.includes('Gemini'));
    await page.locator('#new-team').scrollIntoViewIfNeeded();
    await check('new-roles', '#new-team');
    await click('#new-roles-done');
    await click('#new-mode-solo');
    await check('new-solo', '#new-roles');
    await click('#new-cancel');

    await click('#settings');
    const settings = await page.locator('#settings-sheet button[data-tab]').evaluateAll(els => els.map(el => el.dataset.tab));
    assert.equal(settings.length, 10);
    for (const tab of settings) {
      await click('#settings-tab-' + tab);
      if (tab === 'licenses') await visible('#settings-licenses [data-package="react"]');
      if (tab === 'allow') await visible('#allow-empty, [data-allow]');
      if (tab === 'newroom') await page.waitForFunction(() => !!document.querySelector('#settings-base')?.textContent);
      await check('settings-' + tab, `#settings-sheet[data-tab="${tab}"]`);
    }
    await click('#settings-close');
    await click('#help');
    const help = await page.locator('[id^=help-tab-]').evaluateAll(els => els.map(el => el.id));
    assert.ok(help.length);
    for (const tab of help) {
      await click('#' + tab);
      await page.locator('#help-body details').evaluateAll(els => els.forEach(el => { el.open = true; }));
      await check(tab);
    }

    await click('#help-tour');
    for (let step = 1; step <= 7; step++) {
      const card = `.tour-card[data-step="${step}"][data-waiting="false"]`;
      await check('tour-' + step, card);
      await click(card + ' .primary');
    }
  }, chat);
  if (chat) {
    await checkAtSizes(check => checkChat({ page, dataDir, room: chatRoom, check, click, visible }));
  }
  if (problemCount) process.exitCode = 1;
} finally {
  await browser.close();
}

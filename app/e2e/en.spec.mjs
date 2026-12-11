import fs from 'node:fs';
import path from 'node:path';
import {
  test, expect, inv, DATA, openRoom, openSections, keep, keepMyAisExpanded, keepSize, shortcut,
  openTour, nextTour, tourStep, aiReady, chooseLanguage, storedLanguage, restoreLanguage,
  restorePaneState, restartLangFile, languageBeforeTest,
} from './fixtures.mjs';

// 사용자가 넣었거나 이전 언어로 저장된 값은 바뀌지 않는다.
const userText = [
  '#rooms .room b', '#topic', '[aria-labelledby="delete-title"] strong', // 방 이름
  '#rooms .room small', '.map-list .text', // 이전 대화의 미리보기
  '#log .bubble', '#log [data-app-line]', '#log .quote span', '#log .blocked pre', // 기존 대화와 도구 원문
  '.chip b', '#at-list', '#new-folder', '#settings-base', // 파일 이름과 경로
  '#cards .card > b span', '#cards pre', '#cards .files', // AI가 쓴 요약과 실행 원문
  '#log .note', '#problem pre', // AI 작업과 Rust/CLI 오류 원문
].join(', ');

// 언어 이름은 그 언어로 쓴다. 영어 화면에서도 한국어를 찾아 돌아갈 수 있다.
const nativeLanguageLabel = '#settings-lang [data-item="ko"]';

const sizes = [[1440, 900], [1100, 640]];
async function resize(p, width, height) {
  const size = (height) => inv(p, 'e2e_window', { action: 'size', width, height });
  expect(await size(height)).toEqual({ ok: true });
  await p.waitForFunction(`innerWidth === ${width}`);
  const actualHeight = await p.evaluate('innerHeight');
  if (actualHeight !== height) expect(await size(2 * height - actualHeight)).toEqual({ ok: true });
  await p.waitForFunction(`innerHeight === ${height}`);
}

test('영어 화면에 한글이나 잘린 글이 없다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  expect(fs.existsSync(restartLangFile), '이전 재시작 시험의 언어를 먼저 복구해야 합니다').toBe(false);
  const originalLanguage = await storedLanguage(p);
  const shotDir = process.env.OFFICE_SHOT_DIR ?? 'e2e';
  fs.mkdirSync(shotDir, { recursive: true });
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
    await p.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    // 방 주제는 권한 목록의 제목이나 버튼 이름(`<주제>: Revoke ...`)에도 섞여 나온다. 글에서 지우고 본다.
    const topics = (await inv(p, 'room_list')).ok.map(room => room.topic).filter(Boolean).sort((a, b) => b.length - a.length);
    const issues = await p.evaluate(`(() => {
      const excluded = ${JSON.stringify(userText)};
      const topics = ${JSON.stringify(topics)};
      const withoutTopics = value => topics.reduce((text, topic) => text.split(topic).join(''), value ?? '');
      const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
        && !el.closest('dialog:not([open])');
      const selector = el => el.id ? '#' + CSS.escape(el.id)
        : (el.parentElement?.closest('[id]')?.id ? '#' + CSS.escape(el.parentElement.closest('[id]').id) + ' ' : '')
          + el.localName + [...el.classList].map(c => '.' + CSS.escape(c)).join('');
      const direct = el => [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ').trim();
      const results = [];
      for (const el of document.querySelectorAll('body *')) {
        if (!visible(el) || el.closest(excluded) || el.closest('svg, canvas')) continue;
        const label = direct(el);
        const fields = [label, el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder')];
        if (!el.closest(${JSON.stringify(nativeLanguageLabel)})) {
          for (const value of new Set(fields)) {
            if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(withoutTopics(value))) results.push(selector(el) + ' Hangul: ' + value);
          }
        }
        const text = el.matches('button, label, summary, select') ? el.selectedOptions?.[0]?.textContent ?? el.innerText?.trim() : label;
        if (!text || el.closest('.sr-only')) continue;
        const style = getComputedStyle(el);
        const range = document.createRange();
        const words = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const lines = words.flatMap(node => {
          range.selectNodeContents(node);
          return [...range.getClientRects()];
        });
        // 안쪽 요소 자체가 맞아도 상태 줄처럼 바깥 칸에서 자를 수 있다.
        let scrolledX = false;
        let scrolledY = false;
        for (let parent = el; parent && parent !== document.body; parent = parent.parentElement) {
          const css = getComputedStyle(parent);
          const bounds = parent.getBoundingClientRect();
          const left = bounds.left + parent.clientLeft;
          const top = bounds.top + parent.clientTop;
          scrolledX ||= /auto|scroll/.test(css.overflowX);
          scrolledY ||= /auto|scroll/.test(css.overflowY);
          const cutX = !scrolledX && parent.clientWidth && /hidden|clip/.test(css.overflowX);
          const cutY = !scrolledY && parent.clientHeight && /hidden|clip/.test(css.overflowY);
          if (lines.some(line => (cutX && (line.left < left - 1 || line.right > left + parent.clientWidth + 1)) ||
                                 (cutY && (line.top < top - 1 || line.bottom > top + parent.clientHeight + 1)))) {
            results.push(selector(el) + ' clipped by ' + selector(parent) + ': ' + text);
            break;
          }
        }
        if ((el.clientWidth && el.scrollWidth > el.clientWidth + 1) ||
            (el.clientHeight && (el.matches('button, label, select') || /hidden|clip/.test(style.overflowY))
              && el.scrollHeight > el.clientHeight + 1)) {
          results.push(selector(el) + ' overflow [' + el.clientWidth + 'x' + el.clientHeight +
            ' → ' + el.scrollWidth + 'x' + el.scrollHeight + ']: ' + text);
        }
      }
      return [...new Set(results)];
    })()`);
    problems.push(...issues.map(issue => `${width} ${name}: ${issue}`));
    await p.screenshot({ path: path.join(shotDir, `shot-en-${name}${width === 1440 ? '' : '-narrow'}.png`) });
  };
  let initialSize;
  try {
    await shortcut(p, 'Digit0', '0');
    initialSize = await p.evaluate('[innerWidth, innerHeight]');
    await chooseLanguage(p, 'en');
    if (!before.length) {
      for (const [width, height] of sizes) {
        await resize(p, width, height);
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
      await resize(p, width, height);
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
      await check('new-roles');
      await p.click('#new-cancel');
      await p.click('#settings');
      const tabs = await p.evaluate("[...document.querySelectorAll('#settings-sheet button[data-tab]')].map(el => el.dataset.tab)");
      expect(tabs).toHaveLength(9);
      for (const tab of tabs) {
        await p.click('#settings-tab-' + tab);
        await p.waitForSelector(`#settings-sheet[data-tab="${tab}"]`);
        if (tab === 'allow') await p.waitForSelector('#allow-empty, [data-allow]');
        if (tab === 'newroom') await p.waitForFunction("!!document.querySelector('#settings-base')?.textContent");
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
  const original = languageBeforeTest(p);
  fs.writeFileSync(restartLangFile, JSON.stringify(original), { flag: 'wx' });
  try {
    await chooseLanguage(p, 'en');
    await restorePaneState(p, { restoreLang: false });
  } catch (error) {
    await restoreLanguage(p, original);
    fs.unlinkSync(restartLangFile);
    throw error;
  }
});

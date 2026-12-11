import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  test, expect, DATA, inv, keep, keepSize, openRoom, openSections, openTour,
  chooseLanguage, restoreLanguage, shortcut, deleteSample,
} from './fixtures.mjs';

const scenes = {
  ko: {
    sample: '시작 가이드',
    shop: '가게 소개 페이지',
    request: '가게 소개 페이지를 만들어 주세요. 영업시간과 오시는 길도 넣어 주세요.',
    reply: '페이지 구성을 잡았습니다. 지도를 넣으려면 패키지 설치가 필요합니다.',
    summary: '패키지를 설치할까요?',
  },
  en: {
    sample: 'Getting started',
    shop: 'Shop page',
    request: 'Please make a page for my shop with opening hours and directions.',
    reply: 'I planned the page layout. The map needs a package before I can add it.',
    summary: 'Install the packages?',
  },
};
const names = ['main', 'roles', 'card', 'office', 'ai'];

test('README 화면 캡처', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  // run.sh가 만든 빈 자료 외에는 방을 만들거나 삭제하지 않는다.
  expect(DATA).toMatch(/^\/private\/tmp\/office-readme-shot\.[^/]+\/data$/);
  expect(await inv(p, 'room_list')).toEqual({ ok: [] });
  const snapshot = "Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('office.')))";
  const saved = await p.evaluate(snapshot);
  const restoreSize = await keepSize(p);
  const restore = [];
  for (const key of ['office.theme', 'office.info.rail', 'office.ais.folded', 'office.mini.folded', 'office.tour']) {
    restore.push(await keep(p, key));
  }
  const output = new URL('../../docs/배포저장소/assets/', import.meta.url);
  const capture = async (lang, name) => {
    await p.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    expect(await p.count('.tour, #settings-sheet, #help-body, #usage-pop')).toBe(0);
    expect(await p.evaluate('document.documentElement.lang')).toBe(lang);
    const visible = await p.evaluate('document.body.innerText');
    expect(visible).not.toMatch(/\be2e\b|\btest\b|office-readme-shot|\/Users\//i);
    if (lang === 'en') expect(visible).not.toMatch(/[가-힣ㄱ-ㅎㅏ-ㅣ]/);
    const file = path.join(DATA, `${lang}-${name}.png`);
    await p.screenshot({ path: file });
    execFileSync('sips', ['--resampleWidth', '1600', file]);
  };

  try {
    await shortcut(p, 'Digit0', '0');
    const resize = (height) => inv(p, 'e2e_window', { action: 'size', width: 1440, height });
    expect(await resize(900)).toEqual({ ok: true });
    // macOS의 창 크기 이벤트가 WebKit에 도착한 뒤 제목 표시줄 높이를 보정한다.
    await new Promise(resolve => setTimeout(resolve, 400));
    await p.waitForFunction('innerWidth === 1440');
    const height = await p.evaluate('innerHeight');
    if (height !== 900) expect(await resize(1800 - height)).toEqual({ ok: true });
    await p.waitForFunction('innerWidth === 1440 && innerHeight === 900');
    await p.click('#settings');
    await p.click('#settings-tab-theme');
    await p.click('#settings-theme [data-item="light"]');
    await p.click('#settings-close');
    await p.waitForFunction("document.documentElement.dataset.palette === 'light'");
    if (await p.count('#my-ais[data-folded="true"]')) await p.click('#ais-fold');

    for (const [lang, scene] of Object.entries(scenes)) {
      await chooseLanguage(p, lang);
      await openTour(p);
      await shortcut(p, 'Escape', 'Escape', false);
      await openRoom(p, scene.sample);
      if (await p.count('#info[data-rail]')) await p.click('#info-side');
      await openSections(p);
      for (const [ai, used] of Object.entries({ claude: 32, codex: 18, gemini: 9 })) {
        const row = `#my-ais [data-ai="${ai}"][data-status="ok"][data-used="${used}"]`;
        await p.waitForSelector(row, 30000);
        expect(await p.textContent(`${row} .sub span:last-child`)).toMatch(lang === 'ko' ? /후 초기화/ : /Reset/i);
      }
      await p.waitForSelector('#office-mini[data-ready]', 30000);
      await p.waitForFunction(`(() => {
        const log = document.querySelector('#log');
        const bubbles = [...log.querySelectorAll('.bubble')];
        const area = log.getBoundingClientRect();
        return bubbles.length === 5 && bubbles.every(el => {
          const bounds = el.getBoundingClientRect();
          return bounds.top >= area.top && bounds.bottom <= area.bottom;
        });
      })()`);
      await capture(lang, 'main');

      await p.click('#office-mini');
      await p.waitForSelector('#office[data-ready]', 30000);
      await capture(lang, 'office');
      await p.click('#view-chat');

      await p.click('#ai-manage');
      await p.waitForFunction("document.querySelectorAll('.sheet .ais [data-status=ok]').length === 3");
      await capture(lang, 'ai');
      await p.click('#ai-close');

      // 샘플 방은 읽기 전용이라 역할 편집은 같은 배정의 작업 방에서 연다.
      const sample = (await inv(p, 'room_list')).ok.find(room => room.kind === 'sample');
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      expect(await inv(p, 'room_create', { room: {
        id, topic: scene.shop, folder: path.join(DATA, id), createdAt, kind: 'normal', mode: 'team',
        ais: sample.ais, roles: sample.roles, levels: sample.levels, models: {},
      } })).toEqual({ ok: null });
      for (const [index, body] of [scene.request, scene.reply].entries()) {
        expect(await inv(p, 'message_add', { message: {
          id: crypto.randomUUID(), roomId: id, author: index ? 'ai' : 'user',
          ai: index ? 'claude' : null, role: index ? 'lead' : null,
          body, createdAt: new Date(Date.parse(createdAt) + 1000 * index).toISOString(), attachments: [],
        } })).toEqual({ ok: index + 1 });
      }
      expect(await inv(p, 'confirm_add', { confirm: {
        id: crypto.randomUUID(), roomId: id, kind: 'run', summary: scene.summary, detail: 'npm install', createdAt,
      } })).toEqual({ ok: null });
      // 가이드를 다시 열면 앱이 방 목록을 새로 읽는다.
      await openTour(p);
      await shortcut(p, 'Escape', 'Escape', false);
      await openRoom(p, scene.shop);
      await p.waitForSelector('#cards .card');
      await p.waitForFunction("document.querySelectorAll('#log .bubble').length === 2");
      await p.click('#office-fold');
      await p.waitForFunction(`(() => {
        const card = document.querySelector('#cards .card').getBoundingClientRect();
        const info = document.querySelector('#info').getBoundingClientRect();
        return card.top >= info.top && card.bottom <= info.bottom;
      })()`);
      await capture(lang, 'card');
      await p.click('#roles-edit');
      await p.waitForFunction(`(() => {
        const models = [...document.querySelectorAll('#team select[data-model]')];
        return models.length === 4 && models.every(select => select.options.length >= 2);
      })()`, 30000);
      await capture(lang, 'roles');
      await p.click('#team-cancel');
      await p.click('#office-fold');

      if (lang === 'ko') {
        expect(await inv(p, 'room_delete', { id })).toEqual({ ok: null });
        await openRoom(p, scene.sample);
        await deleteSample(p);
      }
    }
  } finally {
    await restoreSize();
    for (const reset of restore) await reset();
    await restoreLanguage(p, saved['office.lang'] ?? null);
    expect(await p.evaluate(snapshot)).toEqual(saved);
  }

  for (const lang of Object.keys(scenes)) {
    fs.mkdirSync(new URL(`${lang}/`, output), { recursive: true });
    for (const name of names) {
      fs.copyFileSync(path.join(DATA, `${lang}-${name}.png`), new URL(`${lang}/${name}.png`, output));
    }
  }
});

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTauriTest, TauriPage } from '@srsholmes/tauri-playwright';

// 실제 앱 모드에서는 devUrl을 주지 않는다(주면 앱 창을 개발 서버 주소로 옮긴다).
export const { test, expect } = createTauriTest({ devUrl: undefined, mcpSocket: '/tmp/tauri-playwright.sock' });

// 플러그인은 명령 하나를 30초에서 자른다(tauri-plugin-playwright 0.4.1 server.rs의 "timeout (30s)").
// 그보다 긴 기다림은 25초씩 나눠 이어 기다린다. 전에는 300000을 줘도 30초에 실패했다(2026-12-08, flow.spec의 팀 흐름이 31초 걸렸다).
const CHUNK = 25000;
for (const name of ['waitForFunction', 'waitForSelector']) {
  const one = TauriPage.prototype[name];
  TauriPage.prototype[name] = async function (what, timeout = 5000) {
    if (timeout <= CHUNK) return one.call(this, what, timeout);
    const end = Date.now() + timeout;
    for (;;) {
      const left = end - Date.now();
      try {
        return await one.call(this, what, Math.min(CHUNK, Math.max(left, 1)));
      } catch (e) {
        if (!/timeout/.test(String(e)) || Date.now() >= end) throw e;
      }
    }
  };
}

/** 시험용 자료 폴더. run.sh가 앱에 OFFICE_DATA_DIR로 넘긴다. */
export const DATA = process.env.OFFICE_E2E_DATA_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '.data');

// 시험용 빌드는 window.__TAURI__를 연다. 앱 코드에 시험용 통로를 두지 않고 이것으로 뒤쪽을 직접 부른다.
// cli-line 이벤트는 window.__lines에 모은다.
const TAP = `(window.__tap ??= (window.__lines = {}, window.__TAURI__.event.listen('cli-line', (e) => (window.__lines[e.payload.runId] ??= []).push({ t: performance.now(), line: e.payload.line }))))`;
export const tap = (p) => p.evaluate(`${TAP}.then(() => true)`);
export const inv = (p, cmd, args = {}) =>
  p.evaluate(`${TAP}.then(() => window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})).then(v => ({ ok: v }), e => ({ err: String(e) }))`);

export async function keep(p, key) {
  const name = JSON.stringify(key);
  const value = await p.evaluate(`localStorage.getItem(${name})`);
  return () => p.evaluate(value === null
    ? `(localStorage.removeItem(${name}), true)`
    : `(localStorage.setItem(${name}, ${JSON.stringify(value)}), true)`);
}

export async function keepMyAisExpanded(p) {
  const restore = await keep(p, 'office.ais.folded');
  const folded = () => p.getAttribute('#my-ais', 'data-folded').then(value => value === 'true');
  const toggle = () => p.evaluate("(document.getElementById('ais-fold').click(), true)");
  const wasFolded = await folded();
  if (wasFolded) await toggle();
  return async () => {
    try {
      if (await folded() !== wasFolded) await toggle();
    } finally {
      await restore();
    }
  };
}

export const shortcut = (p, code, key, modified = true) => p.evaluate(`(() => {
  const windows = /Windows/i.test(navigator.userAgent);
  window.dispatchEvent(new KeyboardEvent('keydown', {
    code: ${JSON.stringify(code)}, key: ${JSON.stringify(key)}, metaKey: ${modified} && !windows,
    ctrlKey: ${modified} && windows, bubbles: true, cancelable: true,
  }));
  return true;
})()`);

export async function keepSize(p) {
  const restore = await keep(p, 'office.size');
  const saved = await p.evaluate(`localStorage.getItem('office.size')`);
  const scale = { small: 0.9, large: 1.15, 85: 0.85, 90: 0.9, 115: 1.15, 125: 1.25 };
  return async () => {
    await shortcut(p, 'Digit0', '0');
    await restore();
    const before = Object.hasOwn(scale, saved) ? scale[saved] : 1;
    expect(await inv(p, 'window_zoom', { scale: before })).toEqual({ ok: null });
  };
}
/** 기다리지 않고 시작만 한다. 결과는 window[name]에 약속으로 남는다. */
export const start = async (p, name, cmd, args) => {
  await tap(p);
  await p.evaluate(`(window[${JSON.stringify(name)}] = window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(v => ({ ok: v }), e => ({ err: String(e) })), true)`);
};
export const lines = (p, id) => p.evaluate(`(window.__lines[${JSON.stringify(id)}] || []).map(x => x.line)`);

// 플러그인의 fill/type은 <textarea>에서 실패한다. React가 알아채도록 값을 넣고 input 이벤트를 보낸다.
export const setText = (p, sel, v) =>
  p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);

/** 오른쪽 칸 안의 오피스와 역할을 편다. */
export async function openSections(p) {
  for (const id of ['office-fold', 'roles-fold']) {
    if (await p.count(`#${id}[aria-expanded="false"]`)) await p.click(`#${id}`);
  }
}

/** 주제가 같은 첫 방을 연다. */
export const openRoom = async (p, topic) => {
  const find = `[...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === ${JSON.stringify(topic)})`;
  // 다시 불러온 직후에는 목록이 아직 비어 있을 수 있다.
  await p.waitForFunction(`!!${find}`, 15000);
  await p.evaluate(`(${find}.click(), true)`);
  await expect(p.locator('#topic')).toHaveText(topic);
  await openSections(p);
};
/** 새 방 화면에서 AI 상태 확인이 끝나 켤 수 있는 AI가 생길 때까지 기다린다. 체크박스는 숨겨져 있어 waitForSelector가 기다리지 못한다. */
export const aiReady = (p) => p.waitForFunction(`!!document.querySelector('.sheet [data-ai]:checked')`, 30000);
/** 새 방을 만든다. ais를 주면 그 AI만 켠다. AI 상태 확인이 끝나야 켤 수 있다. */
/** 새 방 창에서 쓸 AI만 켠다. 마지막 하나는 끌 수 없으므로 켤 것을 먼저 켠다. */
export const onlyAis = (p, ais) => p.evaluate(`(() => {
  for (const on of [true, false]) document.querySelectorAll('.sheet .checks [data-ai]').forEach((el) => { if (${JSON.stringify(ais)}.includes(el.dataset.ai) === on && el.checked !== on) el.click(); });
  return true;
})()`);
/** 다른 회사로 자료를 보내기 전의 확인을 누른다. 사람이 누르는 단추를 그대로 누른다. 모델을 바꾸는 확인은 누르지 않는다. */
export const acceptSends = (p) => p.evaluate(`(window.__sends ??= setInterval(() => document.querySelector('[data-ask="send"] [data-ask-ok]')?.click(), 200), true)`);
export const createRoom = async (p, topic, ais) => {
  await p.click('#new-room');
  await aiReady(p);
  if (ais) await onlyAis(p, ais);
  if (ais?.length !== 1) await acceptSends(p);
  await setText(p, '#new-topic', topic);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(topic);
  await openSections(p);
};
// 시험에서 구독 사용량을 아끼려고 쓰는 가벼운 모델. 추천은 작업에 따라 달라지므로 직접 골라 준다.
// 제미나이는 2026-12-01에 Flash가 목록에서 빠져 Hydrogen의 낮음 단계를 쓴다.
const LIGHT = { claude: 'claude-sonnet-5-5', codex: 'gpt-6-luna', gemini: 'gemini-4-hydrogen-low' };
/**
 * 방의 네 역할을 모두 가벼운 모델과 낮은 추론 수준으로 내린다. 앱은 말할 때마다 저장된 값을 다시 읽는다.
 * 추천 방식을 비워 말의 내용에 따라 배정이 바뀌지 않게 한다. 클로드와 코덱스를 함께 켠 방은 만들기만 코덱스가 맡는다.
 */
export const makeFast = async (p, topic) => {
  const found = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  const both = ['claude', 'codex'].every((ai) => found.ais.includes(ai));
  const room = both ? { ...found, roles: { lead: 'claude', design: 'claude', build: 'codex', review: 'claude' } } : found;
  const roles = ['lead', 'design', 'build', 'review'];
  const levels = Object.fromEntries(roles.map((r) => [r, 'low']));
  const models = Object.fromEntries(roles.map((r) => [r, LIGHT[room.roles[r]]]));
  expect(await inv(p, 'room_team_set', { roomId: room.id, ais: room.ais, roles: room.roles, levels, models })).toEqual({ ok: null });
  return room;
};

// 시작 가이드는 대상과 카드의 위치 계산이 끝난 프레임에서 확인한다.
export async function tourStep(p, step, selector) {
  const card = `.tour-card[data-step="${step}"][data-waiting="false"]`;
  await p.waitForSelector(card);
  await p.waitForFunction(`(() => {
    const card = document.querySelector(${JSON.stringify(card)});
    if (!card) return false;
    const bounds = card.getBoundingClientRect();
    if (bounds.left < 11.5 || bounds.top < 11.5 || bounds.right > innerWidth - 11.5 || bounds.bottom > innerHeight - 11.5) return false;
    if (!${Boolean(selector)}) return true;
    const target = [...document.querySelectorAll(${JSON.stringify(selector || 'body')})].at(-1)?.getBoundingClientRect();
    const hole = document.querySelector('.tour-hole')?.getBoundingClientRect();
    return !!target && !!hole && hole.left >= target.left - 6.5 && hole.top >= target.top - 6.5
      && hole.right <= target.right + 6.5 && hole.bottom <= target.bottom + 6.5
      && hole.left < target.right && hole.right > target.left && hole.top < target.bottom && hole.bottom > target.top;
  })()`).catch(async (error) => {
    const geometry = await p.evaluate(`({
      viewport: [innerWidth, innerHeight],
      card: document.querySelector(${JSON.stringify(card)})?.getBoundingClientRect().toJSON(),
      target: document.querySelector(${JSON.stringify(selector || 'body')})?.getBoundingClientRect().toJSON(),
      hole: document.querySelector('.tour-hole')?.getBoundingClientRect().toJSON(),
    })`);
    throw new Error(`가이드 ${step}단계 위치: ${JSON.stringify(geometry)}`, { cause: error });
  });
  await expect(p.locator('.tour-count')).toHaveText(`${step}/7`);
}

export const nextTour = (p) => p.click('.tour-actions .primary');

export async function openTour(p) {
  await p.click('#help');
  await p.click('#help-tour');
  await tourStep(p, 1, '#log');
}

export async function deleteSample(p) {
  if (!await p.count('#sample-new')) return;
  await p.click('#room-delete');
  await expect(p.locator('#delete-effect')).toHaveText('대화가 삭제됩니다.');
  await p.click('#delete-confirm');
  await p.waitForFunction("!document.querySelector('#sample-new')");
}

// 개발 모드와 공유하는 왼쪽 접힘 값은 시험마다 원래 화면과 함께 복구한다.
const leftRail = 'nav.side[data-rail]';
const sideState = new WeakMap();
const langKey = 'office.lang';
export const restartLangFile = path.join(DATA, 'en-restart-lang.json');
const startupLanguage = new WeakMap();
export const languageAtStartup = (p) => startupLanguage.get(p);
export const languageBeforeTest = (p) => sideState.get(p).language;
const langChanged = `window.dispatchEvent(new StorageEvent('storage', { key: '${langKey}' }))`;
export const storedLanguage = (p) => p.evaluate(`localStorage.getItem('${langKey}')`);
export const restoreLanguage = (p, value) => p.evaluate(`(
  ${value === null ? `localStorage.removeItem('${langKey}')` : `localStorage.setItem('${langKey}', ${JSON.stringify(value)})`},
  ${langChanged}
)`);
export async function chooseLanguage(p, language) {
  if (!await p.count('#settings-sheet')) await p.click('#settings');
  await p.click('#settings-tab-lang');
  await p.click(`#settings-lang [data-item="${language}"]`);
  await p.waitForFunction(`document.documentElement.lang === ${JSON.stringify(language)}`);
  await p.click('#settings-close');
}
test.beforeEach(async ({ tauriPage: p }) => {
  await p.waitForSelector('#side-rail');
  if (process.env.OFFICE_SPEC === 'en-restart.spec.mjs') {
    startupLanguage.set(p, await p.evaluate(`({
      lang: document.documentElement.lang,
      saved: localStorage.getItem('${langKey}'),
      newRoom: document.querySelector('#new-room')?.textContent.trim(),
      settings: document.querySelector('#settings')?.getAttribute('aria-label')
    })`));
  }
  const folded = !!await p.count(leftRail);
  sideState.set(p, {
    folded,
    language: await storedLanguage(p),
    restore: await keep(p, 'office.side.rail'),
    restoreOffice: await keep(p, 'office.mini.folded'),
    restoreRoles: await keep(p, 'office.roles.folded'),
  });
  await p.evaluate(`(localStorage.setItem('${langKey}', 'ko'), ${langChanged})`);
  if (folded) await p.evaluate("(document.getElementById('side-rail').click(), true)");
  await openSections(p);
});

/** 앱을 직접 종료하는 시험에서는 종료 전에 복구한다. */
export async function restorePaneState(p, { restoreLang = true } = {}) {
  const saved = sideState.get(p);
  if (!saved) return;
  try {
    if (!!await p.count(leftRail) !== saved.folded) {
      await p.evaluate("(document.getElementById('side-rail').click(), true)");
    }
  } finally {
    if (restoreLang) await restoreLanguage(p, saved.language);
    await saved.restore();
    await saved.restoreOffice();
    await saved.restoreRoles();
    sideState.delete(p);
  }
}

test.afterEach(async ({ tauriPage: p }) => restorePaneState(p));

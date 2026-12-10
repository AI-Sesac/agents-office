import { test, expect, inv, setText, keepSize, shortcut, tourStep, deleteSample } from './fixtures.mjs';

const tabs = ['start', 'rooms', 'chat', 'confirm', 'office', 'settings', 'keys', 'faq'];
const open = async (p) => {
  await p.waitForSelector('#rooms');
  await p.click('#help');
  await p.waitForSelector('#help-sheet');
};
const escape = (p, selector) => p.evaluate(`(document.querySelector('${selector}').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })), true)`);
const closed = (p) => p.waitForFunction("!document.querySelector('#help-sheet')");

test('도움말에서 시작 가이드를 열고 건너뛴다', async ({ tauriPage: p }) => {
  const before = (await inv(p, 'room_list')).ok;
  const saved = await p.evaluate("localStorage.getItem('office.tour')");
  try {
    await open(p);
    await p.click('#help-tour');
    await tourStep(p, 1, '#log');
    await closed(p);
    await p.waitForFunction("document.activeElement.matches('.tour-card')");
    await p.click('.tour-actions button:first-child');
    expect(await p.count('.tour')).toBe(0);
    expect(await p.evaluate('document.activeElement.id')).toBe('help');
    expect(await p.evaluate("localStorage.getItem('office.tour')")).toBe(saved);
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    if (!before.some((room) => room.kind === 'sample')) await deleteSample(p);
  }
  expect((await inv(p, 'room_list')).ok).toEqual(before);
});

test('시작하기에서 여덟 탭을 옮겨 보고 버전을 확인한다', async ({ tauriPage: p }) => {
  await open(p);
  const conf = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await expect(p.locator('#version')).toHaveText(`v${conf.version}`);
  expect(await inv(p, 'plugin:app|version')).toEqual({ ok: conf.version });
  expect(await p.getAttribute('#help', 'aria-label')).toBe('도움말');
  expect(await p.getAttribute('#help-tab-start', 'aria-pressed')).toBe('true');
  expect(await p.count('#help-tour')).toBe(1);
  let total = 0;
  for (const tab of tabs) {
    await p.click('#help-tab-' + tab);
    expect(await p.getAttribute('#help-tab-' + tab, 'aria-pressed')).toBe('true');
    expect(await p.getAttribute('#help-body', 'data-tab')).toBe(tab);
    const headings = await p.allTextContents('#help-body h3');
    expect(headings.length).toBeGreaterThan(0);
    total += headings.length;
    if (tab === 'rooms') expect(headings).toContain('방 만들기');
    if (tab === 'confirm') expect(headings).toContain('확인 카드');
    if (tab === 'settings') expect(await p.allTextContents('#help-body strong')).toEqual(expect.arrayContaining(['−', '+']));
    expect(await p.textContent('#help-body')).not.toContain('**');
    expect(await p.evaluate("document.querySelector('#help-body').scrollTop")).toBe(0);
  }
  expect(total).toBeGreaterThanOrEqual(12);
  const questions = await p.allTextContents('#help-body summary');
  expect(questions).toHaveLength(34);
  expect(questions.every((question) => /[?.]$/.test(question.trim()))).toBe(true);
  expect(await p.count('#help-body details[open]')).toBe(0);
  await p.click('#help-body section:first-child details:first-of-type summary');
  expect(await p.count('#help-body details[open]')).toBe(1);
  await p.click('#help-close');
  await closed(p);
});

test('검색 결과에서 소제목과 FAQ 답으로 이동한다', async ({ tauriPage: p }) => {
  await open(p);
  await setText(p, '#help-search', '확인 카드');
  expect(await p.textContent('.help-results li:first-child strong')).toBe('확인 카드 > 확인 카드');
  expect(await p.textContent('.help-results li:first-child mark')).toBe('확인 카드');
  await p.click('.help-results li:first-child button');
  expect(await p.getAttribute('#help-body', 'data-tab')).toBe('confirm');
  expect(await p.evaluate("document.querySelector('#help-search').value")).toBe('');

  await setText(p, '#help-search', '오피스의움직임을멈추고싶어요');
  await p.click('.help-results li:first-child button');
  expect(await p.getAttribute('#help-body', 'data-tab')).toBe('faq');
  expect(await p.textContent('#help-body details[open] summary')).toBe('오피스의 움직임을 멈추고 싶어요.');
  expect(await p.evaluate("document.querySelector('#help-body').scrollTop")).toBeGreaterThan(0);
  await p.click('#help-close');
});

test('단축키 표에 운영체제에 맞는 키가 표시된다', async ({ tauriPage: p }) => {
  await open(p);
  await p.click('#help-tab-keys');
  const mod = await p.evaluate('/Windows/i.test(navigator.userAgent) ? "Ctrl" : "⌘"');
  expect(await p.count('#help-body tr')).toBe(14);
  expect(await p.textContent('#help-body tr:first-child th')).toBe('설정 열기/닫기');
  expect((await p.allTextContents('#help-body kbd')).slice(0, 2)).toEqual([mod, ',']);
  const keyLefts = await p.evaluate("[...document.querySelectorAll('.help-keys td')].map(cell => cell.getBoundingClientRect().left)");
  expect(keyLefts).toHaveLength(14);
  expect(new Set(keyLefts).size).toBe(1);
  expect(await p.textContent('.help-key-or')).toBe('또는');
  await p.click('#help-close');
});

test('결과 없음과 Esc 검색어 지우기, 닫기 조작', async ({ tauriPage: p }) => {
  await open(p);
  await setText(p, '#help-search', '찾을 수 없는 문장 987654');
  await expect(p.locator('#help-body')).toHaveText('결과 없음');
  await escape(p, '#help-search');
  expect(await p.evaluate("document.querySelector('#help-search').value")).toBe('');
  expect(await p.count('#help-sheet')).toBe(1);
  await escape(p, '#help-search');
  await closed(p);
  await open(p);
  await p.evaluate("(document.querySelector('.veil').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)");
  await closed(p);
});

test('다섯 배율에서 본문은 가로로 넘치지 않고 왼쪽 조작부의 포커스 테두리가 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keepSize(p);
  const resize = (width, height) => inv(p, 'e2e_window', { action: 'size', width, height });
  const closePosition = (modal) => p.evaluate(`(() => {
    const sheet = document.querySelector('#${modal}-sheet').getBoundingClientRect();
    const close = document.querySelector('#${modal}-close').getBoundingClientRect();
    return { right: sheet.right - close.right, top: close.top - sheet.top };
  })()`);
  try {
    await shortcut(p, 'Digit0', '0');
    expect(await resize(640, 640)).toEqual({ ok: true });
    await p.waitForFunction('innerWidth === 640');
    await p.click('#settings');
    await p.waitForSelector('#settings-close');
    const settingsClose = await closePosition('settings');
    await p.click('#settings-close');
    await open(p);
    expect(await closePosition('help')).toEqual(settingsClose);
    for (const [i, percent] of [100, 90, 85, 90, 100, 115, 125].entries()) {
      if (i) await shortcut(p, i < 3 ? 'Minus' : 'Equal', i < 3 ? '-' : '+');
      await p.waitForFunction(`Math.abs(innerWidth - 64000 / ${percent}) < 2`);
      for (const tab of tabs) {
        await p.click('#help-tab-' + tab);
        const { height, width, scrollWidth, rightGap } = await p.evaluate(`(() => {
          const body = document.querySelector('#help-body');
          const sheet = document.querySelector('#help-sheet').getBoundingClientRect();
          const titleInset = document.querySelector('#help-title').getBoundingClientRect().left - sheet.left;
          const contentRight = body.getBoundingClientRect().right - 12 - 12;
          return { height: body.clientHeight, width: body.clientWidth, scrollWidth: body.scrollWidth,
            rightGap: Math.abs(sheet.right - contentRight - titleInset - 24) };
        })()`);
        expect(height, `${percent}% ${tab} 본문`).toBeGreaterThan(0);
        expect(scrollWidth, `${percent}% ${tab} 본문`).toBeLessThanOrEqual(width);
        expect(rightGap, `${percent}% ${tab} 본문 오른쪽 여백`).toBeLessThanOrEqual(1);
        for (const selector of ['#help-search', '#help-tab-' + tab, '#help-tour', '#help-close']) {
          expect(await p.evaluate(`(() => {
            const control = document.querySelector('${selector}');
            control.scrollIntoView({ block: 'nearest' });
            // :focus-visible의 outline 2px과 offset 2px.
            const ring = 4;
            const box = control.getBoundingClientRect();
            const containers = ['#help-sheet'];
            if (control.closest('.help-tabs')) containers.push('.help-tabs');
            if (control.matches('.help-tab-list button')) containers.push('.help-tab-list');
            return containers.map((container) => {
              const clip = document.querySelector(container);
              const bounds = clip.getBoundingClientRect();
              return { container, left: box.left - bounds.left, right: bounds.left + clip.clientWidth - box.right,
                top: box.top - bounds.top, bottom: bounds.top + clip.clientHeight - box.bottom };
            }).filter(({ left, right, top, bottom }) => Math.min(left, right, top, bottom) < ring);
          })()`), `${percent}% ${selector}`).toEqual([]);
        }
      }
    }
    await p.click('#help-close');
  } finally {
    await restore();
    await resize(1440, 900);
  }
});

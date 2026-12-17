import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, keep, keepSize, shortcut, DATA, setText, createRoom, openRoom } from './fixtures.mjs';

const tabs = [['theme', '테마'], ['size', '글자 크기'], ['lang', '언어'], ['update', '업데이트'], ['newroom', '새 방'], ['allow', '권한'], ['notify', '알림'], ['control', '제어'], ['licenses', '오픈소스'], ['privacy', '개인정보']];

const refreshUntil = (p, label) => p.waitForFunction(`(() => {
  if (document.querySelector('${codexHook}')?.getAttribute('aria-label') === ${JSON.stringify(label)}) return true;
  window.dispatchEvent(new Event('focus'));
  return false;
})()`);
const codexHook = '#settings-hooks-codex';
const codexNote = '#settings-hooks-codex-note';
const approvalNeeded = '코덱스 (승인 필요)';
const open = async (p) => {
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
};
const closed = (p) => p.waitForFunction("!document.querySelector('#settings-sheet')");
const esc = (p) => shortcut(p, 'Escape', 'Escape', false);
const disabled = (p, id) => p.evaluate(`document.querySelector('${id}').disabled`);
const saved = (p) => p.evaluate("localStorage.getItem('office.size')");
const zoom = (p, width, percent) => p.waitForFunction(`Math.abs(innerWidth - ${width} * 100 / ${percent}) <= 1`);
const resize = async (p, width, height) => {
  expect(await inv(p, 'e2e_window', { action: 'size', width, height })).toEqual({ ok: true });
};

// macOS의 창 높이에는 제목 표시줄이 포함된다.
const resizeContent = async (p, height) => {
  await resize(p, 1440, height);
  await zoom(p, 1440, 100);
  const actual = await p.evaluate('innerHeight');
  if (actual !== height) await resize(p, 1440, height + (height - actual));
  await p.waitForFunction(`innerWidth === 1440 && innerHeight === ${height}`);
};
const noScroll = async (p, label, tab, percent = 100) => {
  if (tab === 'control') {
    expect(await p.evaluate(`[...document.querySelectorAll('#settings-body button.refresh')].map(button => {
      const title = button.parentElement.querySelector('h3, h4').getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      return {
        text: button.textContent, label: button.getAttribute('aria-label'), title: button.title,
        icon: !!button.querySelector('svg.lucide-refresh-cw'),
        size: Math.round(bounds.width) + 'x' + Math.round(bounds.height),
        sameRow: bounds.left >= title.right && bounds.top < title.bottom && bounds.bottom > title.top,
      };
    })`)).toEqual(['사용자 훅', '클로드 MCP 서버', '코덱스 MCP 서버'].map(name => ({
      text: '', label: name + ' 새로 고침', title: '새로 고침', icon: true, size: '40x40', sameRow: true,
    })));
    await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'true');
    for (const ai of ['claude', 'codex']) await p.waitForSelector(`#settings-hooks-${ai}:enabled`);
    expect(await p.evaluate(`(() => {
      const a = document.querySelector('#settings-hooks-claude').getBoundingClientRect();
      const b = document.querySelector('#settings-hooks-codex').getBoundingClientRect();
      const body = document.querySelector('#settings-body').getBoundingClientRect();
      const topSections = ['#settings-browser-title', '#settings-browser-login'].map(selector =>
        document.querySelector(selector).getBoundingClientRect());
      return [...topSections, a, b].every(box => box.left >= body.left && box.right <= body.right
        && box.top >= body.top && box.bottom <= body.bottom)
        && (a.right <= b.left || a.bottom <= b.top);
    })()`), `${label} 브라우저, 로그인 정보와 사용자 훅 위치`).toBe(true);
    expect(await p.evaluate(`(() => {
      const switches = [...document.querySelectorAll('#settings-body [role=switch]')];
      const browser = document.querySelector('#settings-browser-switch').getBoundingClientRect();
      const title = document.querySelector('#settings-browser-title').getBoundingClientRect();
      const note = document.querySelector('#settings-hooks-codex-note');
      return {
        noText: switches.every(el => el.textContent === ''),
        aligned: switches.every(el => Math.abs(el.getBoundingClientRect().right - browser.right) <= 1),
        sameRow: browser.left >= title.right && browser.top < title.bottom && browser.bottom > title.top,
        noteInRow: !note || !!note.closest('.settings-item')?.querySelector('#settings-hooks-codex'),
        paddingBottom: getComputedStyle(document.querySelector('#settings-body > section:last-child')).paddingBottom,
      };
    })()`), `${label} 스위치와 아래 여백`).toEqual({
      noText: true, aligned: true, sameRow: true, noteInRow: true, paddingBottom: '32px',
    });
    expect(await p.evaluate("document.querySelector('#settings-body').tabIndex")).toBe(0);
  }
  const { gutter, ...layout } = await p.evaluate(`(() => {
    const body = document.querySelector('#settings-body');
    const bounds = body.getBoundingClientRect();
    const sheet = document.querySelector('#settings-sheet').getBoundingClientRect();
    const title = document.querySelector('#settings-title').getBoundingClientRect();
    const close = document.querySelector('#settings-close').getBoundingClientRect();
    const titleInset = title.left - sheet.left;
    const contentRight = bounds.right - 12 - 12;
    // 확대 배율에서 WebKit의 정수 clientWidth와 scrollWidth는 반올림 방향이 다를 수 있다.
    const clientWidth = bounds.width - 12;
    return {
      gutter: body.offsetWidth - body.clientWidth,
      fits: body.scrollWidth <= Math.max(body.clientWidth, Math.ceil(clientWidth)),
      closeInCorner: Math.abs(sheet.right - close.right - titleInset) <= 1
        && Math.abs(close.top - sheet.top - titleInset) <= 1,
      bodyAligned: Math.abs(sheet.right - contentRight - titleInset - 24) <= 1,
      below: close.bottom <= bounds.top,
      switchesAligned: [...body.querySelectorAll('[role=switch]')]
        .every(el => Math.abs(el.getBoundingClientRect().right - contentRight) <= 1),
      buttonsAligned: [...body.querySelectorAll('.settings-item > button.small, .settings-item > button.refresh')]
        .every(el => Math.abs(el.getBoundingClientRect().right - contentRight) <= 1),
    };
  })()`);
  // WebKit은 배율에 따라 스크롤 칸의 정수 너비를 반올림한다.
  expect(Math.abs(gutter - 12), `${label} 스크롤 칸`).toBeLessThanOrEqual(percent === 100 ? 0 : 1);
  expect(layout, `${label} 닫기 위치와 본문 줄맞춤`).toEqual({
    fits: true, closeInCorner: true, bodyAligned: true, below: true, switchesAligned: true, buttonsAligned: true,
  });
  const sectionCount = { update: 3, newroom: 2, notify: 2, control: 4 }[tab];
  // WebKit은 확대·축소 시 테두리를 화면 픽셀에 맞춰 반올림한다.
  if (sectionCount && percent === 100) {
    expect(await p.evaluate(`[...document.querySelectorAll('#settings-body > section + section')]
      .map(section => getComputedStyle(section).borderTopWidth)`), `${label} 챕터 구분선`)
      .toEqual(Array(sectionCount - 1).fill('1px'));
  }
  if (tab === 'allow') await p.waitForSelector('#allow-empty, [data-allow]');
  if (tab === 'newroom') await p.waitForFunction("!!document.querySelector('#settings-base')?.textContent");
  const selectors = ['privacy', 'control', 'licenses'].includes(tab) ? ['.settings-tabs'] : ['#settings-body', '.settings-tabs'];
  for (const selector of selectors) {
    const { scroll, client, moved, fits } = await p.evaluate(`(() => {
      const el = document.querySelector('${selector}');
      el.scrollTop = 1;
      const moved = el.scrollTop !== 0;
      el.scrollTop = 0;
      const bounds = el.getBoundingClientRect();
      return {
        scroll: el.scrollHeight, client: Math.max(el.clientHeight, Math.ceil(bounds.height)), moved,
        fits: el.lastElementChild.getBoundingClientRect().bottom <= bounds.bottom,
      };
    })()`);
    if (label.startsWith('640px 125%')) console.log(`${label} ${selector} ${scroll}/${client}px`);
    expect(scroll, `${label} ${selector}`).toBeLessThanOrEqual(client);
    expect({ moved, fits }, `${label} ${selector}`).toEqual({ moved: false, fits: true });
  }
};

test('클로드 새로 고침은 파일을 다시 읽고 실측을 한 번 더 한다', async ({ tauriPage: p }) => {
  const home = process.env.OFFICE_E2E_CLAUDE_HOME;
  const config = path.join(home, '.claude.json');
  const original = fs.readFileSync(config, 'utf8');
  const probes = path.join(home, 'office-e2e-probes');
  const count = () => fs.existsSync(probes) ? fs.readFileSync(probes, 'utf8').trim().split('\n').length : 0;
  const initialHooks = (await inv(p, 'hooks_get', { ai: 'claude' })).ok;
  const refresh = '[data-mcp-refresh="claude"]';
  try {
    await inv(p, 'hooks_set', { ai: 'claude', on: true });
    await open(p);
    await p.click('#settings-tab-control');
    await expect.poll(count).toBe(1);
    await p.waitForSelector(refresh + ':enabled');
    const changed = JSON.parse(original);
    changed.mcpServers['office-test-claude-2'] = { command: 'true' };
    fs.writeFileSync(config, JSON.stringify(changed));
    await p.click(refresh);
    await p.waitForSelector('[data-mcp-ai="claude"][data-mcp-name="office-test-claude-2"]');
    expect(count()).toBe(2);
  } finally {
    fs.writeFileSync(config, original);
    await inv(p, 'hooks_set', { ai: 'claude', on: initialHooks });
    await esc(p);
  }
});

test('설정은 단추와 단축키로 열리고 닫기, Esc, 바깥 누르기로 닫힌다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  expect(await p.getAttribute('#settings', 'aria-label')).toBe('설정');
  expect(await p.getAttribute('#settings', 'title')).toBe(await p.evaluate("/Windows/i.test(navigator.userAgent) ? '설정 (Ctrl ,)' : '설정 (⌘ ,)'"));
  await open(p);
  await expect(p.locator('.sheet-head #settings-close')).toHaveAttribute('aria-label', '닫기');
  expect(await p.textContent('#settings-close')).toBe('');
  await p.click('#settings-close');
  await closed(p);
  await open(p);
  await esc(p);
  await closed(p);
  await open(p);
  await p.evaluate("(document.querySelector('#settings-sheet').parentElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)");
  await closed(p);
  await shortcut(p, 'Comma', ',');
  await p.waitForSelector('#settings-sheet');
  await shortcut(p, 'Comma', ',');
  await closed(p);
  await p.click('#help');
  await p.waitForSelector('#help-sheet');
  await shortcut(p, 'Comma', ',');
  expect(await p.count('#settings-sheet')).toBe(0);
  await p.click('#help-close');
});

test('설정의 열 탭이 같은 크기로 열리고 100%에서 제어, 오픈소스, 개인정보 본문에 스크롤을 허용한다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keepSize(p);
  const bounds = () => p.evaluate("document.querySelector('#settings-sheet').getBoundingClientRect().toJSON()");
  try {
    await shortcut(p, 'Digit0', '0');
    await resizeContent(p, 900);
    await open(p);
    expect(await p.getAttribute('#settings-sheet', 'data-tab')).toBe('theme');
    const before = await bounds();
    expect(await p.count('.settings-tabs button')).toBe(tabs.length);
    expect(await p.evaluate("[...document.querySelectorAll('.settings-tabs button')].map(button => button.dataset.tab)")).toEqual(tabs.map(([tab]) => tab));
    for (const [tab, label] of tabs) {
      const id = '#settings-tab-' + tab;
      await expect(p.locator(id)).toHaveText(label);
      expect(await p.getAttribute(id, 'data-tab')).toBe(tab);
      await p.click(id);
      expect(await p.getAttribute(id, 'aria-pressed')).toBe('true');
      expect(await p.count('.settings-tabs [aria-pressed="true"]')).toBe(1);
      expect(await p.getAttribute('#settings-sheet', 'data-tab')).toBe(tab);
      expect(await bounds()).toEqual(before);
      await noScroll(p, label, tab);
      if (tab === 'privacy') {
        await expect(p.locator('#settings-privacy-title')).toHaveText('개인정보 처리 방침 및 보안 안내');
        await expect(p.locator('#settings-privacy h4:last-of-type')).toHaveText('사용자의 책임');
        const { scroll, client, start, end, fits } = await p.evaluate(`(() => {
          const body = document.querySelector('#settings-body');
          const last = document.querySelector('#settings-privacy > ul:last-child > li:last-child');
          const start = body.scrollTop;
          body.scrollTop = body.scrollHeight;
          return {
            scroll: body.scrollHeight, client: body.clientHeight, start, end: body.scrollTop,
            fits: last.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom,
          };
        })()`);
        expect(start).toBe(0);
        expect(scroll).toBeGreaterThan(client);
        expect(end).toBeGreaterThan(0);
        expect(fits).toBe(true);
        console.log(`개인정보 #settings-body ${scroll}/${client}px, scrollTop ${start} → ${end}px`);
      }
      if (tab === 'theme') {
        expect(await p.evaluate("[...document.querySelectorAll('#settings-theme [role=radio]')].every(button => parseFloat(getComputedStyle(button).fontSize) >= 15)")).toBe(true);
      }
    }
  } finally {
    await esc(p);
    await resize(p, 1440, 900);
    await restore();
  }
});

test('높이 640px의 다섯 배율에서 열 탭 목록과 제어, 오픈소스, 개인정보 외 본문은 스크롤되지 않는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keepSize(p);
  const initialHooks = (await inv(p, 'hooks_get', { ai: 'codex' })).ok;
  try {
    await inv(p, 'hooks_set', { ai: 'codex', on: true });
    await shortcut(p, 'Digit0', '0');
    await resizeContent(p, 640);
    await shortcut(p, 'Minus', '-');
    await shortcut(p, 'Minus', '-');
    for (const percent of [85, 90, 100, 115, 125]) {
      await zoom(p, 1440, percent);
      await open(p);
      for (const [tab, label] of tabs) {
        await p.click('#settings-tab-' + tab);
        if (tab === 'control') await expect(p.locator(codexHook)).toHaveAttribute('aria-label', approvalNeeded);
        await noScroll(p, `640px ${percent}% ${label}`, tab, percent);
      }
      await p.click('#settings-close');
      await closed(p);
      if (percent < 125) await shortcut(p, 'Equal', '=');
    }
  } finally {
    await esc(p);
    await inv(p, 'hooks_set', { ai: 'codex', on: initialHooks });
    await resize(p, 1440, 900);
    await restore();
  }
});

test('언어를 바꾸면 열린 설정에 적용되고 다시 열어도 선택이 남는다', async ({ tauriPage: p }) => {
  const restoreLang = await keep(p, 'office.lang');
  const restoreSize = await keepSize(p);
  const system = '#settings-lang [data-item="system"]';
  const english = '#settings-lang [data-item="en"]';
  try {
    // 시스템을 고르는 동작도 기기의 언어와 무관하게 한국어로 검증한다.
    await p.evaluate("Object.defineProperty(navigator, 'languages', { configurable: true, value: ['ko-KR'] })");
    await shortcut(p, 'Digit0', '0');
    await resizeContent(p, 640);
    await open(p);
    await p.click('#settings-tab-lang');
    await expect(p.locator(system)).toHaveText('시스템');
    await p.click(english);
    await expect(p.locator('#settings-sheet')).toHaveAttribute('data-tab', 'lang');
    await expect(p.locator('#settings-title')).toHaveText('Settings');
    await expect(p.locator('html')).toHaveAttribute('lang', 'en');
    expect(await p.allTextContents('#settings-sheet .settings-tabs button')).toEqual([
      'Theme', 'Text size', 'Language', 'Updates', 'New room', 'Permissions', 'Notifications', 'Control', 'Open source', 'Privacy',
    ]);
    await noScroll(p, '640px 100% Language', 'lang');
    expect(await p.evaluate(`[...document.querySelectorAll('#settings-sheet .settings-tabs button')]
      .every(button => button.scrollWidth <= button.clientWidth)`)).toBe(true);
    await expect(p.locator(system)).toHaveText('System');
    await expect(p.locator('#settings-lang [data-item="ko"]')).toHaveText('한국어');
    await expect(p.locator(english)).toHaveText('English');

    await p.click('#settings-close');
    await closed(p);
    await open(p);
    await expect(p.locator('#settings-title')).toHaveText('Settings');
    await p.click('#settings-tab-lang');
    await expect(p.locator(english)).toHaveAttribute('aria-checked', 'true');
    expect(await p.evaluate("localStorage.getItem('office.lang')")).toBe('en');
    await p.click(system);
    await expect(p.locator('#settings-tab-lang')).toHaveText('언어');
    await expect(p.locator('html')).toHaveAttribute('lang', 'ko');
    expect(await p.evaluate("localStorage.getItem('office.lang')")).toBeNull();
  } finally {
    await restoreLang();
    await p.evaluate("(delete navigator.languages, window.dispatchEvent(new Event('languagechange')))");
    await esc(p);
    await resize(p, 1440, 900);
    await restoreSize();
  }
});

test('설정에서 테마 12종을 고를 수 있고 바로 반영된다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keep(p, 'office.theme');
  const themeWas = await p.evaluate("localStorage.getItem('office.theme')");
  await open(p);
  const ids = ['system', 'light', 'solarized-light', 'catppuccin-latte', 'dark', 'one-dark', 'dracula', 'nord', 'monokai', 'tokyo-night', 'solarized-dark', 'catppuccin-mocha'];
  try {
    expect(await p.evaluate("[...document.querySelectorAll('#settings-theme [role=radio]')].map((button) => button.dataset.item)")).toEqual(ids);
    await p.click('#settings-theme [data-item="nord"]');
    expect(await p.evaluate("document.documentElement.dataset.palette")).toBe('nord');
    expect(await p.evaluate("getComputedStyle(document.documentElement).backgroundColor")).toBe('rgb(46, 52, 64)');
    expect(await p.evaluate("localStorage.getItem('office.theme')")).toBe('nord');
    expect(await p.count('#settings-theme [aria-checked="true"]')).toBe(1);
    expect(await p.getAttribute('#settings-theme [data-item="nord"]', 'aria-checked')).toBe('true');
  } finally {
    const id = ids.includes(themeWas) ? themeWas : 'system';
    try {
      await p.click(`#settings-theme [data-item="${id}"]`);
      await p.click('#settings-close');
    } finally {
      await restore();
    }
  }
});

test('글자 크기는 다섯 단계로 적용되고 버튼 자리와 미리보기가 배율을 따른다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keepSize(p);
  const rect = (id) => p.evaluate(`document.querySelector('${id}').getBoundingClientRect().toJSON()`);
  const preview = (percent) => p.evaluate(`parseFloat(getComputedStyle(document.querySelector('#size-preview')).fontSize) * ${percent} / 100`);
  const check = async (width, percent, tall = false) => {
    await zoom(p, width, percent);
    await expect(p.locator('#size-now')).toHaveText(percent + '%');
    expect(await saved(p)).toBe(percent === 100 ? null : String(percent));
    const sheet = await rect('#settings-sheet');
    const [w, h] = await p.evaluate('[innerWidth, innerHeight]');
    const title = await rect('#settings-size-title');
    const body = await rect('#settings-body');
    const tabs = await rect('.settings-tabs');
    const close = await rect('#settings-close');
    const hit = await p.evaluate(`document.elementFromPoint(${close.x + close.width / 2}, ${close.y + close.height / 2})?.closest('button')?.id`);
    const gaps = {
      title: title.top - sheet.top, tabs: body.left - tabs.right,
      left: sheet.left, top: sheet.top, right: w - sheet.right, bottom: h - sheet.bottom,
    };
    const label = `${width}px ${percent}% ${JSON.stringify(gaps)}`;
    expect(Math.min(gaps.left, gaps.top, gaps.right, gaps.bottom), label).toBeGreaterThanOrEqual(0);
    if (tall) {
      console.log(`${label} 닫기=${hit}`);
      expect(gaps.title, label).toBeGreaterThan(0);
      expect(gaps.tabs, label).toBeGreaterThan(0);
      expect(hit, label).toBe('settings-close');
    }
  };
  try {
    await shortcut(p, 'Digit0', '0');
    for (const [width, height] of [[1100, 668], [1440, 668], [1440, 900]]) {
      const tall = height === 900;
      if (tall) await resizeContent(p, height);
      else await resize(p, width, height);
      await zoom(p, width, 100);
      await open(p);
      const { left, top } = await rect('#settings-theme-title');
      await p.click('#settings-tab-size');
      expect(await rect('#settings-size-title')).toMatchObject({ left, top });
      await check(width, 100, tall);
      await expect(p.locator('#size-preview')).toHaveText('Agent Office 가나다 123');
      expect(await disabled(p, '#size-reset')).toBe(true);
      await p.click('#size-up');
      await check(width, 115, tall);
      await p.click('#size-up');
      await check(width, 125, tall);
      expect(await disabled(p, '#size-up')).toBe(true);
      for (const [id, sizes] of [['#size-down', [125, 115, 100, 90, 85]], ['#size-up', [85, 90, 100, 115, 125]]]) {
        const center = (box, percent) => [(box.x + box.width / 2) * percent / 100, (box.y + box.height / 2) * percent / 100];
        const start = center(await rect(id), sizes[0]);
        for (let i = 1; i < sizes.length; i++) {
          const from = sizes[i - 1];
          const to = sizes[i];
          const before = await rect(id);
          expect([before.width, before.height].map(Math.round)).toEqual([56, 46]);
          const font = await preview(from);
          await p.click(id);
          await check(width, to, tall);
          const after = await rect(id);
          for (const [x, y] of [start, center(before, from)]) {
            const step = `${width}px ${id} ${from}% → ${to}%`;
            expect(x, step).toBeGreaterThanOrEqual(after.left * to / 100);
            expect(x, step).toBeLessThanOrEqual(after.right * to / 100);
            expect(y, step).toBeGreaterThanOrEqual(after.top * to / 100);
            expect(y, step).toBeLessThanOrEqual(after.bottom * to / 100);
          }
          expect(Math.sign((await preview(to)) - font)).toBe(Math.sign(to - from));
        }
        expect(await disabled(p, id)).toBe(true);
      }
      await p.click('#size-reset');
      await check(width, 100, tall);
      await esc(p);
      await closed(p);

      if (tall) {
        for (const [start, button, targets] of [[85, '#size-up', [90, 100, 115, 125]], [125, '#size-down', [115, 100, 90, 85]]]) {
          const [code, key] = start === 85 ? ['Minus', '-'] : ['Equal', '='];
          await shortcut(p, code, key);
          await shortcut(p, code, key);
          await zoom(p, width, start);
          await open(p);
          await p.click('#settings-tab-size');
          await check(width, start, true);
          for (const percent of targets) {
            await p.click(button);
            await check(width, percent, true);
          }
          await p.click('#size-reset');
          await p.click('#settings-close');
          await closed(p);
          await zoom(p, width, 100);
        }
      }
    }
  } finally {
    await esc(p);
    await resize(p, 1440, 900);
    await restore();
  }
});

test('글자 크기 단축키와 이전 large 저장값이 설정에 표시된다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  const restore = await keepSize(p);
  try {
    await shortcut(p, 'Digit0', '0');
    await zoom(p, 1440, 100);
    await shortcut(p, 'Equal', '=');
    await zoom(p, 1440, 115);
    await open(p);
    await p.click('#settings-tab-size');
    await expect(p.locator('#size-now')).toHaveText('115%');
    await shortcut(p, 'Equal', '+');
    await zoom(p, 1440, 125);
    await expect(p.locator('#size-now')).toHaveText('125%');
    await shortcut(p, 'Equal', '=');
    expect(await saved(p)).toBe('125');
    await shortcut(p, 'Minus', '-', false);
    expect(await saved(p)).toBe('125');
    await shortcut(p, 'Minus', '-');
    await zoom(p, 1440, 115);
    await expect(p.locator('#size-now')).toHaveText('115%');
    await shortcut(p, 'Digit0', '0');
    await zoom(p, 1440, 100);
    await expect(p.locator('#size-now')).toHaveText('100%');
    expect(await saved(p)).toBeNull();
    await esc(p);
    await closed(p);
    await p.evaluate("(localStorage.setItem('office.size', 'large'), true)");
    await open(p);
    await p.click('#settings-tab-size');
    await expect(p.locator('#size-now')).toHaveText('115%');
    expect(await saved(p)).toBe('large');
  } finally {
    await esc(p);
    await restore();
  }
});

test('기본 폴더와 기본 방식은 새 방에 적용된다', async ({ tauriPage: p }) => {
  const restore = await keep(p, 'office.newroom.mode');
  const root = (await inv(p, 'base_folder_default')).ok;
  const previous = (await inv(p, 'base_folder')).ok;
  const custom = fs.mkdtempSync(path.join(DATA, 'settings-base-'));
  const show = (value) => value.replace(/^\/Users\/[^/]+/, '~');
  const openTab = async () => {
    await open(p);
    await p.click('#settings-tab-newroom');
  };
  try {
    expect(await inv(p, 'base_folder_set', { path: custom })).toEqual({ ok: custom });
    await openTab();
    await expect(p.locator('#settings-base')).toHaveText(show(custom));
    await p.click('#settings-mode-solo');
    expect(await p.evaluate("localStorage.getItem('office.newroom.mode')")).toBe('solo');
    await p.click('#settings-close');
    await p.click('#new-room');
    await setText(p, '#new-topic', 'settings-check');
    await expect(p.locator('#new-folder')).toHaveText(show(custom) + '/settings-check');
    expect(await p.getAttribute('#new-mode-solo', 'aria-pressed')).toBe('true');
    await p.click('#new-cancel');
    await openTab();
    await p.waitForFunction("!document.querySelector('#settings-base-reset').disabled");
    await p.click('#settings-base-reset');
    await p.waitForFunction(`document.querySelector('#settings-base').textContent === ${JSON.stringify(show(root))}`);
    expect(await disabled(p, '#settings-base-reset')).toBe(true);
    await p.click('#settings-mode-team');
    expect(await p.evaluate("localStorage.getItem('office.newroom.mode')")).toBeNull();
  } finally {
    await esc(p);
    await restore();
    expect(await inv(p, 'base_folder_set', { path: previous === root ? null : previous })).toEqual({ ok: previous });
    fs.rmdirSync(custom);
  }
});

async function testRoom(p, topic, rooms) {
  const restore = await keep(p, 'office.newroom.mode');
  try {
    await p.evaluate("(localStorage.removeItem('office.newroom.mode'), true)");
    await createRoom(p, topic, ['claude']);
  } finally {
    await restore();
  }
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  rooms.push(room);
  return room;
}

async function cleanRooms(p, rooms) {
  for (const { id, folder } of rooms) {
    await inv(p, 'term_close_room', { roomId: id });
    expect(await inv(p, 'room_delete', { id })).toEqual({ ok: null });
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

test('계속 허용은 방마다 표시되고 하나씩 또는 모두 해제할 수 있다', async ({ tauriPage: p }) => {
  const rooms = [];
  const prior = (await inv(p, 'allow_list_all')).ok;
  const tag = Date.now();
  try {
    const first = await testRoom(p, 'allow-check-a-' + tag, rooms);
    const second = await testRoom(p, 'allow-check-b-' + tag, rooms);
    for (const room of rooms) {
      expect(await inv(p, 'allow_add', { roomId: room.id, program: 'git' })).toEqual({ ok: null });
    }
    await open(p);
    await p.click('#settings-tab-allow');
    for (const room of rooms) {
      const group = `[data-allow-room="${room.id}"]`;
      await expect(p.locator(group + ' h4')).toHaveText(room.topic);
      await expect(p.locator(group + ' [data-allow] span')).toHaveText('git');
    }
    const firstGroup = `[data-allow-room="${first.id}"]`;
    await p.click(firstGroup + ' [data-allow-remove]');
    await p.waitForFunction(`!document.querySelector('${firstGroup}')`);
    expect(await inv(p, 'allow_list', { roomId: first.id })).toEqual({ ok: [] });
    expect(await inv(p, 'allow_list', { roomId: second.id })).toEqual({ ok: ['git'] });
    await p.click('#allow-clear');
    await expect(p.locator('#allow-empty')).toHaveText('없음');
    expect(await inv(p, 'allow_list_all')).toEqual({ ok: [] });
  } finally {
    await esc(p);
    for (const { roomId, program } of prior) {
      expect(await inv(p, 'allow_add', { roomId, program })).toEqual({ ok: null });
    }
    await cleanRooms(p, rooms);
  }
});

test('배율 다섯과 창 너비 둘에서 오른쪽 칸을 펴고 접어도 화면이 맞는다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const restoreSize = await keepSize(p);
  const restoreRail = await keep(p, 'office.info.rail');
  const railWas = await p.evaluate("localStorage.getItem('office.info.rail') === '1'");
  const rooms = [];
  const tag = Date.now();
  const rect = (id) => p.evaluate(`document.querySelector('${id}').getBoundingClientRect().toJSON()`);
  const inside = (sel) => p.evaluate(`(() => {
    const r = document.querySelector('${sel}').getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  })()`);
  try {
    await shortcut(p, 'Digit0', '0');
    const brandHeight = Math.round((await rect('.brand')).height);
    const other = await testRoom(p, 'zoom-check-other-' + tag, rooms);
    const room = await testRoom(p, 'zoom-check-' + tag, rooms);
    expect(await inv(p, 'confirm_add', { confirm: {
      id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: '시험을 돌릴까요?',
      detail: 'echo 시험', createdAt: new Date().toISOString(),
    } })).toEqual({ ok: null });
    await openRoom(p, other.topic);
    await openRoom(p, room.topic);
    await p.click('#pane-split');
    await p.click('#term-new');
    await p.waitForSelector('#part-term .xterm-screen');
    for (const width of [1100, 1440]) {
      await resize(p, width, 640);
      for (const percent of [85, 90, 100, 115, 125]) {
        expect(await inv(p, 'window_zoom', { scale: percent / 100 })).toEqual({ ok: null });
        await zoom(p, width, percent);
        for (const railed of [false, true]) {
          if ((await p.count('#info[data-rail]') > 0) !== railed) await p.click('#info-side');
          const where = railed ? '#rail-cards' : '#info #cards';
          await p.waitForSelector(where);
          const label = `${width}px / ${percent}% / ${railed ? '접힘' : '펼침'}`;
          await p.waitForFunction(`(() => {
            const term = document.querySelector('#part-term .xterm');
            const screen = term?.querySelector('.xterm-screen');
            if (!screen) return false;
            const a = term.getBoundingClientRect(), b = screen.getBoundingClientRect();
            return b.width > 0 && b.height > 0 && a.width - b.width >= -1 && a.width - b.width <= 28
              && a.height - b.height >= -1 && a.height - b.height <= 25;
          })()`);
          const layout = await p.evaluate(`(() => {
            const box = (selector) => document.querySelector(selector).getBoundingClientRect();
            const chat = document.querySelector('main.chat');
            const main = box('main.chat');
            const head = [...document.querySelectorAll('.head button')].filter(el => el.getBoundingClientRect().width > 0);
            const card = document.querySelector('#cards')?.closest('aside');
            const columns = getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').length;
            const within = (r, parent) => r.left >= parent.left - 1 && r.right <= parent.right + 1;
            const sameLine = (a, b) => a.top < b.bottom && b.top < a.bottom;
            // WebKit의 scrollWidth는 배율 때문에 생긴 소수 CSS px를 올려 보고할 수 있다.
            const html = document.documentElement;
            const viewport = Math.max(innerWidth, html.clientWidth);
            const chatWidth = Math.max(chat.clientWidth, Math.ceil(main.width));
            return {
              overflow: html.scrollWidth > viewport || chat.scrollWidth > chatWidth,
              side: ['.brand', '.version-area', '#new-room', '#my-ais'].every(sel => within(box(sel), box('nav.side'))),
              brand: Math.round(box('.brand').height),
              head: head.every((el, i) => {
                const a = el.getBoundingClientRect();
                return within(a, main) && head.slice(i + 1).every(next => {
                  const b = next.getBoundingClientRect();
                  // 전환 단추는 1px 테두리를 공유하며 WebKit 배율에서 소수 오차가 생긴다.
                  const shared = el.matches('.panes button') && next.matches('.panes button') ? 1.1 : 1;
                  return !sameLine(a, b) || a.right <= b.left + shared || b.right <= a.left + shared;
                });
              }),
              topic: box('#topic').width,
              send: within(box('#send'), main),
              columns,
              cardButtons: !card || [...card.querySelectorAll('#cards button')].every(el => within(el.getBoundingClientRect(), card.getBoundingClientRect())),
            };
          })()`);
          expect(layout, label).toEqual({
            overflow: false, side: true, brand: brandHeight, head: true, topic: expect.any(Number), send: true,
            columns: 3, cardButtons: true,
          });
          expect(layout.topic, label).toBeGreaterThanOrEqual(60);
          await open(p);
          expect(await inside('#settings-sheet'), label).toBe(true);
          await p.click('#settings-close');
          await p.click('#new-room');
          expect(await inside('.sheet:has(#new-topic)'), label).toBe(true);
          await p.click('#new-cancel');
          if (!railed) {
            await p.waitForFunction("!!document.querySelector('#office-mini canvas')");
            const canvasSize = await p.evaluate(`(() => {
              const mini = document.querySelector('#office-mini');
              const canvas = mini.querySelector('canvas');
              return [mini.clientWidth, mini.clientHeight, canvas.clientWidth, canvas.clientHeight, canvas.width, canvas.height];
            })()`);
            const [width, height, canvasWidth, canvasHeight, pixelsWide, pixelsHigh] = canvasSize;
            expect(Math.abs(canvasWidth - width), `${label} ${canvasSize}`).toBeLessThanOrEqual(1);
            expect(Math.abs(canvasHeight - height), `${label} ${canvasSize}`).toBeLessThanOrEqual(1);
            expect(pixelsWide, label).toBeGreaterThanOrEqual(canvasWidth);
            expect(pixelsHigh, label).toBeGreaterThanOrEqual(canvasHeight);
          } else {
            expect(await p.count('#office-mini')).toBe(0);
          }
        }
      }
    }
  } finally {
    await esc(p);
    if (await p.count('#new-cancel')) await p.click('#new-cancel');
    if (await p.count('#info-side') && (await p.count('#info[data-rail]') > 0) !== railWas) await p.click('#info-side');
    await restoreRail();
    await resize(p, 1440, 900);
    await restoreSize();
    await cleanRooms(p, rooms);
  }
});

test('사용자 훅 스위치를 AI별로 저장하고 다시 읽는다', async ({ tauriPage: p }) => {
  const control = async () => {
    await open(p);
    await p.click('#settings-tab-control');
  };
  const claude = p.locator('#settings-hooks-claude');
  const codex = p.locator('#settings-hooks-codex');
  const initialClaude = (await inv(p, 'hooks_get', { ai: 'claude' })).ok;
  const initialCodex = (await inv(p, 'hooks_get', { ai: 'codex' })).ok;
  try {
    await control();
    await expect(claude).toHaveAttribute('aria-checked', String(initialClaude));
    await expect(codex).toHaveAttribute('aria-checked', String(initialCodex));
    await p.click('#settings-hooks-claude');
    await expect(claude).toHaveAttribute('aria-checked', String(!initialClaude));
    expect(await inv(p, 'hooks_get', { ai: 'claude' })).toEqual({ ok: !initialClaude });
    await p.click('#settings-close');
    await closed(p);
    await control();
    await expect(claude).toHaveAttribute('aria-checked', String(!initialClaude));
    await expect(codex).toHaveAttribute('aria-checked', String(initialCodex));
  } finally {
    await inv(p, 'hooks_set', { ai: 'claude', on: initialClaude });
    await esc(p);
  }
});

test('코덱스 훅이 승인 전이면 승인 필요를 보이고, 창으로 돌아오면 다시 확인한다', async ({ tauriPage: p }) => {
  const hooksPath = path.join(process.env.OFFICE_E2E_CODEX_HOME, 'hooks.json');
  const offPath = hooksPath + '.off';
  const initialHooks = (await inv(p, 'hooks_get', { ai: 'codex' })).ok;
  const codex = p.locator(codexHook);
  const note = p.locator(codexNote);
  try {
    await inv(p, 'hooks_set', { ai: 'codex', on: true });
    await open(p);
    await p.click('#settings-tab-control');
    await expect(codex).toHaveAttribute('aria-checked', 'true');
    await expect(codex).toHaveAttribute('aria-label', approvalNeeded);
    expect(await p.evaluate(`document.querySelector('${codexHook}').closest('.settings-item')
      .querySelector('.settings-item-state').textContent`)).toBe('(승인 필요)');
    await expect(note).toBeVisible();
    const guidance = await p.evaluate(`document.querySelector('${codexNote}').textContent`);
    expect(guidance).toBe('코덱스를 열어 승인해야 실행됩니다.');
    expect(guidance).not.toMatch(/[·—]/);

    await expect(p.locator('#settings[data-alert]')).toHaveAttribute('aria-describedby', 'settings-alert');
    expect(await p.getAttribute('#settings', 'aria-label')).toBe('설정');
    expect(await p.count('#settings-alert')).toBe(1);
    expect(await p.evaluate(`(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--error)';
      document.body.append(probe);
      const error = getComputedStyle(probe).color;
      probe.remove();
      const tab = document.querySelector('#settings-tab-control[data-alert]');
      const bounds = tab.getBoundingClientRect();
      const dot = tab.querySelector('.alert-dot').getBoundingClientRect();
      const row = document.querySelector('${codexHook}').closest('.settings-item[data-alert]');
      return dot.width === 8 && dot.height === 8
        && dot.left >= bounds.left && dot.right <= bounds.right && dot.top >= bounds.top && dot.bottom <= bounds.bottom
        && bounds.height === document.querySelector('#settings-tab-notify').getBoundingClientRect().height
        && getComputedStyle(row.querySelector('.settings-item-state')).color === error
        && getComputedStyle(row.querySelector('${codexNote}')).color === error
        && !document.querySelector('#settings-hooks-claude').closest('.settings-item').hasAttribute('data-alert');
    })()`)).toBe(true);

    if (process.env.OFFICE_ALERT_SHOT === '1') await p.screenshot({ path: '/tmp/hooks-alert-control.png' });

    await p.click('#settings-close');
    await closed(p);
    const checkGear = async () => {
      await expect(p.locator('#settings .alert-dot')).toBeVisible();
      expect(await p.evaluate(`(() => {
        const gear = document.querySelector('#settings');
        const dot = gear.querySelector('.alert-dot');
        const bounds = gear.getBoundingClientRect();
        const mark = dot.getBoundingClientRect();
        const probe = document.createElement('i');
        probe.style.color = 'var(--error)';
        gear.append(probe);
        const error = getComputedStyle(probe).color;
        probe.remove();
        return getComputedStyle(dot).backgroundColor === error
          && mark.left >= bounds.left + bounds.width / 2 && mark.right <= bounds.right
          && mark.top >= bounds.top && mark.bottom <= bounds.top + bounds.height / 2;
      })()`)).toBe(true);
    };
    await checkGear();
    await p.click('#side-rail');
    await p.waitForSelector('nav.side[data-rail]');
    await checkGear();
    await p.click('#side-rail');
    await open(p);
    await p.click('#settings-tab-control');
    await expect(codex).toHaveAttribute('aria-label', approvalNeeded);

    fs.renameSync(hooksPath, offPath);
    await refreshUntil(p, '코덱스');
    expect(await p.count(codexNote)).toBe(0);
    expect(await p.count('[data-alert]')).toBe(0);

    fs.renameSync(offPath, hooksPath);
    const spun = await p.evaluate(`new Promise(resolve => {
      const button = document.querySelector('#settings-hooks-refresh');
      const observer = new MutationObserver(() => {
        if (button.getAttribute('aria-busy') === 'true') {
          observer.disconnect();
          resolve(getComputedStyle(button.querySelector('svg')).animationName);
        }
      });
      observer.observe(button, { attributes: true, attributeFilter: ['aria-busy'] });
      button.click();
    })`);
    const reduced = await p.evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`);
    expect(spun).toBe(reduced ? 'none' : 'spin');
    await expect(codex).toHaveAttribute('aria-label', approvalNeeded);
    await p.waitForSelector('#settings-hooks-refresh:enabled');
    await expect(note).toBeVisible();
    expect(await p.count('[data-alert]')).toBe(3);

    await p.click(codexHook);
    await expect(codex).toHaveAttribute('aria-checked', 'false');
    await expect(codex).toHaveAttribute('aria-label', '코덱스');
    await p.waitForFunction("!document.querySelector('[data-alert]')");
    expect(await p.count(codexNote)).toBe(0);
    await p.waitForSelector('#settings-hooks-refresh:disabled');
    expect(await p.evaluate("getComputedStyle(document.querySelector('#settings-hooks-refresh')).opacity")).toBe('0.4');
  } finally {
    if (fs.existsSync(offPath)) fs.renameSync(offPath, hooksPath);
    await inv(p, 'hooks_set', { ai: 'codex', on: initialHooks });
    await esc(p);
  }
});

test('MCP 서버는 기본 켬이며 끄기와 훅 설정이 다시 열어도 유지됩니다', async ({ tauriPage: p }) => {
  const args = { ai: 'claude', name: 'office-test-claude' };
  const control = async () => {
    await open(p);
    await p.click('#settings-tab-control');
  };
  const hook = p.locator('#settings-hooks-claude');
  const selector = '[data-mcp-ai="claude"][data-mcp-name="office-test-claude"]';
  const server = p.locator(selector);
  const codex = p.locator('[data-mcp-ai="codex"][data-mcp-name="office-test-codex"]');
  const initialHooks = (await inv(p, 'hooks_get', { ai: 'claude' })).ok;
  const initialDisabled = (await inv(p, 'mcp_disabled_get', { ai: 'claude' })).ok;
  try {
    await inv(p, 'hooks_set', { ai: 'claude', on: true });
    await inv(p, 'mcp_set', { ...args, on: true });
    await control();
    await expect(server).toHaveAttribute('aria-checked', 'true');
    await expect(codex).toHaveAttribute('aria-checked', 'true');
    await p.click(selector);
    await expect(server).toHaveAttribute('aria-checked', 'false');
    await p.click('#settings-close');
    await closed(p);
    await control();
    await expect(server).toHaveAttribute('aria-checked', 'false');
    await expect(codex).toHaveAttribute('aria-checked', 'true');
    await expect(hook).toHaveAttribute('aria-checked', 'true');
    await p.click('#settings-hooks-claude');
    await p.waitForSelector(selector + ':disabled');
    await p.waitForSelector('[data-mcp-refresh="claude"]:disabled');
    await expect(p.locator('#settings-mcp-claude h4')).toHaveText('클로드 (사용자 훅 끔)');
  } finally {
    await inv(p, 'hooks_set', { ai: 'claude', on: initialHooks });
    await inv(p, 'mcp_set', { ...args, on: !initialDisabled.includes(args.name) });
    await esc(p);
  }
});

test('코덱스 MCP 목록은 플러그인 조회 없이 바로 뜨고, 새로 고침이 목록 실패를 알리고 되살린다', async ({ tauriPage: p }) => {
  const home = process.env.OFFICE_E2E_CODEX_HOME;
  const mode = path.join(home, 'office-e2e-mcp');
  const called = path.join(home, 'office-e2e-plugin-called');
  const args = { ai: 'codex', name: 'office-test-plugin' };
  const refresh = '[data-mcp-refresh="codex"]';
  const user = '[data-mcp-ai="codex"][data-mcp-name="office-test-codex"]';
  const plugin = '[data-mcp-ai="codex"][data-mcp-name="office-test-plugin"]';
  const alert = '#settings-mcp-codex [role="alert"]';
  const initialHooks = (await inv(p, 'hooks_get', { ai: 'codex' })).ok;
  try {
    await inv(p, 'hooks_set', { ai: 'codex', on: true });
    await inv(p, 'mcp_set', { ...args, on: true });
    await open(p);
    await p.click('#settings-tab-control');
    await p.waitForSelector(user);
    await p.waitForSelector(refresh + ':enabled');
    fs.writeFileSync(mode, 'plugin');
    const elapsed = await p.evaluate(`new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('${plugin}')) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(performance.now() - started);
        }
      });
      observer.observe(document.querySelector('#settings-mcp-codex'), { childList: true, subtree: true });
      const timer = setTimeout(() => { observer.disconnect(); resolve(2000); }, 2000);
      const started = performance.now();
      document.querySelector('${refresh}').click();
    })`);
    expect(elapsed).toBeLessThan(500);
    await expect(p.locator(plugin)).toHaveAttribute('aria-label', 'office-test-plugin (office-plugin)');
    expect(fs.existsSync(called)).toBe(false);
    await p.click(plugin);
    await expect(p.locator(plugin)).toHaveAttribute('aria-checked', 'false');
    expect((await inv(p, 'mcp_disabled_get', { ai: 'codex' })).ok).toContain(args.name);
    await p.click(refresh);
    await p.waitForSelector(refresh + ':enabled');
    await expect(p.locator(plugin)).toHaveAttribute('aria-checked', 'false');

    fs.writeFileSync(mode, 'fail');
    await p.click(refresh);
    await expect(p.locator(alert)).toHaveText('MCP 서버 목록을 불러오지 못했습니다.');
    expect(await p.count(user)).toBe(1);
    expect(await p.count(plugin)).toBe(1);

    fs.rmSync(mode);
    await p.click(refresh);
    await p.waitForFunction(`!document.querySelector('${plugin}') && !document.querySelector('${alert}')`);
    expect(await p.count(user)).toBe(1);
  } finally {
    fs.rmSync(mode, { force: true });
    fs.rmSync(called, { force: true });
    await inv(p, 'mcp_set', { ...args, on: true });
    await inv(p, 'hooks_set', { ai: 'codex', on: initialHooks });
    await esc(p);
  }
});

test('MCP 서버가 로그인을 기다리거나 연결에 실패하면 톱니바퀴, 제어 탭, 그 줄이 경고를 보이고 끄거나 고치면 사라진다', async ({ tauriPage: p }) => {
  const homes = { claude: process.env.OFFICE_E2E_CLAUDE_HOME, codex: process.env.OFFICE_E2E_CODEX_HOME };
  const mode = path.join(homes.codex, 'office-e2e-mcp');
  const loginMode = path.join(homes.codex, 'office-e2e-mcp-login-mode');
  const loginStarted = path.join(homes.codex, 'office-e2e-mcp-login-started');
  const loggedIn = path.join(homes.codex, 'office-e2e-mcp-logged-in');
  const status = path.join(homes.claude, 'office-e2e-mcp-status');
  const hooks = path.join(homes.codex, 'hooks.json');
  const off = hooks + '.off';
  const label = 'MCP 서버 확인 필요';
  const gear = '#settings[data-alert]';
  const shot = process.env.OFFICE_ALERT_SHOT === '1';
  const theme = shot ? (await p.evaluate("localStorage.getItem('office.theme')") ?? 'system') : null;
  const restoreTheme = shot ? await keep(p, 'office.theme') : null;
  const initial = [];
  const server = (ai) => `[data-mcp-name="office-test-${ai}"]`;
  const login = '[data-mcp-login="office-test-codex"]';
  const openConnector = '[data-mcp-open="claude.ai Office Test"]';
  const row = (ai) => `#settings-mcp-${ai} .settings-item:has(${server(ai)})`;
  const refresh = (ai) => `[data-mcp-refresh="${ai}"]`;
  const alerts = (count) => expect.poll(() => p.count('[data-alert]')).toBe(count);
  const checkRow = async (ai, state, warning = true) => {
    await expect(p.locator(`#settings-mcp-${ai} .settings-item:has(${server(ai)}) .settings-item-state`)).toHaveText(`(${state})`);
    expect(await p.evaluate(`(() => {
      const row = document.querySelector('${server(ai)}').closest('.settings-item');
      const probe = document.createElement('i');
      probe.style.color = 'var(${warning ? '--error' : '--muted'})';
      row.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return row.hasAttribute('data-alert') === ${warning}
        && getComputedStyle(row.querySelector('.settings-item-state')).color === color;
    })()`)).toBe(true);
  };
  const focusUntil = (warning) => p.waitForFunction(`(() => {
    if (!!document.querySelector('${gear}') === ${warning}) return true;
    window.dispatchEvent(new Event('focus'));
    return false;
  })()`, 45_000);

  fs.renameSync(hooks, off);
  try {
    for (const ai of ['claude', 'codex']) {
      const name = 'office-test-' + ai;
      const { ok: on } = await inv(p, 'hooks_get', { ai });
      const { ok: disabled } = await inv(p, 'mcp_disabled_get', { ai });
      initial.push({ ai, name, on, serverOn: !disabled.includes(name) });
      expect(await inv(p, 'hooks_set', { ai, on: true })).not.toHaveProperty('err');
      expect(await inv(p, 'mcp_set', { ai, name, on: true })).not.toHaveProperty('err');
    }
    fs.writeFileSync(mode, 'auth');
    await open(p);
    if (shot) {
      await p.click('#settings-theme [data-item="solarized-dark"]');
      await p.waitForFunction("document.documentElement.dataset.palette === 'solarized-dark'");
    }
    await p.click('#settings-tab-control');
    // 방금 옮긴 hooks.json이 비동기 확인에 반영될 때까지 기다린다.
    await refreshUntil(p, '코덱스');
    await alerts(3);
    await checkRow('codex', '로그인 필요');
    await expect(p.locator('#settings-tab-control[data-alert] .alert-dot')).toHaveAttribute('aria-label', label);
    await expect(p.locator(gear + ' #settings-alert')).toHaveAttribute('aria-label', label);
    if (shot) {
      await p.evaluate(`document.querySelector('${server('codex')}').closest('.settings-item').scrollIntoView({ block: 'nearest' })`);
      await p.waitForFunction(`(() => {
        const row = document.querySelector('${server('codex')}').closest('.settings-item').getBoundingClientRect();
        const body = document.querySelector('#settings-body').getBoundingClientRect();
        return row.top >= body.top - 1 && row.bottom <= body.bottom + 1;
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await p.screenshot({ path: '/tmp/mcp-alert-demo-dark.png' });
      fs.copyFileSync('/tmp/mcp-alert-demo-dark.png', '/tmp/mcp-alert-control.png');
    }

    await p.click(server('codex'));
    await expect(p.locator(server('codex'))).toHaveAttribute('aria-checked', 'false');
    await alerts(0);
    await checkRow('codex', '로그인 필요', false);
    expect(await p.count(login)).toBe(0);
    await p.click(server('codex'));
    await alerts(3);

    await p.click(codexHook);
    await alerts(0);
    expect(await p.count(login)).toBe(0);
    await p.click(codexHook);
    await alerts(3);

    fs.writeFileSync(loginMode, 'wait');
    await expect(p.locator(login)).toHaveText('로그인');
    await p.click(login);
    await expect(p.locator(login)).toHaveText('취소');
    await expect(p.locator(login)).toHaveAttribute('aria-label', /^취소 \(office-test-codex/);
    await expect.poll(() => fs.existsSync(loginStarted)).toBe(true);
    await p.click(login);
    await expect(p.locator(login)).toHaveText('로그인');
    expect(await p.count(`${row('codex')} .fail[role="alert"]`)).toBe(0);

    fs.writeFileSync(loginMode, 'fail');
    await p.click(login);
    await expect(p.locator(`${row('codex')} .fail[role="alert"]`)).toHaveText('로그인을 완료하지 못했습니다.');
    await expect(p.locator(login)).toHaveText('로그인');

    fs.rmSync(loginMode);
    await p.click(login);
    await alerts(0);
    expect(await p.count(login)).toBe(0);
    expect(fs.existsSync(loggedIn)).toBe(true);
    expect(fs.readFileSync(loginStarted, 'utf8')).toBe('mcp\nlogin\noffice-test-codex\n');
    fs.rmSync(loggedIn);
    fs.rmSync(mode);

    for (const [value, detail] of [['failed', '연결 실패'], ['needs-auth', '로그인 필요']]) {
      const servers = [{ name: 'office-test-claude', source: 'user', status: value }];
      if (value === 'needs-auth') servers.push({ name: 'claude.ai Office Test', source: 'claudeai', status: value });
      fs.writeFileSync(status, JSON.stringify(servers));
      await p.waitForSelector(refresh('claude') + ':enabled');
      await p.click(refresh('claude'));
      await checkRow('claude', detail);
      await expect(p.locator(`${row('claude')} .settings-desc`)).toHaveText(value === 'failed'
        ? '서버를 실행하지 못했습니다. 쓰지 않으면 끕니다.'
        : '터미널에서 claude를 열고 /mcp에서 로그인합니다.');
      await alerts(value === 'failed' ? 3 : 4);
    }
    await expect(p.locator(openConnector)).toHaveText('열기');
    expect(await p.count(`.settings-item:has(${openConnector}) .settings-desc`)).toBe(0);
    await p.click(openConnector);
    expect(await inv(p, 'open_login_url', { url: 'https://claude.ai/settings/connectors' })).toEqual({ ok: null });
    fs.rmSync(status);
    await p.click(refresh('claude'));
    await alerts(0);
    await p.click('#settings-close');
    await closed(p);

    fs.writeFileSync(mode, 'auth');
    await focusUntil(true);
    await expect(p.locator(gear + ' #settings-alert')).toHaveAttribute('aria-label', label);
    if (shot) await p.screenshot({ path: '/tmp/mcp-alert-gear.png' });
    fs.rmSync(mode);
    await focusUntil(false);
  } finally {
    for (const file of [loginMode, loginStarted, loggedIn]) fs.rmSync(file, { force: true });
    fs.rmSync(mode, { force: true });
    fs.rmSync(status, { force: true });
    fs.renameSync(off, hooks);
    for (const { ai, name, on, serverOn } of initial) {
      await inv(p, 'hooks_set', { ai, on });
      await inv(p, 'mcp_set', { ai, name, on: serverOn });
    }
    if (shot) {
      if (!await p.count('#settings-sheet')) await open(p);
      await p.click('#settings-tab-theme');
      await p.click(`#settings-theme [data-item="${theme}"]`);
      await restoreTheme();
    }
    await esc(p);
  }
});

test('오픈소스에서 출처와 고지를 열고 이름과 라이선스로 검색한다', async ({ tauriPage: p }) => {
  await open(p);
  try {
    await p.click('#settings-tab-licenses');
    const input = '#settings-licenses input';
    const react = '#settings-licenses [data-package="react"]';
    await p.waitForSelector(react);
    await setText(p, input, 'ReAcT');
    await p.click(react + ' summary');
    await p.waitForSelector(react + '[open] pre');
    expect(await p.getAttribute(react + ' a', 'href')).toMatch(/^https:\/\/www\.npmjs\.com\/package\/react\/v\//);
    expect(await p.evaluate(`document.querySelector('${react} pre').textContent`)).toContain('Copyright (c) Meta');
    await setText(p, input, 'apache-2.0');
    await p.waitForSelector('#settings-licenses [data-package="tauri"]');
    expect(await p.count(react)).toBe(0);
    await setText(p, input, 'no-match-000');
    await expect(p.locator('#settings-licenses [role=status]')).toHaveText('검색 결과가 없습니다.');
    await setText(p, input, '');
    await p.waitForSelector(react);
  } finally {
    await p.click('#settings-close');
  }
});

test('컴퓨터 사용은 제어 탭에서 직접 켜고 끈다', async ({ tauriPage: p }) => {
  const id = '#settings-ocu-enable';
  const state = value => p.waitForFunction(`document.querySelector('${id}:enabled')?.getAttribute('aria-checked') === '${value}'`);
  await open(p);
  await p.click('#settings-tab-control');
  await state(false);
  await p.click(id);
  await state(true);
  await p.click('#settings-tab-allow');
  await p.click('#settings-tab-control');
  await state(true);
  await p.click(id);
  await state(false);
  await p.click('#settings-close');
});

test('맥 앱 제어 권한은 확인 버튼을 눌러야 읽고 두 권한과 도움말을 언어에 맞게 표시한다', async ({ tauriPage: p }) => {
  const fixture = path.join(DATA, 'ocu-test.json');
  const write = value => fs.writeFileSync(fixture, JSON.stringify(value));
  await open(p);
  try {
    await p.click('#settings-tab-allow');
    await expect(p.locator('#ocu-check')).toHaveText('권한 확인');
    expect(await p.count('[data-ocu-pane]')).toBe(0);
    write(null);
    await p.click('#ocu-check');
    await p.waitForFunction("document.querySelector('#settings-ocu [role=alert]')?.textContent.includes('찾지 못했습니다')");
    write({ accessibilityTrusted: true, screenCaptureGranted: false });
    await p.click('#ocu-check');
    await p.waitForSelector('[data-ocu-pane="screenRecording"]');
    const states = () => p.evaluate("[...document.querySelectorAll('#settings-ocu .settings-item-state')].map(el=>el.textContent)");
    expect(await states()).toEqual(['허용됨', '허용 필요']);
    await p.click('[data-ocu-pane="screenRecording"]');
    expect(await inv(p, 'ocu_settings_open', { pane: 'other' })).toHaveProperty('err');
    write({ accessibilityTrusted: true });
    await p.click('#ocu-check');
    await p.waitForSelector('#settings-ocu [role=alert]');
    expect(await p.count('[data-ocu-pane]')).toBe(0);
    await p.click('#settings-tab-lang');
    await p.click('#settings-lang [data-item="en"]');
    await p.click('#settings-tab-allow');
    await expect(p.locator('#ocu-check')).toHaveText('Check permissions');
    write({ accessibilityTrusted: false, screenCaptureGranted: true });
    await p.click('#ocu-check');
    await p.waitForSelector('[data-ocu-pane="accessibility"]');
    expect(await states()).toEqual(['Needs access', 'Allowed']);
    write({ accessibilityTrusted: true, screenCaptureGranted: true });
    await p.click('#ocu-check');
    await p.waitForFunction("document.querySelector('#settings-ocu [role=status]')?.textContent.includes('Both permissions')");
    expect(await states()).toEqual(['Allowed', 'Allowed']);
  } finally {
    fs.rmSync(fixture, { force: true });
    await p.click('#settings-close');
  }
});

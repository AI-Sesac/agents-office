import { test, expect, keep, shortcut } from './fixtures.mjs';

// 테마: 시스템을 따르거나 색 구성 하나로 고정한다. AI를 부르지 않는다. 끝나면 처음 테마로 돌려놓는다.
const theme = (p) => p.evaluate(`document.documentElement.dataset.theme`);
const bg = (p) => p.evaluate(`getComputedStyle(document.documentElement).backgroundColor`);
const saved = (p) => p.evaluate(`localStorage.getItem('office.theme')`);
const system = (p) => p.evaluate(`matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'`);
/** 테마 창을 열어 하나를 고르고 닫는다. 고르면 바로 바뀌고 창은 떠 있다. */
const pick = async (p, label) => {
  if (!(await p.count('#settings-sheet'))) await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  await p.evaluate(`([...document.querySelectorAll('#settings-theme [data-item]')].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`);
  await p.click('#settings-close');
  await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
};
const checked = (p) => p.evaluate(`[...document.querySelectorAll('#settings-theme [data-item]')].map((b) => b.textContent + ':' + b.getAttribute('aria-checked'))`);

let restoreTheme;
let themeWas;

test.beforeEach(async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  restoreTheme = await keep(p, 'office.theme');
  themeWas = await saved(p);
});

test.afterEach(async ({ tauriPage: p }) => {
  if (!restoreTheme) return;
  try {
    if (!(await p.count('#settings-sheet'))) await p.click('#settings');
    await p.waitForSelector('#settings-theme');
    await p.evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#settings-theme [data-item]')];
      (buttons.find((button) => button.dataset.item === ${JSON.stringify(themeWas)}) ?? buttons[0]).click();
      return true;
    })()`);
    await shortcut(p, 'Escape', 'Escape', false);
    await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
  } finally {
    await restoreTheme();
  }
});

test('설정의 테마 목록에 시스템과 색 구성들이 있고 지금 고른 것이 표시된다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  await pick(p, '시스템');
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  expect(await checked(p)).toEqual(['시스템:true', '라이트:false', 'Solarized Light:false', 'Catppuccin Latte:false', '다크:false', 'One Dark:false', 'Dracula:false', 'Nord:false', 'Monokai:false', 'Tokyo Night:false', 'Solarized Dark:false', 'Catppuccin Mocha:false']);
  expect(await p.evaluate(`(() => { const r = document.querySelector('#settings-sheet').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`)).toBe(true);
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
});

test('다크를 고르면 화면이 어두워지고, 고른 것이 남는다', async ({ tauriPage: p }) => {
  await pick(p, '다크');
  expect(await theme(p)).toBe('dark');
  expect(await bg(p)).toBe('rgb(23, 25, 28)');
  expect(await saved(p)).toBe('dark');
  expect(await p.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--claude-mark').trim()")).toBe('#d17149');
  // 창도 어두워져, 시스템의 밝기를 묻는 값이 따라온다.
  await p.waitForFunction(`matchMedia('(prefers-color-scheme: dark)').matches`, 5000);
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  expect((await checked(p)).filter((x) => x.endsWith(':true'))).toEqual(['다크:true']);
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
});

test('라이트를 고르면 밝아진다', async ({ tauriPage: p }) => {
  await pick(p, '라이트');
  expect(await theme(p)).toBe('light');
  expect(await bg(p)).toBe('rgb(255, 255, 255)');
  expect(await saved(p)).toBe('light');
  await p.waitForFunction(`!matchMedia('(prefers-color-scheme: dark)').matches`, 5000);
});

test('다른 색 구성을 고르면 바탕과 글자색이 그 구성으로 바뀌고, 창은 그 구성의 밝기를 따른다', async ({ tauriPage: p }) => {
  const ink = () => p.evaluate(`getComputedStyle(document.documentElement).color`);
  await pick(p, 'Dracula');
  expect(await p.evaluate(`document.documentElement.dataset.palette`)).toBe('dracula');
  expect(await theme(p)).toBe('dark');
  expect(await bg(p)).toBe('rgb(40, 42, 54)');
  expect(await ink()).toBe('rgb(248, 248, 242)');
  expect(await saved(p)).toBe('dracula');
  await p.waitForFunction(`matchMedia('(prefers-color-scheme: dark)').matches`, 5000);
  await pick(p, 'Solarized Light');
  expect(await theme(p)).toBe('light');
  expect(await bg(p)).toBe('rgb(253, 246, 227)');
  await p.waitForFunction(`!matchMedia('(prefers-color-scheme: dark)').matches`, 5000);
});

test('고른 뒤에도 창이 떠 있어 이어서 눌러 볼 수 있고, 닫기나 Esc나 바깥 누르기로 닫는다', async ({ tauriPage: p }) => {
  const click = (label) => p.evaluate(`([...document.querySelectorAll('#settings-theme [data-item]')].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`);
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  await click('Nord');
  expect(await p.evaluate(`document.documentElement.dataset.palette`)).toBe('nord');
  expect(await saved(p)).toBe('nord');
  expect(await p.count('#settings-sheet')).toBe(1);
  expect((await checked(p)).filter((x) => x.endsWith(':true'))).toEqual(['Nord:true']);
  await click('Monokai');
  expect(await p.evaluate(`document.documentElement.dataset.palette`)).toBe('monokai');
  expect(await p.count('#settings-sheet')).toBe(1);
  await expect(p.locator('#settings-close')).toHaveAttribute('aria-label', '닫기');
  await p.click('#settings-close');
  await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
  // 닫아도 고른 것은 그대로다.
  expect(await saved(p)).toBe('monokai');
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  await p.evaluate(`(document.querySelector('#settings-sheet').parentElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)`);
  await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
});

test('시스템을 고르면 남긴 것을 지우고 시스템의 밝기를 따른다', async ({ tauriPage: p }) => {
  await pick(p, '다크');
  await pick(p, '시스템');
  expect(await saved(p)).toBeNull();
  // 창을 시스템에 돌려준 뒤 시스템의 밝기가 다시 읽힌다.
  await new Promise((r) => setTimeout(r, 800));
  expect(await theme(p)).toBe(await system(p));
  expect(await p.evaluate(`document.documentElement.dataset.palette`)).toBe(await system(p));
});

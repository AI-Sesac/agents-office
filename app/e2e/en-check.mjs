import { chooseLanguage, expect, inv, keepSize, shortcut } from './fixtures.mjs';

import { inspectScreen } from './en-inspect.mjs';
export { hasHangul, inspectScreen } from './en-inspect.mjs';

export const screenLang = process.env.OFFICE_SCREEN_LANG ?? 'en';
if (!['en', 'ko'].includes(screenLang)) throw new Error('OFFICE_SCREEN_LANG must be en or ko');
export const englishScreen = screenLang === 'en';

export async function resize(p, width, height) {
  const size = (height) => inv(p, 'e2e_window', { action: 'size', width, height });
  expect(await size(height)).toEqual({ ok: true });
  await p.waitForFunction(`innerWidth === ${width}`);
  const actualHeight = await p.evaluate('innerHeight');
  if (actualHeight !== height) expect(await size(2 * height - actualHeight)).toEqual({ ok: true });
  await p.waitForFunction(`innerHeight === ${height}`);
}

export async function setTextSize(p, width, percent) {
  await shortcut(p, 'Digit0', '0');
  for (const step of [115, 125]) {
    if (step > percent) break;
    await shortcut(p, 'Equal', '=');
    await p.waitForFunction(`localStorage.getItem('office.size') === '${step}'`);
  }
  await p.waitForFunction(`Math.abs(innerWidth - ${width} * 100 / ${percent}) <= 1`);
}

export async function checkStateSizes(p, run) {
  const restoreSize = await keepSize(p);
  await shortcut(p, 'Digit0', '0');
  const initialSize = await p.evaluate('[innerWidth, innerHeight]');
  try {
    if (await p.count('#ai-close')) await p.click('#ai-close');
    await chooseLanguage(p, screenLang);
    await resize(p, 1440, 900);
    for (const percent of [100, 125]) {
      await setTextSize(p, 1440, percent);
      await run(async (name) => {
        const issues = await inspectScreen(p, `shot-${screenLang}-state-${name}-${percent}.png`, { checkHangul: englishScreen });
        expect.soft(issues, `${name} ${percent}%\n${issues.join('\n')}`).toEqual([]);
      }, percent);
    }
  } finally {
    for (const close of ['#ai-close', '#settings-close']) {
      if (await p.count(close)) await p.click(close);
    }
    await shortcut(p, 'Digit0', '0');
    await resize(p, ...initialSize);
    await restoreSize();
  }
}

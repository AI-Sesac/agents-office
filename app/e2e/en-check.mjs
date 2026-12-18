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

// The native minimum window width prevents testing these CSS viewports by resizing.
export async function checkNarrowButtons(p, sheet, buttons) {
  for (const width of [320, 550]) {
    const problems = await p.evaluate(`(async () => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:-2000px;border:0;width:${width}px;height:640px';
      document.body.append(frame);
      try {
        // WebKit은 프레임을 붙인 직후 내부 화면의 폭을 잠시 0으로 보고할 수 있다.
        for (let i = 0; i < 50 && frame.contentWindow.innerWidth !== ${width}; i++) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        if (frame.contentWindow.innerWidth !== ${width}) return ['iframe width ' + frame.contentWindow.innerWidth];
        const doc = frame.contentDocument;
        doc.documentElement.lang = document.documentElement.lang;
        const style = doc.createElement('style');
        style.textContent = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).join('\\n');
        doc.head.append(style);
        const panel = document.querySelector(${JSON.stringify(sheet)}).cloneNode(true);
        doc.body.append(panel);
        return ${JSON.stringify(buttons)}.flatMap(([selector, minWidth, height]) => {
          const button = panel.querySelector(selector);
          if (!button) return [selector + ' missing'];
          const box = button.getBoundingClientRect();
          if (box.width < minWidth - 1 || Math.abs(box.height - height) > 1) return [selector + ' size'];
          for (let parent = button.parentElement; parent; parent = parent.parentElement) {
            if (frame.contentWindow.getComputedStyle(parent).overflowX === 'visible') continue;
            const left = parent.getBoundingClientRect().left + parent.clientLeft;
            if (box.left < left - 1 || box.right > left + parent.clientWidth + 1) return [selector + ' clipped'];
          }
          return [];
        });
      } finally {
        frame.remove();
      }
    })()`);
    expect(problems, `${sheet} at ${width} CSS px`).toEqual([]);
  }
}

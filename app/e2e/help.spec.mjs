import { test, expect, inv } from './fixtures.mjs';

// 도움말: 왼쪽 위의 물음표를 누르면 설명서와 자주 묻는 질문이 팝업으로 뜬다. AI를 부르지 않는다.
const headings = (p) => p.allTextContents('#help-body h3');

test('물음표를 누르면 설명서가 뜨고, 자주 묻는 질문으로 바꿀 수 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms');
  // 앱 이름 옆에 판이 작게 보인다. 배포판의 판과 같다.
  const conf = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await expect(p.locator('#version')).toHaveText(`v${conf.version}`);
  expect(await inv(p, 'plugin:app|version')).toEqual({ ok: conf.version });
  expect(await p.getAttribute('#help', 'aria-label')).toBe('도움말');
  await p.click('#help');
  await p.waitForSelector('#help-sheet');
  expect(await p.getAttribute('#help-manual', 'aria-pressed')).toBe('true');
  const manual = await headings(p);
  expect(manual.length).toBeGreaterThan(5);
  expect(manual).toContain('방 만들기');
  expect(manual).toContain('확인 카드');
  // 마크다운 기호는 글자로 남지 않는다.
  expect((await p.textContent('#help-body')).includes('**')).toBe(false);
  await p.click('#help-faq');
  expect(await p.getAttribute('#help-faq', 'aria-pressed')).toBe('true');
  const faq = await headings(p);
  expect(faq.length).toBeGreaterThan(5);
  expect(faq.every((q) => q.endsWith('?') || q.endsWith('.'))).toBe(true);
  expect(faq).not.toEqual(manual);
});

test('닫기, Esc, 바깥 누르기로 닫힌다', async ({ tauriPage: p }) => {
  await p.click('#help-close');
  await p.waitForFunction(`!document.querySelector('#help-sheet')`);
  await p.click('#help');
  await p.waitForSelector('#help-sheet');
  await p.evaluate(`(document.querySelector('#help-close').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
  await p.waitForFunction(`!document.querySelector('#help-sheet')`);
  await p.click('#help');
  await p.waitForSelector('#help-sheet');
  await p.evaluate(`(document.querySelector('.veil').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)`);
  await p.waitForFunction(`!document.querySelector('#help-sheet')`);
});

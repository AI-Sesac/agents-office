import { test, expect } from './fixtures.mjs';

// 사용량: "내 AI" 칸에 AI마다 가장 많이 쓴 한도, 누르면 사용량 창. 실제 CLI로 읽지만 AI를 부르지 않는다(클로드 /usage는 비용 0, 턴 0).
const AIS = ['claude', 'codex', 'gemini'];
const loaded = (ai) => `#my-ais [data-ai="${ai}"][data-status="ok"][data-used]`;

test('"내 AI" 칸에 AI마다 막대, %, 한도 이름, 초기화까지가 보인다', async ({ tauriPage: p }) => {
  for (const ai of AIS) await p.waitForSelector(loaded(ai), 60000);
  for (const ai of AIS) {
    const row = `#my-ais [data-ai="${ai}"]`;
    expect(await p.textContent(`${row} .pct`)).toMatch(/^(\d+%|한도 초과)$/);
    expect(await p.count(`${row} .track .fill.${ai}`)).toBe(1);
    const [label, reset] = await p.allTextContents(`${row} .sub span`);
    // 한도의 이름은 플랜에 따라 다르다. 코덱스의 무료 플랜은 30일짜리 하나다.
    expect(label).toMatch(/^(5시간|주간|\d+일|\d+시간)/);
    expect(reset).toMatch(/후 초기화$/);
    // 막대의 길이가 %와 같다.
    const used = Number(await p.getAttribute(row, 'data-used'));
    expect(await p.evaluate(`document.querySelector('${row} .fill').style.width`)).toBe(`${Math.min(100, used)}%`);
  }
  expect(await p.getAttribute('#usage-open', 'aria-expanded')).toBe('false');
});

test('누르면 사용량 창이 뜨고, AI마다 플랜과 모든 한도가 보인다', async ({ tauriPage: p }) => {
  await p.click('#usage-open');
  await p.waitForSelector('#usage-pop');
  expect(await p.evaluate("document.getElementById('usage-pop').getBoundingClientRect().bottom <= document.getElementById('statusbar').getBoundingClientRect().top")).toBe(true);
  expect(await p.getAttribute('#usage-open', 'aria-expanded')).toBe('true');
  await expect(p.locator('#usage-pop h2')).toHaveText('사용량');
  expect(await p.count('#usage-pop [data-usage]')).toBe(3);
  // 클로드는 5시간과 주간이 있고, 코덱스는 플랜에 따라 주간(유료)이나 30일(무료)이 있다. 클로드와 코덱스는 플랜을 보인다.
  const windows = (ai) => p.allTextContents(`#usage-pop [data-usage="${ai}"] .wr[data-window] > span:first-child`);
  expect(await windows('claude')).toEqual(expect.arrayContaining(['5시간', '주간']));
  expect((await windows('codex')).some((w) => /^(주간|\d+일)/.test(w))).toBe(true);
  expect((await windows('gemini')).length).toBeGreaterThan(0);
  for (const ai of ['claude', 'codex']) expect(await p.textContent(`#usage-pop [data-usage="${ai}"] .plan`)).toMatch(/^: \S+/);
  const rows = await p.evaluate(`Array.from(document.querySelectorAll('#usage-pop .wr[data-window]'), (row) => ({
    ai: row.closest('[data-usage]').dataset.usage,
    used: row.querySelector('.pct').textContent,
    reset: row.querySelector('.reset').textContent,
  }))`);
  for (const { ai, used, reset } of rows) {
    // agy는 아직 쓰지 않은 한도의 초기화 시각을 생략한다.
    expect(reset).toMatch(ai === 'gemini' && used === '0%' ? /^(?:.*후 초기화)?$/ : /후 초기화$/);
  }
});

test('새로 고침은 읽는 동안 아이콘이 돌며 "확인 중"이고, 끝나면 읽은 시각을 보인다', async ({ tauriPage: p }) => {
  await p.waitForFunction(`!document.getElementById('usage-refresh').disabled`, 60000);
  await expect(p.locator('#usage-at')).toHaveText(/^(오전|오후) \d{1,2}:\d{2} 기준$/);
  await p.click('#usage-refresh');
  await p.waitForFunction(`document.getElementById('usage-refresh').getAttribute('aria-busy') === 'true'`, 5000);
  await expect(p.locator('#usage-at')).toHaveText('확인 중');
  const reduced = await p.evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`);
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#usage-refresh svg')).animationName`)).toBe(reduced ? 'none' : 'spin');
  await p.waitForFunction(`!document.getElementById('usage-refresh').disabled`, 60000);
  await expect(p.locator('#usage-at')).toHaveText(/^(오전|오후) \d{1,2}:\d{2} 기준$/);
  // 다시 읽는 동안에도 앞의 값을 보였으므로 막대가 사라지지 않았다.
  for (const ai of AIS) expect(await p.count(loaded(ai))).toBe(1);
});

test('Esc, 닫기, 바깥 누르기로 닫힌다', async ({ tauriPage: p }) => {
  await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await p.waitForFunction(`!document.getElementById('usage-pop')`, 5000);
  await p.click('#usage-open');
  await p.waitForSelector('#usage-pop');
  await expect(p.locator('#usage-close')).toHaveAttribute('title', '닫기 (Esc)');
  await p.click('#usage-close');
  await p.waitForFunction(`!document.getElementById('usage-pop')`, 5000);
  await p.click('#usage-open');
  await p.waitForSelector('#usage-pop');
  await p.evaluate(`document.querySelector('.chat, .empty, main').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await p.waitForFunction(`!document.getElementById('usage-pop')`, 5000);
  expect(await p.getAttribute('#usage-open', 'aria-expanded')).toBe('false');
});

test('왼쪽 띠의 사용률을 누르면 상태 줄 위에 사용량 창이 열리고 토글된다', async ({ tauriPage: p }) => {
  await p.click('#side-rail');
  for (const ai of AIS) {
    const row = `#rail-ais [data-ai="${ai}"][data-status="ok"][data-used]`;
    await p.waitForSelector(row, 60000);
    expect(await p.textContent(row + ' .pct')).toMatch(/^(\d+%|한도 초과)$/);
    expect(await p.count(row + ' .track .fill')).toBe(1);
  }
  await p.click('#rail-usage-open');
  await p.waitForSelector('#usage-pop');
  expect(await p.getAttribute('#rail-usage-open', 'aria-expanded')).toBe('true');
  expect(await p.evaluate(`(() => {
    const pop = document.getElementById('usage-pop').getBoundingClientRect();
    return Math.abs(pop.left - 16) <= 1 && pop.bottom <= document.getElementById('statusbar').getBoundingClientRect().top;
  })()`)).toBe(true);
  await p.click('#rail-usage-open');
  await p.waitForFunction("!document.getElementById('usage-pop')");
  await p.click('#rail-usage-open');
  await p.waitForSelector('#usage-pop');
  await p.evaluate("document.querySelector('main').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
  await p.waitForFunction("!document.getElementById('usage-pop')");
  expect(await p.count('nav.side[data-rail]')).toBe(1);
});

import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, openRoom, makeFast, keep } from './fixtures.mjs';

// 대화창의 편의: 보던 자리 기억, 맨 아래로, 새 메시지 선, 걸린 시간과 남긴 시각, 대화 맵. 실제 클로드를 한 번 부른다(가벼운 모델과 낮은 추론 수준).
// 같은 자료 폴더에서 다시 돌려도 겹치지 않게 이름과 id에 번호를 붙인다.
const RUN = Date.now() % 100000;
const A = `자리 방 ${RUN}`;
const B = `옆 방 ${RUN}`;
let room;
const add = (p, id, author, body, extra = {}) => inv(p, 'message_add', { message: { id, roomId: room.id, author, ai: author === 'ai' ? 'claude' : null, role: author === 'ai' ? 'lead' : null, body, createdAt: new Date().toISOString(), attachments: [], ...extra } });
const top = (p) => p.evaluate(`document.getElementById('log').scrollTop`);
const scrollTo = (p, y) => p.evaluate(`(() => { const el = document.getElementById('log'); el.scrollTop = ${y}; el.dispatchEvent(new Event('scroll')); return el.scrollTop; })()`);
const atBottom = (p) => p.evaluate(`(() => { const el = document.getElementById('log'); return el.scrollHeight - el.scrollTop - el.clientHeight < 80; })()`);
const FIRST = crypto.randomUUID();

test('걸린 시간과 남긴 시각이 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, B, ['claude']);
  await createRoom(p, A, ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === A);
  expect((await add(p, FIRST, 'ai', '첫 답', { took: 72 })).ok).toBe(1);
  for (let i = 2; i <= 40; i++) await add(p, crypto.randomUUID(), i % 2 ? 'ai' : 'user', `${i}번째 말\n둘째 줄\n셋째 줄`, i % 2 ? { took: i } : {});
  await openRoom(p, B);
  await openRoom(p, A);
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 40`);
  await expect(p.locator(`[data-took="${FIRST}"]`)).toHaveText('1분 12초');
  // 내 말에는 걸린 시간이 없다.
  expect(await p.count('#log [data-took]')).toBe(20);
  expect(await p.textContent(`[data-when="${FIRST}"]`)).toMatch(/^(오전|오후) \d{1,2}:\d{2}$/);
  expect(await p.count('#log [data-when]')).toBe(40);
  // 하는 일이 길어도 이름, 역할, 시간은 한 줄로 남고 하는 일만 줄임표로 준다.
  const oneRow = await p.evaluate(`(() => {
    const by = document.querySelector('#m-${FIRST} .by');
    const note = document.createElement('span');
    note.className = 'note';
    note.textContent = '명령 실행 중: ' + 'which flutter dart; flutter --version '.repeat(20);
    by.insertBefore(note, by.querySelector('.took'));
    const tops = [...by.children].map((el) => Math.round(el.getBoundingClientRect().height));
    const ok = by.getBoundingClientRect().height < 40 && note.scrollWidth > note.clientWidth;
    note.remove();
    return ok ? 'ok' : JSON.stringify(tops);
  })()`);
  expect(oneRow).toBe('ok');
  // 처음 열면 맨 아래이고, 맨 아래로 버튼은 없다.
  expect(await atBottom(p)).toBe(true);
  expect(await p.count('#to-end')).toBe(0);
});

test('위로 올리면 맨 아래로 버튼이 뜨고, 누르면 내려간다', async ({ tauriPage: p }) => {
  await scrollTo(p, 300);
  await p.waitForSelector('#to-end');
  expect(await p.getAttribute('#to-end', 'aria-label')).toBe('맨 아래로');
  await p.click('#to-end');
  await p.waitForFunction(`!document.querySelector('#to-end')`, 5000);
  expect(await atBottom(p)).toBe(true);
});

test('보던 자리는 방을 바꾸거나 오피스에 다녀와도 남는다', async ({ tauriPage: p }) => {
  const y = await scrollTo(p, 500);
  await p.waitForSelector('#to-end');
  await openRoom(p, B);
  await openRoom(p, A);
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 40`);
  expect(await top(p)).toBe(y);
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector('#view-chat');
  await p.click('#view-chat');
  await p.waitForSelector('#log');
  expect(await top(p)).toBe(y);
  expect(await p.count('#to-end')).toBe(1);
});

/** 대화, 터미널, 분할 사이를 오간다. */
const panes = async (p, ...list) => {
  for (const name of list) {
    await p.click(`#pane-${name}`);
    await p.waitForFunction(`document.querySelector('.chat').dataset.pane === '${name}' && !!document.getElementById('log') === ${name !== 'term'}`);
  }
};

test('보던 자리는 터미널과 분할을 오가도 남는다', async ({ tauriPage: p }) => {
  const y = await scrollTo(p, 500);
  for (const to of [['term', 'talk'], ['term', 'split'], ['talk'], ['split', 'term', 'talk']]) {
    await panes(p, ...to);
    expect([to.join(), await top(p)]).toEqual([to.join(), y]);
    expect(await p.count('#to-end')).toBe(1);
  }
  // 맨 아래를 보고 있었으면 맨 아래에 남는다. 분할로 칸이 줄어도 그렇다.
  await p.click('#to-end');
  await p.waitForFunction(`!document.querySelector('#to-end')`, 5000);
  for (const to of [['term', 'talk'], ['split'], ['term', 'split'], ['talk']]) {
    await panes(p, ...to);
    expect([to.join(), await atBottom(p)]).toEqual([to.join(), true]);
    expect(await p.count('#to-end')).toBe(0);
  }
  // 다음 시험은 위로 올려 둔 채로 시작한다.
  await scrollTo(p, 500);
  await p.waitForSelector('#to-end');
});

test('터미널인 채로 방을 바꿔도, 대화를 열면 그 방의 자리로 간다', async ({ tauriPage: p }) => {
  await p.click('#to-end');
  await p.waitForFunction(`!document.querySelector('#to-end')`, 5000);
  await panes(p, 'term');
  await openRoom(p, B);
  await openRoom(p, A);
  await panes(p, 'talk');
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 40`);
  expect(await atBottom(p)).toBe(true);
  expect(await p.count('#new-line')).toBe(0);
  await scrollTo(p, 500);
  await p.waitForSelector('#to-end');
});

test('쓰다 만 글과 붙인 파일은 터미널, 오피스, 다른 방에 다녀와도 남고, 방끼리 섞이지 않는다', async ({ tauriPage: p }) => {
  const state = () => p.evaluate(`[document.getElementById('msg').value, [...document.querySelectorAll('#chips .chip')].map((c) => c.dataset.file.normalize('NFC'))]`);
  const text = '쓰다 만 글\n둘째 줄';
  fs.writeFileSync(path.join(room.folder, 'memo.txt'), '메모');
  await setText(p, '#msg', '@memo');
  await p.waitForFunction(`document.querySelectorAll('#at-list li').length === 1`);
  await p.evaluate(`(document.querySelector('#at-list li').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), true)`);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 1`);
  await setText(p, '#msg', text);
  const kept = await state();
  expect(kept[0]).toBe(text);
  const tall = () => p.evaluate(`document.getElementById('msg').clientHeight`);
  const height = await tall();
  for (const to of [['term', 'talk'], ['term', 'split'], ['talk']]) {
    await panes(p, ...to);
    expect(await state()).toEqual(kept);
    // 줄 수에 맞춘 입력칸의 높이도 그대로다.
    expect(await tall()).toBe(height);
  }
  await p.click('#office-mini');
  await p.waitForSelector('#view-chat');
  await p.click('#view-chat');
  await p.waitForSelector('#msg');
  expect(await state()).toEqual(kept);
  await openRoom(p, B);
  expect(await state()).toEqual(['', []]);
  await setText(p, '#msg', '옆 방의 글');
  await openRoom(p, A);
  expect(await state()).toEqual(kept);
  await openRoom(p, B);
  expect(await state()).toEqual(['옆 방의 글', []]);
  await setText(p, '#msg', '');
  await openRoom(p, A);
  // 지운 것은 다녀와도 지워져 있다.
  await p.evaluate(`(document.querySelector('#chips .chip button').click(), true)`);
  await setText(p, '#msg', '');
  await panes(p, 'term', 'talk');
  expect(await state()).toEqual(['', []]);
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 40`);
  await scrollTo(p, 500);
  await p.waitForSelector('#to-end');
});

test('다른 곳에 있는 동안 온 말 앞에 새 메시지 선이 생기고, 그리로 간다', async ({ tauriPage: p }) => {
  await p.click('#to-end');
  await p.waitForFunction(`!document.querySelector('#to-end')`, 5000);
  expect(await p.count('#new-line')).toBe(0);
  await openRoom(p, B);
  const later = crypto.randomUUID();
  await add(p, later, 'ai', '없는 동안 온 답\n'.repeat(30), { took: 3 });
  await openRoom(p, A);
  await p.waitForSelector('#new-line');
  await expect(p.locator('#new-line')).toHaveText('새 메시지');
  // 선 바로 뒤가 새로 온 말이다.
  expect(await p.evaluate(`document.getElementById('new-line').nextElementSibling.id`)).toBe(`m-${later}`);
  // 새 말의 처음이 보이는 자리로 간다(맨 아래가 아니다).
  expect(await p.evaluate(`(() => { const log = document.getElementById('log').getBoundingClientRect(); const r = document.getElementById('m-${later}').getBoundingClientRect(); return r.top >= log.top - 1 && r.top < log.top + 100; })()`)).toBe(true);
  // 다시 들어오면 본 것이므로 선이 없다.
  await openRoom(p, B);
  await openRoom(p, A);
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 41`);
  expect(await p.count('#new-line')).toBe(0);
  // 터미널만 보는 동안 온 말도 같다.
  await panes(p, 'term');
  await openRoom(p, B);
  const unseen = crypto.randomUUID();
  await add(p, unseen, 'ai', '터미널을 보는 동안 온 답', { took: 3 });
  await openRoom(p, A);
  await panes(p, 'talk');
  await p.waitForSelector('#new-line');
  expect(await p.evaluate(`document.getElementById('new-line').nextElementSibling.id`)).toBe(`m-${unseen}`);
  await panes(p, 'term', 'talk');
  await p.waitForFunction(`document.querySelectorAll('#log .line').length === 42`);
  expect(await p.count('#new-line')).toBe(0);
});

test('대화 맵: 포인터가 스치면 닫힌 채로 있고 포커스하면 즉시 열린다', async ({ tauriPage: p }) => {
  const tick = '#map .tick[aria-current="true"]';
  await p.waitForSelector(tick);
  expect(await p.getAttribute(tick, 'aria-label')).toMatch(/^\d+번째 말$/);
  const result = await p.evaluate(`(async () => {
    const tick = document.querySelector('${tick}');
    const panel = document.getElementById('map-list');
    const isOpen = () => getComputedStyle(panel).display !== 'none';
    const frame = () => new Promise(requestAnimationFrame);
    tick.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await frame();
    const openedOnEntry = isOpen();
    tick.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 200));
    const openedAfterLeave = isOpen();
    tick.focus();
    await frame();
    const openedOnFocus = isOpen();
    tick.blur();
    return { openedOnEntry, openedAfterLeave, openedOnFocus };
  })()`);
  expect(result).toEqual({ openedOnEntry: false, openedAfterLeave: false, openedOnFocus: true });
});

test('대화 맵: 내 말마다 눈금, 목록에서 찾고 누르면 그 말로 간다', async ({ tauriPage: p }) => {
  const users = (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'user');
  const expectedTicks = `Math.min(${users.length}, Math.floor(Math.max(0, document.querySelector('#part-talk .logwrap').clientHeight - 64) / 5))`;
  const hasTickCount = `document.querySelectorAll('#map .tick').length === ${expectedTicks}`;
  await p.waitForFunction(hasTickCount);
  expect(await p.count('#map .tick[aria-current="true"]')).toBe(1);
  // 목록은 평소에 숨어 있다.
  expect(await p.evaluate(`getComputedStyle(document.getElementById('map-list')).display`)).toBe('none');
  await p.hover('#map .tick[aria-current="true"]');
  await p.waitForSelector('#map-find');
  expect(await p.count('#map-list [data-map-row]')).toBe(users.length);
  await setText(p, '#map-find', '10번째');
  await p.waitForFunction(`document.querySelectorAll('#map-list [data-map-row]').length === 1`);
  const target = users.find((m) => m.body.startsWith('10번째'));
  await expect(p.locator('#map-list [data-map-row] .n')).toHaveText(String(users.indexOf(target) + 1));
  await p.evaluate(`(document.querySelector('#map-list [data-map-row]').click(), true)`);
  await p.waitForFunction(`(() => { const log = document.getElementById('log').getBoundingClientRect(); const r = document.getElementById('m-${target.id}').getBoundingClientRect(); return r.top >= log.top && r.bottom <= log.bottom; })()`, 5000);
  // 지금 위치가 그 말로 바뀐다.
  await p.waitForFunction(`document.querySelector('#map .tick[aria-current="true"]').dataset.map === '${target.id}'`, 5000);
  await setText(p, '#map-find', '');
  await p.evaluate(`(document.querySelector('#map .tick').dispatchEvent(new MouseEvent('mouseout', { bubbles: true })), true)`);
  await p.waitForFunction("getComputedStyle(document.getElementById('map-list')).display === 'none'");
  // 분할로 낮아지면 간격과 눈금 수를 높이에 맞춘다. 지금 위치의 눈금은 남는다.
  const inside = `(() => { const box = document.querySelector('#part-talk .logwrap').getBoundingClientRect(); const t = document.querySelector('#map .ticks').getBoundingClientRect(); return t.top >= box.top && t.bottom <= box.bottom; })()`;
  await p.waitForFunction(inside);
  await panes(p, 'split');
  await p.waitForFunction(hasTickCount);
  await p.waitForFunction(inside);
  expect(await p.count('#map .tick[aria-current="true"]')).toBe(1);
  // 대화만 보면 다시 전부 그린다.
  await panes(p, 'talk');
  await p.waitForFunction(hasTickCount);
  await p.waitForFunction(inside);
});

test('대화 맵: 선택 행과 포인터 이동, 스크롤 막대와 맨 아래로 단추', async ({ tauriPage: p }) => {
  const savedTheme = await p.evaluate("localStorage.getItem('office.theme')");
  const restoreTheme = await keep(p, 'office.theme');
  const theme = async (name) => {
    await p.click('#settings');
    await p.click(`#settings-theme [data-item="${name}"]`);
    await p.click('#settings-close');
  };
  const shown = "getComputedStyle(document.getElementById('map-list')).display === 'flex'";
  const tick = '#map .tick[aria-current="true"]';
  const current = '#map-list [aria-current="true"]';
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // 시험 드라이버는 실제 포인터를 움직이지 않으므로 WebKit의 좌표 판정으로 진입과 이탈을 보낸다.
  let previous = [0, 0];
  const move = async (point) => {
    const hit = await p.evaluate(`(() => {
      const from = document.elementFromPoint(...${JSON.stringify(previous)});
      const to = document.elementFromPoint(...${JSON.stringify(point)});
      if (from !== to) {
        from?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: to }));
        to?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: from }));
      }
      return to?.closest('#map-list') ? 'panel' : to?.closest('#map') ? 'map' : 'outside';
    })()`);
    previous = point;
    return hit;
  };
  const rect = (selector) => p.evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
  const center = (box) => [box.left + box.width / 2, box.top + box.height / 2];
  const open = async () => {
    expect(await move(center(await rect(tick)))).toBe('map');
    await p.waitForFunction(shown);
  };
  try {
    await scrollTo(p, 'document.getElementById("log").scrollHeight / 2');
    await p.waitForSelector('#to-end');
    for (const name of ['dark', 'light', 'solarized-dark']) {
      await theme(name);
      await p.waitForFunction(`document.documentElement.dataset.palette === '${name}'`);
      await open();
      const colors = await p.evaluate(`(() => {
        const row = document.querySelector('${current}'), panel = row.closest('#map-list');
        const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]);
        const rule = rules.find(rule => rule.selectorText === '.map-list li button[aria-current="true"]:hover');
        const selector = rule.selectorText;
        const ink = getComputedStyle(row).color;
        const selected = getComputedStyle(row).backgroundColor;
        const bg = getComputedStyle(panel).backgroundColor;
        let hover;
        try {
          // 합성 마우스 이벤트는 :hover를 켜지 않는다. 같은 규칙을 이 행에 적용해 계산색을 읽는다.
          rule.selectorText = selector.replace(':hover', ':is(button)');
          hover = getComputedStyle(row).backgroundColor;
        } finally {
          rule.selectorText = selector;
        }
        const ctx = document.createElement('canvas').getContext('2d');
        const luminance = (color) => {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
            const s = v / 255;
            return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
          });
          return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
        };
        const ratio = (a, b) => {
          const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
          return (hi + .05) / (lo + .05);
        };
        return { bg, selected, hover, fill: ratio(bg, selected), change: ratio(selected, hover), text: Math.min(ratio(ink, selected), ratio(ink, hover)) };
      })()`);
      console.log(name, colors);
      expect(colors.fill).toBeGreaterThanOrEqual(1.45);
      expect(colors.change).toBeGreaterThanOrEqual(1.15);
      expect(colors.text).toBeGreaterThanOrEqual(4.5);
      if (process.env.OFFICE_CHATMAP_SHOTS) {
        // 화면 캡처는 WebKit에서 바뀐 레이어가 합성된 뒤 찍는다.
        await wait(400);
        await p.screenshot({ path: `/tmp/chatmap-${name === 'solarized-dark' ? 'solarized' : name}.png` });
      }
      await move([0, 0]);
      await p.waitForFunction(`!(${shown})`);
    }

    await open();
    const map = await rect('#map'), panel = await rect('#map-list'), log = await rect('#log'), end = await rect('#to-end');
    expect(log.right - map.right).toBe(14);
    expect(map.left - panel.right).toBe(4);
    const y = map.top + map.height / 2;
    for (let x = log.right - 11.5; x < log.right; x++) {
      expect(await move([x, y])).toBe('outside');
    }
    await open();
    expect(await move([panel.right + 2, y])).toBe('panel');
    await wait(400);
    expect(await p.evaluate(shown)).toBe(true);
    expect(await move([panel.right - 40, y])).toBe('panel');
    const overlap = (a, b) => [(Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2];
    expect(Math.min(panel.right, end.right)).toBeGreaterThan(Math.max(panel.left, end.left));
    expect(Math.min(panel.bottom, end.bottom)).toBeGreaterThan(Math.max(panel.top, end.top));
    expect(await move(overlap(end, panel))).toBe('panel');

    const list = '#map-list ul';
    for (const bottom of [false, true]) {
      await open();
      const rows = await rect(list);
      const edge = bottom ? rows.bottom : rows.top;
      const stripEdge = bottom ? map.bottom : map.top;
      expect(bottom ? edge - stripEdge : stripEdge - edge).toBeGreaterThan(0);
      expect(await move([map.left + 2, (edge + stripEdge) / 2])).toBe('outside');
      await wait(100);
      expect(await p.evaluate(shown)).toBe(true);
      const point = [rows.right - 40, edge + (bottom ? -12 : 12)];
      expect(await move(point)).toBe('panel');
      expect(await p.evaluate(`(() => {
        const el = document.querySelector('${list}');
        const was = el.scrollTop;
        el.scrollTop = was < el.scrollHeight - el.clientHeight ? was + 42 : was - 42;
        return el.scrollTop !== was;
      })()`)).toBe(true);
      await wait(400);
      expect(await p.evaluate(shown)).toBe(true);
      const target = await p.evaluate(`document.elementFromPoint(...${JSON.stringify(point)}).closest('[data-map-row]').dataset.mapRow`);
      await p.mouse.click(...point);
      await p.waitForFunction(`document.getElementById('m-${target}').classList.contains('flash')`);
    }
    await p.evaluate("(document.getElementById('map-find').focus(), true)");
    await move([0, 0]);
    await wait(400);
    expect(await p.evaluate(shown)).toBe(true);
    await p.evaluate("(document.getElementById('map-find').blur(), true)");
    await p.waitForFunction(`!(${shown})`);
    await p.evaluate(`(document.querySelector('${tick}').focus(), true)`);
    await p.waitForFunction(shown);
    await p.evaluate("(document.activeElement.blur(), true)");
    await p.waitForFunction(`!(${shown})`);
  } finally {
    try {
      await theme(savedTheme ?? 'system');
    } finally {
      await restoreTheme();
    }
  }
});

test('대화 맵: 좁은 대화 칸에서도 팝업이 잘리지 않는다', async ({ tauriPage: p }) => {
  const width = await p.evaluate("document.querySelector('.chat').style.maxWidth");
  try {
    await p.evaluate(`(document.querySelector('.chat').style.maxWidth = '420px', true)`);
    await p.hover('#map .tick[aria-current="true"]');
    await p.waitForSelector('#map-find');
    const bounds = await p.evaluate(`(() => {
      const box = document.querySelector('.logwrap').getBoundingClientRect();
      const panel = document.getElementById('map-list').getBoundingClientRect();
      const map = document.getElementById('map').getBoundingClientRect();
      return { chat: box.width, panel: panel.width, left: panel.left - box.left, gap: map.left - panel.right, right: box.right - map.right };
    })()`);
    expect(bounds).toEqual({ chat: 420, panel: 364, left: 14, gap: 4, right: 14 });
  } finally {
    await p.evaluate(`(() => {
      document.querySelector('#map .tick').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      document.querySelector('.chat').style.maxWidth = ${JSON.stringify(width)};
      return true;
    })()`);
  }
});

test('왼쪽 칸을 접고 펴도 맨 아래와 보던 말을 지킨다', async ({ tauriPage: p }) => {
  await scrollTo(p, 'document.getElementById("log").scrollHeight');
  const bottomGap = "(() => { const log = document.getElementById('log'); return log.scrollHeight - log.scrollTop - log.clientHeight; })()";
  for (const expanded of [false, true]) {
    await p.click('#side-rail');
    await p.waitForFunction(`document.querySelector('#side-rail').getAttribute('aria-expanded') === '${expanded}' && Math.abs(${bottomGap}) <= 2`);
  }

  await scrollTo(p, 'document.getElementById("log").scrollHeight / 2');
  const { id, offset } = await p.evaluate(`(() => {
    const log = document.getElementById('log');
    const top = log.getBoundingClientRect().top;
    const line = [...log.querySelectorAll('.line')].find(el => el.getBoundingClientRect().bottom > top);
    return { id: line.id, offset: line.getBoundingClientRect().top - top };
  })()`);
  for (const expanded of [false, true]) {
    await p.click('#side-rail');
    await p.waitForFunction(`document.querySelector('#side-rail').getAttribute('aria-expanded') === '${expanded}'
      && Math.abs(document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().top
        - document.getElementById('log').getBoundingClientRect().top - (${offset})) <= 2`);
  }
});

test('답하는 동안 올려 읽으면 새 말이 와도 자리를 지키고, 흐르는 시간이 보인다', async ({ tauriPage: p }) => {
  await makeFast(p, A);
  await setText(p, '#msg', '"네" 한 글자로만 답해.');
  await p.click('#send');
  await p.waitForSelector('#live');
  // 보내면 맨 아래로 간다.
  expect(await atBottom(p)).toBe(true);
  await p.waitForSelector('#elapsed');
  expect(await p.textContent('#elapsed')).toMatch(/^\d+초$/);
  const y = await scrollTo(p, 400);
  await p.waitForFunction(`!document.querySelector('#live')`, 180000);
  expect(await p.count('#problem')).toBe(0);
  const last = (await inv(p, 'message_list', { roomId: room.id })).ok.at(-1);
  expect(last.author).toBe('ai');
  expect(Number.isInteger(last.took) && last.took >= 0).toBe(true);
  await p.waitForSelector(`[data-took="${last.id}"]`);
  expect(await top(p)).toBe(y);
  expect(await p.count('#to-end')).toBe(1);
});

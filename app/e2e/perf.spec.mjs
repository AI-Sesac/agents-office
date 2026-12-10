import { test, expect, inv, tap, createRoom, openRoom, setText, keepSize } from './fixtures.mjs';

// OFFICE_PERF_BASELINE=1은 같은 시드와 측정으로 고치기 전 수치를 남긴다.
const baseline = process.env.OFFICE_PERF_BASELINE === '1';
const before = Number(process.env.OFFICE_PERF_BEFORE_MS);
const count = Number(process.env.FAKE_DELTAS ?? 150);
const body = [
  '대화 내용을 정리했습니다. '.repeat(68),
  '| 항목 | 상태 |\n| --- | --- |\n| 검토 | 완료 |',
  '```js\nconst answer = 42;\n```',
  '- 첫 항목',
  '> 앞의 대화에서 이어집니다.',
].join('\n\n');

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const logNode = () => document.getElementById('log');
const row = (id) => document.getElementById('m-' + id);
const metrics = (delays, frames) => {
  const sorted = delays.slice().sort((a, b) => a - b);
  const at = (q) => sorted[Math.floor((sorted.length - 1) * q)];
  return { median: at(0.5), p95: at(0.95), max: at(1), slow: frames.filter((gap) => gap > 50).length };
};
const page = (p, fn, ...args) => p.evaluate(`(async () => {
  const frame = ${frame}, logNode = ${logNode}, row = ${row}, metrics = ${metrics};
  return (${fn})(...${JSON.stringify(args)});
})()`);

const message = (roomId, id, author, text, replyTo = null, attachments = []) => ({
  id, roomId, author, ai: author === 'ai' ? 'claude' : null, role: author === 'ai' ? 'lead' : null,
  body: text, createdAt: new Date().toISOString(), attachments, replyTo,
});

async function seed(p, topic, len, short = false) {
  await createRoom(p, topic, ['claude']);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  const ids = Array.from({ length: len }, () => crypto.randomUUID());
  const messages = ids.map((id, i) => message(room.id, id, i % 2 ? 'ai' : 'user', short ? (i % 2 ? '확인했습니다.' : '네') : (i % 2 ? body : `${i + 1}번째 말`),
    i % 20 === 18 ? ids[0] : null,
    len === 1500 && i % 41 === 0 ? [i % 2 ? 'report.txt' : 'chart.png'] : []));
  for (let from = 0; from < len; from += 60) {
    const seqs = await page(p, async (batch) => {
      const seqs = [];
      for (const message of batch) seqs.push(await window.__TAURI__.core.invoke('message_add', { message }));
      return seqs;
    }, messages.slice(from, from + 60));
    expect(seqs).toEqual(messages.slice(from, from + 60).map((_m, i) => from + i + 1));
  }
  return { room, ids };
}

for (const size of [300, 1500]) test(`실제 WebKit의 ${size}개 대화 열기, 스트리밍, 양방향 스크롤과 이동`, async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const longTopic = `긴 대화 ${size}`, smallTopic = `짧은 대화 ${size}`;
  const long = await seed(p, longTopic, size);
  const small = await seed(p, smallTopic, 20);
  const open = ({ room, ids }) => page(p, async (id, last) => {
    const t = performance.now();
    await new Promise((resolve, reject) => {
      const observer = new MutationObserver(() => {
        if (!row(last)) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        reject(Error('방 로딩 시간 초과'));
      }, 5000);
      observer.observe(document.body, { childList: true, subtree: true });
      document.querySelector(`#rooms [data-room="${id}"]`).click();
    });
    await frame();
    return { ms: performance.now() - t, rows: logNode().querySelectorAll('.line').length,
      nodes: logNode().querySelectorAll('*').length, mapRows: document.querySelectorAll('#map-list [data-map-row]').length };
  }, room.id, ids.at(-1));

  // 시드 직후 열린 방을 다시 불러오도록 다른 방을 먼저 거친다.
  const opens = [], controls = [];
  for (let i = 0; i < 3; i++) {
    opens.push(await open(long));
    controls.push(await open(small));
    expect(await p.count('#to-end')).toBe(0);
  }
  const medianOpen = (runs) => runs.sort((a, b) => a.ms - b.ms)[1];
  const opening = medianOpen(opens), control = medianOpen(controls);
  expect(control).toMatchObject({ rows: 20, nodes: 493 });
  await open(long);
  console.log(JSON.stringify({ size, opening, control }));
  if (process.env.OFFICE_PERF_OPEN_ONLY === '1') return;
  if (size === 1500) expect(await p.count('#log [data-file]')).toBeGreaterThan(0);
  await tap(p);
  await setText(p, '#msg', '한 줄씩 답해 줘');
  const stream = await page(p, async (count) => {
    const delays = [], frames = [];
    const first = performance.now();
    let t = first;
    const timer = setInterval(() => {
      const now = performance.now();
      delays.push([now, Math.max(0, now - t - 16)]);
      t = now;
    }, 16);
    document.getElementById('send').click();
    try {
      let prev = await frame(), deltas = [];
      for (;;) {
        const now = await frame();
        frames.push([now, now - prev]);
        prev = now;
        deltas = Object.values(window.__lines).flat().filter((x) => x.line.includes('"text_delta"') && x.t >= first);
        if (deltas.length >= count && !document.getElementById('live')) break;
        if (performance.now() - first > 15000) throw Error('델타 시간 초과: ' + deltas.length);
      }
      const start = deltas[0].t, end = deltas.at(-1).t;
      return { ...metrics(delays.filter(([t]) => t >= start && t <= end).map(([, d]) => d),
        frames.filter(([t, d]) => t >= start && t - d <= end).map(([, d]) => d)), deltas: deltas.length, settled: performance.now() - end };
    } finally {
      clearInterval(timer);
    }
  }, count);
  await p.waitForFunction(`document.querySelector('#log .line:last-child')?.textContent.includes('한 줄 한 줄')`);
  const scroll = await page(p, async () => {
    const el = logNode(), gaps = [], delays = [];
    let prev = await frame(), tick = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      delays.push(Math.max(0, now - tick - 16));
      tick = now;
    }, 16);
    const step = (el.scrollHeight - el.clientHeight) * 0.66 / 60;
    try {
      for (let i = 0; i < 60; i++) {
        el.scrollTop -= step;
        const now = await frame();
        gaps.push(now - prev);
        prev = now;
      }
      return metrics(delays, gaps);
    } finally {
      clearInterval(timer);
    }
  });
  console.log(JSON.stringify({ size, stream, scroll }));
  if (baseline) return;

  expect(opening.rows).toBe(60);
  if (size === 300 && before > 0) expect.soft(opening.ms).toBeLessThanOrEqual(before * 0.4);
  expect(stream.deltas).toBe(count);
  expect(stream.median).toBeLessThanOrEqual(8);
  expect(stream.slow).toBeLessThanOrEqual(2);
  expect(scroll.slow).toBe(0);
  expect(opening.nodes).toBeLessThanOrEqual(1500);

  await p.click('#to-end');
  await p.waitForFunction(`(() => {
    const el = document.getElementById('log');
    return el.scrollHeight - el.clientHeight - el.scrollTop <= 1;
  })()`);
  const travel = { maxNodes: opening.nodes, maxShift: 0, moves: 0 };
  for (const [dir, target] of [[-1, long.ids[0]], [1, long.ids.at(-1)]]) {
    let reached = false;
    for (let batch = 0; !reached && batch < 12; batch++) {
      const result = await page(p, async (dir, target, drag) => {
        const el = logNode();
        let maxNodes = el.querySelectorAll('*').length, maxShift = 0, moves = 0;
        for (let i = 0; !row(target) && i < 100; i++) {
          // 첫 이동은 스크롤바를 한 번에 맨 위로 끌었을 때의 값을 쓴다.
          const first = drag && i === 0;
          el.scrollTo({ top: first ? 0 : el.scrollTop + dir * el.clientHeight * 2, behavior: 'instant' });
          const top = el.getBoundingClientRect().top;
          const lines = el.querySelectorAll('.line');
          const anchor = Array.from(lines).find((line) => line.getBoundingClientRect().bottom > top);
          const oldTop = anchor.getBoundingClientRect().top;
          const oldFirst = lines[0].id;
          await frame();
          await frame();
          if (first) {
            const started = performance.now();
            while (oldFirst === el.querySelector('.line').id && performance.now() - started < 1000) await frame();
          }
          if (oldFirst !== el.querySelector('.line').id) {
            if (!anchor.isConnected) throw Error('앵커가 창에서 사라짐: ' + anchor.id);
            moves++;
            maxShift = Math.max(maxShift, Math.abs(anchor.getBoundingClientRect().top - oldTop));
            maxNodes = Math.max(maxNodes, el.querySelectorAll('*').length);
          }
          if (first && moves !== 1) throw Error('맨 위로 끌어도 이전 대화가 뜨지 않음');
        }
        if (row(target)) {
          el.scrollTop = dir < 0 ? 0 : el.scrollHeight;
          await frame();
          await frame();
        }
        return { reached: !!row(target), maxNodes, maxShift, moves };
      }, dir, target, dir < 0 && batch === 0);
      reached = result.reached;
      travel.maxNodes = Math.max(travel.maxNodes, result.maxNodes);
      travel.maxShift = Math.max(travel.maxShift, result.maxShift);
      travel.moves += result.moves;
    }
    expect(reached, dir < 0 ? '첫 말' : '마지막 말').toBe(true);
  }
  console.log(JSON.stringify({ size, ...travel }));
  expect(travel.moves).toBeGreaterThanOrEqual(2 * Math.ceil((size - 60) / 20));
  expect(travel.maxNodes).toBeLessThanOrEqual(1500);
  expect(travel.maxShift).toBeLessThanOrEqual(2);

  const go = async (selector, target) => {
    expect(await p.count(`#m-${target}`)).toBe(0);
    await p.evaluate(`(document.querySelector(${JSON.stringify(selector)}).click(), true)`);
    await p.waitForFunction(`(() => {
      const el = document.querySelector('#m-${target}.flash');
      const box = document.getElementById('log').getBoundingClientRect();
      const rect = el?.getBoundingClientRect();
      return !!rect && rect.top >= box.top && rect.bottom <= box.bottom;
    })()`);
  };
  await go(`#log [data-quote="${long.ids[0]}"]`, long.ids[0]);
  await p.click('#to-end');
  await p.waitForFunction("!document.getElementById('to-end')");
  const { mapRows, mapListMs } = await page(p, async (expected) => {
    const panel = document.getElementById('map-list'), started = performance.now();
    document.querySelector('#map .tick[aria-current="true"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    while (panel.querySelectorAll('[data-map-row]').length !== expected) {
      if (performance.now() - started > 5000) throw Error('대화 맵 목록 로딩 시간 초과');
      await frame();
    }
    const rows = [...panel.querySelectorAll('[data-map-row]')].map((el) => el.dataset.mapRow);
    await frame();
    return { mapRows: rows, mapListMs: performance.now() - started };
  }, size / 2 + 1);
  console.log(JSON.stringify({ size, mapListMs }));
  expect(mapRows).toHaveLength(size / 2 + 1);
  for (const target of [mapRows[0], mapRows[Math.floor(mapRows.length / 2)], mapRows.at(-1)]) {
    const selector = `#map-list [data-map-row="${target}"]`;
    await go(selector, target);
    expect(await p.getAttribute(selector, 'aria-current')).toBe('true');
    expect(await p.getAttribute('#map .tick[aria-current="true"]', 'data-map')).toBe(target);
  }
  await p.evaluate("(document.querySelector('#map .tick').dispatchEvent(new MouseEvent('mouseout', { bubbles: true })), true)");
  await p.waitForFunction("getComputedStyle(document.getElementById('map-list')).display === 'none'");

  const position = () => page(p, () => {
    const el = logNode(), top = el.getBoundingClientRect().top;
    const anchor = [...el.querySelectorAll('.line')].find((line) => line.getBoundingClientRect().bottom > top);
    return { id: anchor.id, off: anchor.getBoundingClientRect().top - top };
  });
  await page(p, async () => {
    logNode().scrollTop = logNode().clientHeight * 3;
    await frame();
    await frame();
    return true;
  });
  const saved = await position();
  await openRoom(p, smallTopic);
  await openRoom(p, longTopic);
  await p.waitForSelector('#' + saved.id);
  const restored = await position();
  expect(restored.id).toBe(saved.id);
  const restoreShift = Math.abs(restored.off - saved.off);
  expect(restoreShift).toBeLessThanOrEqual(2);
  console.log(JSON.stringify({ size, restoreShift }));

  await p.click('#to-end');
  await p.waitForFunction("!document.getElementById('to-end')");
  await openRoom(p, smallTopic);
  const incoming = Array.from({ length: 61 }, () => crypto.randomUUID());
  for (const [i, id] of incoming.entries()) {
    expect(await inv(p, 'message_add', { message: message(long.room.id, id, 'ai', '새 답변') })).toEqual({ ok: size + 3 + i });
  }
  await openRoom(p, longTopic);
  await p.waitForFunction(`document.getElementById('new-line')?.nextElementSibling?.id === 'm-${incoming[0]}'`);
  expect(await p.count(`#m-${incoming.at(-1)}`)).toBe(0);
  await p.click('#to-end');
  await p.waitForSelector(`#m-${incoming.at(-1)}`);
});

test('0.6배율의 짧은 말 200개가 손을 떼면 멈추고 첫 말에 닿는다', async ({ tauriPage: p }) => {
  const restore = await keepSize(p);
  try {
    expect(await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 900 })).toEqual({ ok: true });
    expect(await inv(p, 'window_zoom', { scale: 0.6 })).toEqual({ ok: null });
    const { ids } = await seed(p, '짧은 말 200개', 200, true);
    await createRoom(p, '짧은 말 대조 방', ['claude']);
    await openRoom(p, '짧은 말 200개');
    await p.waitForFunction(`(() => {
      const el = document.getElementById('log');
      return !!document.getElementById('m-${ids.at(-1)}') && el.clientHeight >= 1100
        && el.scrollHeight - el.scrollTop - el.clientHeight <= 1;
    })()`);
    const result = await page(p, async (first) => {
      const el = logNode(), ch = el.clientHeight;
      const rows = el.querySelectorAll('.line');
      const displaced = rows[20].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
      const packed = el.scrollHeight - displaced < 4 * ch;
      const clearance = el.getBoundingClientRect().right - document.getElementById('map').getBoundingClientRect().right - 12;
      const firstId = () => el.querySelector('.line').id;
      let previous = firstId(), moves = 0;
      const advance = async (steps, scrolling) => {
        let changed = 0;
        for (let i = 0; i < steps; i++) {
          if (scrolling) el.scrollTop -= 60;
          await frame();
          const current = firstId();
          if (current !== previous) changed++;
          previous = current;
          if (scrolling && row(first) && el.scrollTop === 0) break;
        }
        return changed;
      };
      moves += await advance(150, true);
      const idleMid = await advance(60, false);
      moves += await advance(350, true);
      const reachedTop = !!row(first) && el.scrollTop === 0;
      const idle = await advance(60, false);
      return { ch, packed, reachedTop, moves, idleMid, idle, clearance };
    }, ids[0]);
    console.log(JSON.stringify({ size: 200, zoom: 0.6, ...result }));
    expect(result).toMatchObject({ packed: true, reachedTop: true, idleMid: 0, idle: 0 });
    expect(result.ch).toBeGreaterThanOrEqual(1100);
    expect(result.moves).toBeGreaterThan(0);
    expect(result.clearance).toBeGreaterThanOrEqual(0);
  } finally {
    await restore();
  }
});

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { PluginClient, TauriPage } from '@srsholmes/tauri-playwright';
import { test as appTest, expect, inv, setText, createRoom, restorePaneState } from './fixtures.mjs';
import { checkNarrowButtons } from './en-check.mjs';

// The normal fixture tries to stop recording after the app has quit.
const test = appTest.extend({
  tauriPage: async ({}, use) => {
    const client = new PluginClient('/tmp/tauri-playwright.sock');
    await client.connect();
    try {
      await use(new TauriPage(client));
    } finally {
      client.disconnect();
    }
  },
});

const local = 'http://127.0.0.1:8766';
// IPv4-mapped loopback reaches the same server under a different URL host, without DNS.
const host = '[::ffff:7f00:1]';
const external = `http://${host}:8766`;
const browse = '#cards [data-kind="browse"]';
const status = async (p) => (await inv(p, 'browser_status')).ok;
const settings = async (p, tab = 'control') => {
  await p.click('#settings');
  await p.click('#settings-tab-' + tab);
};

test('기본 켬, 끔 전환, 브라우저 조작, 사이트 승인, 탭과 로그인 정보 정리', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  const data = process.env.OFFICE_BROWSER_E2E_DATA;
  expect(data, 'e2e/run.sh browser.spec.mjs로 실행').toMatch(/^\/private\/tmp\/office-browser-e2e\./);
  const profile = path.join(data, 'browser', 'chrome');
  const processes = () => execFileSync('ps', ['-axww', '-o', 'command='], { encoding: 'utf8' })
    .split('\n').filter((line) => line.includes('Google Chrome') &&
      (line.includes(`--user-data-dir=${profile} `) || line.endsWith(`--user-data-dir=${profile}`)));
  const unused = createServer();
  await new Promise((resolve, reject) => unused.once('error', reject).listen(0, '127.0.0.1', resolve));
  const unavailable = `http://127.0.0.1:${unused.address().port}/`;
  await new Promise((resolve) => unused.close(resolve));
  const requests = [];
  let streams = 0;
  const server = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === '/hold') {
      streams++;
      res.on('close', () => streams--);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(': ready\n\n');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/broken-link') {
      res.end(`<a href="${unavailable}">연결 실패 링크</a>`);
      return;
    }
    if (req.url === '/beforeunload') {
      res.end(`<button onclick="window.onbeforeunload = () => true">이동 확인 설정</button>`);
      return;
    }
    res.end(`<!doctype html><title>Browser E2E</title>
      <input aria-label="시험 입력">
      <button onclick="console.error('browser e2e console'); fetch('/submit?value=' + encodeURIComponent(document.querySelector('input').value))">보내기</button>
      <a id="outside" href="${external}/via-link">외부 링크</a>
      <a id="popup" href="${external}/via-popup" onclick="window.open(this.href); return false">새 창 링크</a>
      ${req.url === '/tracked' ? "<script>new EventSource('/hold')</script>" : ''}`);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(8766, '127.0.0.1', resolve));
  let saved;
  let exited = false;
  const restore = () => p.evaluate(`(() => {
    localStorage.clear();
    for (const [key, value] of ${JSON.stringify(saved)}) localStorage.setItem(key, value);
    return true;
  })()`);
  try {
    await p.waitForSelector('#settings');
    saved = await p.evaluate('Object.entries(localStorage)');
    const initial = await status(p);
    expect(initial).toMatchObject({ on: true, running: false });
    expect(initial.apps.some(({ id }) => id === 'chrome')).toBe(true);
    if (initial.app !== 'chrome') expect((await inv(p, 'browser_set', { app: 'chrome' })).ok.app).toBe('chrome');

    await createRoom(p, '브라우저 시험', ['claude']);
    const room = (await inv(p, 'room_list')).ok.find(({ topic }) => topic === '브라우저 시험');
    const messages = async () => (await inv(p, 'message_list', { roomId: room.id })).ok.filter(({ author }) => author === 'ai');
    const send = async (commands) => {
      const count = (await messages()).length;
      await setText(p, '#msg', `브라우저 시험:\n${commands}`);
      await p.click('#send');
      await expect.poll(async () => (await messages()).length, { timeout: 30000 }).toBe(count + 1);
      await p.waitForFunction("!document.querySelector('#working')");
      return (await messages()).at(-1);
    };
    const look = async () => (await inv(p, 'browser_look', { roomId: room.id, shot: false })).ok;
    await test.step('기본 켬에서 끔으로 바꾸면 명령을 실행하지 않는다', async () => {
      await settings(p);
      await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'true');
      expect(await p.evaluate("document.querySelector('#settings-browser-open').disabled")).toBe(false);
      await p.click('#settings-browser-switch');
      await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'false');
      expect(await p.evaluate("document.querySelector('#settings-browser-open').disabled")).toBe(true);
      await p.click('#settings-close');
      const reply = await send(`open ${local}/disabled`);
      expect(reply.body).toBe('브라우저 시험 응답');
      expect(requests).toEqual([]);
      expect(fs.existsSync(profile)).toBe(false);
    });

    await test.step('켬에서 열기, 입력, 클릭, 콘솔 오류, 말에 붙은 PNG를 확인한다', async () => {
      await settings(p);
      await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'false');
      await p.click('#settings-browser-switch');
      await expect(p.locator('#settings-browser-switch')).toHaveAttribute('aria-checked', 'true');
      await p.click('#settings-close');
      const reply = await send(`open ${local}/\ntype 1 "입력 값"\nclick 2\nshot`);
      expect(reply.body).toContain('open 됨, type 됨, click 됨, shot 됨');
      expect(reply.body).toContain('browser e2e console');
      await expect.poll(() => requests).toContain('/submit?value=' + encodeURIComponent('입력 값'));
      expect(reply.attachments).toHaveLength(1);
      const [shot] = reply.attachments;
      expect(shot).toMatch(/^첨부\/브라우저\/화면-.*\.png$/);
      expect(fs.readFileSync(path.join(room.folder, shot)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      await p.waitForSelector(`#m-${reply.id} [data-file="${shot}"]`);
      await expect(p.locator(`#m-${reply.id} .chip b`)).toHaveText(path.basename(shot));
      expect(processes().some((line) => line.includes('--headless=new'))).toBe(true);
    });

    await test.step('직접 열기와 링크 이동에서 연결 실패 원인을 돌려준다', async () => {
      const open = await send(`open ${unavailable}`);
      expect(open.body).toContain('open 실패: net::ERR_CONNECTION_REFUSED');
      const click = await send(`open ${local}/broken-link\nclick 1`);
      expect(click.body).toContain('click 실패: net::ERR_CONNECTION_REFUSED');
    });

    await test.step('이동 확인이 있어도 새 주소를 연다', async () => {
      const reply = await send(`open ${local}/beforeunload\nclick 1\nopen ${local}/after-unload`);
      expect(reply.body).toContain('open 됨, click 됨, open 됨');
      expect((await look()).url).toBe(local + '/after-unload');
    });

    await test.step('다른 명령 실행 중에도 상태를 읽는다', async () => {
      const result = await p.evaluate(`(async () => {
        const invoke = window.__TAURI__.core.invoke;
        let finished = false;
        const waiting = invoke('browser_do', { roomId: ${JSON.stringify(room.id)}, step: 'wait 3' })
          .then((result) => { finished = true; return result; });
        await new Promise((resolve) => setTimeout(resolve, 100));
        const status = await invoke('browser_status');
        const finishedAtStatus = finished;
        return { status, finishedAtStatus, waiting: await waiting };
      })()`);
      expect(result).toMatchObject({ status: { on: true, running: true }, finishedAtStatus: false, waiting: { ok: true } });
    });

    await test.step('외부 링크와 팝업을 차단하고 명시적인 요청만 승인한다', async () => {
      const link = await send('click 3');
      expect(link.body).toContain('허용되지 않은 주소로 넘어가려 했다: ' + host);
      const popup = await send(`open ${local}/\nclick 4`);
      expect(popup.body).toContain('팝업 차단');
      expect(requests).not.toContain('/via-link');
      expect(requests).not.toContain('/via-popup');

      const ask = async (route) => {
        const reply = await send(`open ${external}/${route}`);
        expect(reply.body).toContain('사용자 확인이 필요합니다.');
        await p.waitForSelector(browse);
        expect(requests).not.toContain('/' + route);
      };
      await ask('once');
      await p.click(browse + ' [data-approve]');
      await expect.poll(() => requests).toContain('/once');
      await p.waitForFunction(`!document.querySelector('${browse}') && !document.querySelector('#working')`);
      await ask('remember');
      await p.click(browse + ' [data-remember]');
      await expect.poll(() => requests).toContain('/remember');
      await p.waitForFunction(`!document.querySelector('${browse}') && !document.querySelector('#working')`);
      expect((await send(`open ${external}/allowed`)).body).toContain('open 됨');
      expect(requests).toContain('/allowed');

      await settings(p, 'allow');
      const row = `[data-allow-room="${room.id}"] [data-allow="site:${host}"]`;
      await p.waitForSelector(row);
      await expect(p.locator(row + ' span')).toHaveText('사이트: ' + host);
      await p.click(row + ' button');
      await p.waitForFunction(`!document.querySelector(${JSON.stringify(row)})`);
      await p.click('#settings-close');
      await ask('revoked');
      await p.click(browse + ' [data-later]');
      await p.waitForSelector(browse + '[data-status="later"]');
      await p.click(browse + ' [data-dismiss]');
    });

    await test.step('방 삭제가 열려 있던 탭의 연결을 끊는다', async () => {
      expect((await send(`open ${local}/tracked`)).body).toContain('open 됨');
      expect((await look()).url).toBe(local + '/tracked');
      await expect.poll(() => streams).toBe(1);
      await p.click('#room-delete');
      await p.click('#delete-confirm');
      await p.waitForFunction(`!document.querySelector('[data-room="${room.id}"]')`);
      await expect.poll(() => streams).toBe(0);
    });

    await test.step('확인 후 로그인 정보를 삭제하고, 다시 띄운 Chrome을 앱 종료로 정리한다', async () => {
      await settings(p);
      expect(fs.existsSync(profile)).toBe(true);
      await p.click('#settings-browser-clear');
      await expect(p.locator('#settings-browser-confirm[open] #settings-browser-confirm-effect'))
        .toHaveText('삭제하면 다시 로그인해야 합니다.');
      await checkNarrowButtons(p, '#settings-browser-confirm', [['.actions button:first-child', 96, 46], ['.actions .primary', 96, 46]]);
      expect(fs.existsSync(profile)).toBe(true);
      await p.click('#settings-browser-confirm .primary');
      await expect(p.locator('#settings-browser-line')).toHaveText('로그인 정보를 삭제했습니다.');
      expect(fs.existsSync(profile)).toBe(false);
      await expect.poll(processes).toEqual([]);

      await p.click('#settings-browser-open');
      await expect(p.locator('#settings-browser-line')).toHaveText('열었습니다.');
      expect(processes().length).toBeGreaterThan(0);
      await restore();
      expect(Object.fromEntries(await p.evaluate('Object.entries(localStorage)'))).toEqual(Object.fromEntries(saved));
      await restorePaneState(p);
      await p.evaluate("(setTimeout(() => window.__TAURI__.core.invoke('quit'), 50), true)");
      await expect.poll(processes, { timeout: 10000 }).toEqual([]);
      exited = true;
      console.log('앱 종료 후 시험 프로필 Chrome 프로세스 0개');
    });
  } finally {
    server.close();
    server.closeAllConnections();
    if (!exited) {
      await inv(p, 'browser_set', { on: false }).catch(() => {});
      if (saved) await restore();
    }
  }
});

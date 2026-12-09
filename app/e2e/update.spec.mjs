import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { test, expect, DATA, createRoom, inv, keep } from './fixtures.mjs';

const origin = 'http://127.0.0.1:8765';
const artifact = '/Agent-Office-mac.app.tar.gz';
const bin = new URL('../src-tauri/target/debug/agents-office', import.meta.url);
const checksum = () => createHash('sha256').update(fs.readFileSync(bin)).digest('hex');
const opened = DATA + '/opened.txt';
const manual = 'https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg';
const { plugins } = createRequire(import.meta.url)('../src-tauri/tauri.conf.json');
const publicKey = Buffer.from(plugins.updater.pubkey, 'base64').toString().split('\n')[1];
// 공개 키 ID는 맞추고 서명 바이트를 비워 검증에서 거절되게 한다.
const keyId = Buffer.from(publicKey, 'base64').subarray(2, 10);
const invalid = Buffer.concat([Buffer.from('ED'), keyId, Buffer.alloc(64)]).toString('base64');
const signature = Buffer.from(
  `untrusted comment: test signature\n${invalid}\ntrusted comment: version:99.0.0\n${Buffer.alloc(64).toString('base64')}\n`,
).toString('base64');

let version = '99.0.0';
let download;
let downloads = 0;
const server = createServer((req, res) => {
  if (req.url === '/latest.json') {
    const release = { url: origin + artifact, signature };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ version, platforms: { 'darwin-aarch64': release, 'darwin-x86_64': release } }));
  } else if (req.url === artifact) {
    downloads++;
    download = res;
    // 진행률을 확인할 때까지 마지막 절반은 보내지 않는다.
    res.writeHead(200, { 'Content-Length': 8 });
    res.write('fake');
  } else {
    res.writeHead(404).end();
  }
});

const listen = () => new Promise((resolve, reject) => {
  const onError = (error) => reject(error);
  server.once('error', onError);
  server.listen(new URL(origin).port, '127.0.0.1', () => {
    server.off('error', onError);
    resolve();
  });
});
const close = () => new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections();
});
const status = '#update-line [role="status"]';
const waitStatus = (p, value) => p.waitForFunction(
  `document.querySelector('${status}')?.textContent === ${JSON.stringify(value)}`,
);

test.describe.configure({ mode: 'serial' });
test.beforeAll(listen);
test.afterAll(close);

test('앱을 띄우면 자동으로 새 버전을 알린다', async ({ tauriPage: p }) => {
  await waitStatus(p, '새 버전 v99.0.0');
  await p.waitForSelector('#update-run');
});

test('받는 중을 표시하고 서명이 틀린 파일을 거절한다', async ({ tauriPage: p }) => {
  const before = checksum();
  await p.click('#update-run');
  await waitStatus(p, '받는 중 50%');
  expect(downloads).toBe(1);
  download.end('file');
  await waitStatus(p, '업데이트하지 못했습니다.');
  await p.waitForSelector('#update-retry');
  await p.waitForSelector('#update-manual');
  expect(checksum()).toBe(before);
});

test('직접 받기를 누르면 맥 설치 파일 주소를 연다', async ({ tauriPage: p }) => {
  const contents = () => fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '';
  const before = contents();
  await p.click('#update-manual');
  await expect.poll(() => contents().slice(before.length)).toBe(manual + '\n');
});

test('최신 버전 안내는 잠시 뒤 사라진다', async ({ tauriPage: p }) => {
  version = '0.0.1';
  await p.click('#version');
  await waitStatus(p, '최신 버전입니다.');
  await p.waitForFunction("!document.querySelector('#update-line')", 7000);
});

test('서버에 연결할 수 없으면 다시 확인할 수 있다', async ({ tauriPage: p }) => {
  await close();
  await p.click('#version');
  await waitStatus(p, '확인하지 못했습니다.');
  await p.waitForSelector('#update-retry');
});

test('업데이트를 취소하면 실행 중인 터미널을 유지한다', async ({ tauriPage: p }) => {
  version = '99.0.0';
  await listen();
  await p.click('#version');
  await waitStatus(p, '새 버전 v99.0.0');

  const topic = `update-test-${Date.now()}`;
  await createRoom(p, topic);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  try {
    await p.click('#pane-term');
    await p.click('#term-new');
    await p.waitForSelector('#term-tabs [data-running="true"]');
    const before = await inv(p, 'term_list', { roomId: room.id });
    expect(before.ok.map((t) => t.running)).toEqual([true]);
    // 방을 만든 뒤에 시작되는 모델 목록 조회가 끝나기를 기다린다.
    await expect.poll(() => inv(p, 'update_blockers')).toEqual({ ok: { terms: 1, working: false } });
    await p.click('#settings');
    await p.click('#settings-tab-update');
    await p.click('#settings-update-run');
    await expect(p.locator('#update-ask #update-ask-effect')).toHaveText('실행 중인 터미널 1개가 종료됩니다.');
    await p.click('#update-ask-cancel');
    await p.waitForFunction("!document.querySelector('#update-ask')");
    await p.waitForSelector('#settings-update-run');
    await p.click('#settings-close');
    expect(await inv(p, 'term_list', { roomId: room.id })).toEqual(before);
    expect(downloads).toBe(1);
    await p.click('#term-close');
    await p.waitForFunction("!document.querySelector('#term-tabs [data-term-tab]')");
  } finally {
    await inv(p, 'term_close_room', { roomId: room.id });
    expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ ok: null });
    fs.rmdirSync(room.folder);
  }
});

test('설정에서 자동 확인 방식을 저장하고 안 함에서도 직접 확인할 수 있다', async ({ tauriPage: p }) => {
  const restore = await keep(p, 'office.update.auto');
  const before = await p.evaluate("document.querySelector('#version').textContent");
  const select = (value) => p.evaluate(`(() => {
    const el = document.querySelector('#settings-update-auto');
    el.value = '${value}';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const key = () => p.evaluate("localStorage.getItem('office.update.auto')");
  const open = async () => {
    await p.click('#settings');
    await p.click('#settings-tab-update');
  };
  try {
    await open();
    await expect(p.locator('#settings-version')).toHaveText(before);
    await select('start');
    expect(await key()).toBe('start');
    await select('off');
    expect(await key()).toBe('off');
    await p.click('#settings-close');
    await open();
    expect(await p.inputValue('#settings-update-auto')).toBe('off');
    version = '0.0.1';
    await p.click('#settings-update-check');
    await p.waitForFunction(`document.querySelector('#settings-update-line [role="status"]')?.textContent === '최신 버전입니다.'`);
    await p.click('#settings-close');
    await p.click('#version');
    await waitStatus(p, '최신 버전입니다.');
    await open();
    await select('always');
    expect(await key()).toBeNull();
  } finally {
    if (await p.count('#settings-sheet')) await p.click('#settings-close');
    await restore();
  }
});

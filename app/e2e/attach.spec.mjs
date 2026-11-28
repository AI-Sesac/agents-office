import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 파일 넣기: 끌어다 놓기, @로 고르기, 붙여넣기, 빼기, 그리고 붙인 이미지를 AI가 실제로 보는지.
// 끌어다 놓기는 운영체제가 보내는 신호를 흉내 낸다. 실제 포인터로 끄는 것은 e2e/drag.sh가 본다.
// 마지막 세 시험은 실제 AI를 한 번씩 부른다.

/** 단색 PNG 한 장. */
function png(r, g, b, size = 64) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, Buffer.from([r, g, b]))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'office-attach-'));
const RED = path.join(outside, '빨간 그림.png');
const NOTE = path.join(outside, '메모.txt');
fs.writeFileSync(RED, png(220, 20, 20));
fs.writeFileSync(NOTE, '가게 문은 9시에 엽니다.');

const emit = (p, name, payload) => p.evaluate(`window.__TAURI__.event.emit(${JSON.stringify(name)}, ${JSON.stringify(payload)}).then(() => true)`);
const drop = async (p, paths) => {
  await emit(p, 'tauri://drag-enter', { paths, position: { x: 600, y: 400 } });
  await emit(p, 'tauri://drag-drop', { paths, position: { x: 600, y: 400 } });
};
const chips = (p) => p.allTextContents('#chips .chip b');
const nfc = (list) => list.map((s) => s.normalize('NFC'));
let room;

test('끌고 들어오면 대화 영역이 놓는 곳이 되고, 놓으면 칩이 붙는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="gemini"][data-status="ok"]', 30000);
  await createRoom(p, '색 묻기', ['claude']);
  room = await makeFast(p, '색 묻기');
  expect(await p.count('#drop')).toBe(0);

  await emit(p, 'tauri://drag-enter', { paths: [RED], position: { x: 600, y: 400 } });
  await expect(p.locator('#drop b')).toHaveText('여기에 놓기');
  await emit(p, 'tauri://drag-leave', {});
  await p.waitForFunction(`!document.querySelector('#drop')`);
  expect(await p.count('#chips')).toBe(0);

  await drop(p, [RED, NOTE]);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 2`);
  expect(await p.count('#drop')).toBe(0);
  expect(nfc(await chips(p))).toEqual(['빨간 그림.png', '메모.txt']);
  // 폴더 밖의 파일은 방의 폴더 안으로 복사된다. 그래야 어느 AI든 읽는다.
  expect(nfc(fs.readdirSync(path.join(room.folder, '첨부'))).sort()).toEqual(['메모.txt', '빨간 그림.png']);
  expect(fs.readFileSync(path.join(room.folder, '첨부', '빨간 그림.png')).equals(fs.readFileSync(RED))).toBe(true);
});

test('같은 파일을 또 놓아도 칩은 하나고, 빼기를 누르면 빠진다', async ({ tauriPage: p }) => {
  await p.evaluate(`(document.querySelector('#chips .chip:nth-child(2) button').click(), true)`);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 1`);
  expect(nfc(await chips(p))).toEqual(['빨간 그림.png']);
  // 이름이 같은 다른 파일은 번호가 붙어 따로 들어간다.
  await drop(p, [NOTE]);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 2`);
  expect(nfc(await chips(p))).toEqual(['빨간 그림.png', '메모 2.txt']);
  await p.evaluate(`(document.querySelector('#chips .chip:nth-child(2) button').click(), true)`);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 1`);
});

test('@를 치면 방 폴더의 파일이 뜨고, 고르면 칩이 되고 @글자는 지워진다', async ({ tauriPage: p }) => {
  fs.writeFileSync(path.join(room.folder, '영업시간.txt'), '평일 9시~18시');
  fs.writeFileSync(path.join(room.folder, '영업 안내.md'), '# 안내');
  expect(await p.count('#at-list')).toBe(0);
  await setText(p, '#msg', '이것 좀 봐 @영');
  await p.waitForFunction(`document.querySelectorAll('#at-list li').length === 2`);
  expect(nfc(await p.allTextContents('#at-list li'))).toEqual(['영업 안내.md', '영업시간.txt']);
  await setText(p, '#msg', '이것 좀 봐 @영업시');
  await p.waitForFunction(`document.querySelectorAll('#at-list li').length === 1`);
  await p.evaluate(`(document.querySelector('#at-list li').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), true)`);
  await p.waitForFunction(`!document.querySelector('#at-list')`);
  expect(await p.inputValue('#msg')).toBe('이것 좀 봐 ');
  expect(nfc(await chips(p))).toEqual(['빨간 그림.png', '영업시간.txt']);
  // 폴더 안의 파일은 복사하지 않는다.
  expect(nfc(fs.readdirSync(path.join(room.folder, '첨부'))).sort()).toEqual(['메모 2.txt', '메모.txt', '빨간 그림.png']);
  await p.evaluate(`(document.querySelector('#chips .chip:nth-child(2) button').click(), true)`);
  await setText(p, '#msg', '');
});

test('이미지를 붙여넣으면 파일로 만들어 칩으로 붙인다', async ({ tauriPage: p }) => {
  const bytes = [...png(20, 20, 220, 8)];
  await p.evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})], '파란 점.png', { type: 'image/png' })); document.querySelector('#msg').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 2`);
  expect(nfc(await chips(p))).toEqual(['빨간 그림.png', '파란 점.png']);
  expect(fs.readFileSync(path.join(room.folder, '첨부', '파란 점.png')).equals(png(20, 20, 220, 8))).toBe(true);
  await p.evaluate(`(document.querySelector('#chips .chip:nth-child(2) button').click(), true)`);
  await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 1`);
});

/** 붙인 것과 함께 보내고, 답이 끝나면 마지막 AI의 말을 돌려준다. */
async function ask(p, roomId, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 180000);
  expect(await p.count('#problem')).toBe(0);
  return (await inv(p, 'message_list', { roomId })).ok;
}
const COLOR = /빨|붉|적색|red/i;

test('클로드: 놓은 이미지를 보고 무슨 색인지 맞게 답한다', async ({ tauriPage: p }) => {
  test.setTimeout(240000);
  const list = await ask(p, room.id, '이게 무슨 색이야? 색 이름만 짧게 답해.');
  const mine = list.filter((m) => m.author === 'user').at(-1);
  expect(mine.attachments.map((s) => s.normalize('NFC'))).toEqual(['첨부/빨간 그림.png']);
  expect(list.at(-1).body).toMatch(COLOR);
  // 보낸 말풍선에 붙인 파일이 보이고, 입력창은 비워진다.
  expect(nfc(await p.allTextContents('#log .mine .chip b'))).toEqual(['빨간 그림.png']);
  expect(await p.count('#chips')).toBe(0);
});

for (const [ai, name] of [['codex', '코덱스'], ['gemini', '제미나이']]) {
  test(`${name}: 놓은 이미지를 보고 무슨 색인지 맞게 답한다`, async ({ tauriPage: p }) => {
    test.setTimeout(240000);
    await createRoom(p, `${name} 색 묻기`, [ai]);
    const r = await makeFast(p, `${name} 색 묻기`);
    // 방을 바꿔도 앞 방에서 놓았던 파일이 딸려 오지 않는다.
    expect(await p.count('#chips')).toBe(0);
    await drop(p, [RED]);
    await p.waitForFunction(`document.querySelectorAll('#chips .chip').length === 1`);
    const list = await ask(p, r.id, '이게 무슨 색이야? 색 이름만 짧게 답해.');
    expect(list.at(-1).ai).toBe(ai);
    expect(list.at(-1).body).toMatch(COLOR);
  });
}

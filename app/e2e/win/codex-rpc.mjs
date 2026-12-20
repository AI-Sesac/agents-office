// 구독 사용. launch.ps1로 띄운 새 시험 앱에만 연결한다. -Chat은 쓰지 않는다.
import assert from 'node:assert/strict';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { checkCodex } from '../codex-rpc.mjs';

const [data, endpoint = 'http://127.0.0.1:19226'] = process.argv.slice(2);
assert.ok(path.win32.isAbsolute(data));
const browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 });
try {
  const find = () => browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('tauri.localhost'));
  for (let i = 0; !find() && i < 40; i++) await wait(250);
  const page = find();
  assert.ok(page);
  const invoke = (cmd, args) => page.evaluate(([c, a]) => window.__TAURI__.core.invoke(c, a), [cmd, args]);
  assert.equal(await invoke('base_folder_default'), path.join(path.resolve(data), 'rooms'));
  await checkCodex({
    evaluate: script => page.evaluate(script),
    click: selector => page.click(selector),
    waitForSelector: (selector, timeout) => page.waitForSelector(selector, { timeout }),
    waitForFunction: (script, timeout) => page.waitForFunction(script, null, { timeout }),
  }, data, {
    inv: async (_, cmd, args) => ({ ok: await invoke(cmd, args) }),
    setText: (_, selector, text) => page.fill(selector, text),
    aiReady: () => page.waitForSelector('.sheet [data-ai]:checked', { state: 'attached' }),
    async makeFast(_, topic) {
      const room = (await invoke('room_list')).find(r => r.topic === topic);
      const all = value => Object.fromEntries(Object.keys(room.roles).map(r => [r, value]));
      await invoke('room_team_set', { roomId: room.id, ais: room.ais, roles: room.roles, models: all('gpt-6-luna'), levels: all('low') });
      return room;
    },
  });
  console.log('passed');
} finally {
  await browser.close();
}

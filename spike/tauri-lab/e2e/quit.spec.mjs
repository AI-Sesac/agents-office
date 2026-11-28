import { test, expect, inv } from './fixtures.mjs';
test('오래 도는 작업을 시작해 둔다', async ({ tauriPage: p }) => {
  await p.evaluate(`(window.__q = window.__lab.invoke('run_cli', ${JSON.stringify({ runId: 'q', cmd: 'sh', args: ['-c', 'sleep 31338 & sleep 31338; wait'], prompt: '' })}).catch(() => null), true)`);
  await new Promise((r) => setTimeout(r, 700));
  expect(await inv(p, 'run_cli', { runId: 'pg', cmd: 'pgrep', args: ['-f', 'sleep 31338'], prompt: '' })).toEqual({ ok: 0 });
  // 정상 종료 요청. 응답을 기다리지 않는다(앱이 꺼진다).
  p.evaluate(`window.__lab.invoke('quit')`).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
});

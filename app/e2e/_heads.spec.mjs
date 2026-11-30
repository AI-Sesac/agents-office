import { test, createRoom } from './fixtures.mjs';
test('shot', async ({ tauriPage: p }) => {
  for (const ai of ['claude', 'codex', 'gemini']) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 30000);
  await createRoom(p, '둥근 머리', ['claude', 'codex', 'gemini']);
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await new Promise((r) => setTimeout(r, 1000));
  await p.screenshot({ path: 'e2e/_h0.png' });
  await p.click('#office-mini');
  await p.waitForSelector('#office[data-ready]', 30000);
  await p.evaluate(`(() => { const c = document.querySelector('#office canvas'); const b = c.getBoundingClientRect(); const x = b.left + b.width * 0.62, y = b.top + b.height * 0.42; for (let i = 0; i < 10; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: x, clientY: y, bubbles: true, cancelable: true })); return true; })()`);
  await new Promise((r) => setTimeout(r, 1200));
  await p.screenshot({ path: 'e2e/_h2.png' });
  await p.click('#view-chat');
});

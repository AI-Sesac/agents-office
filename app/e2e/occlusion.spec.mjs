import { setTimeout } from 'node:timers/promises';
import { test, expect, createRoom, inv } from './fixtures.mjs';

test('창이 가려져도 프레임과 타이머가 돌고 오피스가 준비된다', async ({ tauriPage: p }) => {
  test.skip(process.platform !== 'darwin', 'macOS WebKit의 창 가림을 확인한다');
  await createRoom(p, '화면 밖 오피스', ['claude']);
  await p.click('#office-fold');
  expect(await p.count('#office-mini')).toBe(0);

  const windowCall = (call) => p.evaluate(`(() => {
    const { getCurrentWindow, PhysicalPosition } = window.__TAURI__.window;
    return getCurrentWindow().${call}.then((result) => result ?? true);
  })()`);
  const original = await windowCall('outerPosition()');
  const decorated = await windowCall('isDecorated()');
  const width = (await windowCall('outerSize()')).width;
  const monitors = await p.evaluate('window.__TAURI__.window.availableMonitors()');
  const left = Math.min(...monitors.map((monitor) => monitor.position.x));
  const move = (x, y) => windowCall(`setPosition(new PhysicalPosition(${x}, ${y}))`);

  try {
    // AppKit keeps part of a titled window on screen.
    await windowCall('setDecorations(false)');
    await move(left - width - 100, original.y);
    expect((await windowCall('outerPosition()')).x + width).toBeLessThan(left);
    expect(await windowCall('isVisible()')).toBe(true);
    await expect.poll(() => inv(p, 'e2e_window', { action: 'occluded' }), { timeout: 3000 }).toEqual({ ok: true });
    await p.evaluate(`(() => {
      const sample = window.occlusionSample = { frames: 0, timer: false };
      const deadline = performance.now() + 1000;
      requestAnimationFrame(() => {
        if (performance.now() <= deadline) sample.frames++;
        requestAnimationFrame(() => {
          if (performance.now() <= deadline) sample.frames++;
        });
      });
      window.setTimeout(() => { sample.timer = performance.now() <= deadline; }, 50);
      document.querySelector('#office-fold').click();
      return true;
    })()`);
    await setTimeout(1000);
    const result = await p.evaluate(`({
      ...window.occlusionSample,
      ready: !!document.querySelector('#office-mini[data-ready]'),
      visibility: document.visibilityState
    })`);
    expect(result).toMatchObject({ frames: 2, timer: true, ready: true });
  } finally {
    await windowCall(`setDecorations(${decorated})`);
    await move(original.x, original.y);
  }
});

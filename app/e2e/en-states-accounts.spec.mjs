import { test, expect, keepMyAisExpanded } from './fixtures.mjs';
import { checkStateSizes } from './en-check.mjs';

test('영어 AI 연결 상태와 빈 화면', async ({ tauriPage: p }) => {
  const restoreAis = await keepMyAisExpanded(p);
  const rows = [
    ['claude', 'missing', 'Not installed', 'install'],
    ['codex', 'login', 'Login required', 'login'],
    ['gemini', 'verify', 'Verification required', 'verify'],
  ];
  try {
    await checkStateSizes(p, async (shot) => {
      await p.waitForSelector('#empty-tour');
      for (const [ai, status, label] of rows) {
        await expect(p.locator(`#my-ais [data-ai="${ai}"][data-status="${status}"] .status`)).toHaveText(label);
      }
      await shot('empty');
      await p.click('#ai-manage');
      for (const [ai, status, label, action] of rows) {
        await expect(p.locator(`#ai-setup [data-ai="${ai}"][data-status="${status}"] .status`)).toHaveText(label);
        await p.waitForSelector(`#ai-setup [data-${action}="${ai}"]`);
      }
      await shot('ai-setup');
      await p.click('#ai-close');
      await p.click('#side-rail');
      for (const [ai, status, label] of rows) {
        const row = `#rail-ais [data-ai="${ai}"][data-status="${status}"]`;
        expect(await p.getAttribute(row, 'aria-label')).toContain(label);
      }
      await shot('ai-status');
      await p.click('#side-rail');
      await p.click('#settings');
      await p.click('#settings-tab-allow');
      await p.waitForSelector('#allow-empty');
      await shot('permissions-empty');
      await p.click('#settings-close');
    });
  } finally {
    await restoreAis();
  }
});

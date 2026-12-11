import { test, expect } from './fixtures.mjs';
import { checkStateSizes } from './en-check.mjs';
import { updateFeed } from './update-feed.mjs';

const { listen, close, finish } = updateFeed();
test.beforeAll(listen);
test.afterAll(close);

test('영어 업데이트 알림, 진행률, 실패', async ({ tauriPage: p }) => {
  await checkStateSizes(p, async (shot) => {
    await p.click('#version');
    await expect(p.locator('#update-line [role=status]')).toHaveText('New version v99.0.0');
    await p.waitForSelector('#update-run');
    await shot('update-available');
    await p.click('#update-run');
    await p.waitForFunction("document.querySelector('#update-line [role=status]')?.textContent.includes('50%')");
    await shot('update-downloading');
    finish();
    await expect(p.locator('#update-line [role=status]')).toHaveText('Could not update.');
    await p.waitForSelector('#update-manual');
    await expect(p.locator('#update-retry')).toBeVisible();
    await shot('update-failed');
  });
});

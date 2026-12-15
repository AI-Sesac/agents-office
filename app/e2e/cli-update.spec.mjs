import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, DATA, chooseLanguage, inv, keep, keepMyAisExpanded, keepSize, restoreLanguage, shortcut } from './fixtures.mjs';
import { resize, setTextSize } from './en-check.mjs';

const root = process.env.OFFICE_CLI_UPDATE_E2E_ROOT;
const fake = fileURLToPath(new URL('./fake-cli-update', import.meta.url));
const commands = ['claude', 'codex', 'agy'];

test('AI 관리에서 확인한 가짜 CLI만 요청 순서대로 업데이트한다', async ({ tauriPage: p }) => {
  if (!root?.startsWith('/private/tmp/office-cli-update-e2e.') || DATA !== path.join(root, 'data')) {
    throw new Error('Run this spec via e2e/run.sh cli-update.spec.mjs');
  }
  const marker = (name) => path.join(DATA, name);
  const touch = (name) => fs.writeFileSync(marker(name), '');
  const remove = (name) => fs.rmSync(marker(name), { force: true });
  const calls = () => fs.existsSync(marker('update.calls'))
    ? fs.readFileSync(marker('update.calls'), 'utf8').trim().split('\n') : [];
  const accountChecks = () => fs.readFileSync(marker('account.calls'), 'utf8').trim().split('\n').length;
  const phase = (ai, value) => p.waitForSelector(`[data-cli-version="${ai}"][data-phase="${value}"]`);
  async function clickUpdate(selector) {
    const ready = `${selector}:not(:disabled)`;
    await p.waitForSelector(ready);
    await p.click(ready);
  }
  async function checkCodexButton(name, text) {
    const selector = `[data-cli-update="codex"][aria-label="${name}"]`;
    await p.waitForSelector(selector);
    await expect(p.locator(selector)).toHaveText(text);
    const [width, alignment] = await p.evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      return [Math.round(button.getBoundingClientRect().width), getComputedStyle(button).justifyContent];
    })()`);
    expect(width).toBeGreaterThanOrEqual(112);
    expect(alignment).toBe('center');
  }
  async function proveFake(markers) {
    for (const cmd of commands) {
      expect(await inv(p, 'which', { cmd })).toEqual({ ok: path.join(fake, cmd) });
      expect(await inv(p, 'which', { cmd, resolve: true })).toEqual({ ok: fs.realpathSync(path.join(fake, cmd)) });
      if (markers) expect(fs.existsSync(marker(`${cmd}.checked`))).toBe(true);
    }
  }

  async function reload() {
    await p.evaluate(`(window.cliUpdateReloading = true, setTimeout(() => location.reload(), 10), true)`);
    await delay(250);
    await expect.poll(() => p.evaluate(
      `!window.cliUpdateReloading && !!document.querySelector('#settings')`,
    ).catch(() => false), { timeout: 10000 }).toBe(true);
  }

  await p.waitForSelector('#my-ais');
  const startupKey = 'office.cli-update.startup';
  const restoreStartup = await keep(p, startupKey);
  const restoreAis = await keepMyAisExpanded(p);
  const restoreSize = await keepSize(p);
  try {
    await proveFake(false);
    if (await p.evaluate(`localStorage.getItem('${startupKey}') === 'off'`)) {
      await p.evaluate(`(localStorage.removeItem('${startupKey}'), true)`);
      await reload();
    }
    await shortcut(p, 'Digit0', '0');
    await chooseLanguage(p, 'en');
    await resize(p, 1100, 650);
    await setTextSize(p, 1100, 125);
    await p.click('#side-rail');
    for (const ai of ['claude', 'codex', 'gemini']) {
      await p.waitForSelector(`#rail-ais [data-ai="${ai}"][data-cli-available="true"]`);
    }
    await proveFake(true);
    expect(calls()).toEqual([]);
    touch('agy.old');
    touch('claude.hold');
    touch('claude.fail');
    touch('codex.fail');
    await p.click('#rail-ai-manage');
    await phase('gemini', 'available');
    await p.click('#ai-find');
    await phase('claude', 'available');
    await phase('codex', 'available');
    await phase('gemini', 'manual');
    await p.waitForSelector('[data-cli-update="claude"] svg.lucide-arrow-down-to-line');
    expect(await p.evaluate(`document.querySelector('[data-cli-update-all]').textContent.trim()`)).toBe('Update all');
    await checkCodexButton('Update Codex', 'Update');
    await restoreLanguage(p, 'ko');
    await checkCodexButton('코덱스 업데이트', '업데이트');
    await restoreLanguage(p, 'en');
    await proveFake(true);
    expect(calls()).toEqual([]);
    touch('allow-update');
    await clickUpdate('[data-cli-update-all]');
    await phase('claude', 'running');
    await p.waitForFunction(`document.querySelector('#ai-close').disabled`);
    await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    expect(await p.isDisabled('[data-cli-update="codex"]')).toBe(true);
    await expect.poll(calls).toEqual(['claude']);
    const checksBeforeFocus = accountChecks();
    await p.evaluate(`(() => {
      const now = Date.now;
      try {
        Date.now = () => now() + 16000;
        window.dispatchEvent(new Event('focus'));
      } finally {
        Date.now = now;
      }
      return true;
    })()`);
    await delay(250);
    expect(accountChecks()).toBe(checksBeforeFocus);
    remove('claude.hold');
    await phase('claude', 'failed');
    await phase('codex', 'failed');
    await p.waitForSelector('[data-cli-update="claude"] svg.lucide-refresh-cw');
    await checkCodexButton('Retry Codex update', 'Retry');
    await restoreLanguage(p, 'ko');
    await checkCodexButton('코덱스 업데이트 다시 시도', '다시 시도');
    await restoreLanguage(p, 'en');
    expect(calls()).toEqual(['claude', 'codex']);
    await expect.poll(accountChecks).toBeGreaterThan(checksBeforeFocus);

    remove('claude.fail');
    await proveFake(true);
    await clickUpdate('[data-cli-update="claude"]');
    await phase('claude', 'updated');
    expect(await p.count('#rail-ais [data-ai="claude"][data-cli-available="true"]')).toBe(0);

    remove('codex.fail');
    touch('codex.unchanged');
    await proveFake(true);
    await clickUpdate('[data-cli-update="codex"]');
    await phase('codex', 'unchanged');
    expect(calls()).toEqual(['claude', 'codex', 'claude', 'codex']);

    remove('agy.old');
    await p.waitForFunction(`!document.querySelector('#ai-find').disabled`);
    await p.click('#ai-find');
    await phase('gemini', 'available');
    await phase('claude', 'current');
    await proveFake(true);
    await clickUpdate('[data-cli-update="gemini"]');
    await phase('gemini', 'updated');
    expect(calls()).toEqual(['claude', 'codex', 'claude', 'codex', 'agy']);
    await p.waitForFunction(`!document.querySelector('#ai-close').disabled`);
    await p.click('#ai-close');

    await p.click('#side-rail');
    await p.click('#settings');
    await p.click('#settings-tab-update');
    expect(await p.getAttribute('#settings-cli-update-startup', 'aria-checked')).toBe('true');
    await p.click('#settings-cli-update-startup');
    expect(await p.getAttribute('#settings-cli-update-startup', 'aria-checked')).toBe('false');
    await p.click('#settings-close');
    for (const cmd of commands) remove(`${cmd}.checked`);
    await reload();
    await p.click('#settings');
    await p.click('#settings-tab-update');
    expect(await p.getAttribute('#settings-cli-update-startup', 'aria-checked')).toBe('false');
    await p.click('#settings-close');
    for (const cmd of commands) expect(fs.existsSync(marker(`${cmd}.checked`))).toBe(false);
    await proveFake(false);
    await p.click('#ai-manage');
    await phase('claude', 'current');
    await phase('gemini', 'current');
    await phase('codex', 'available');
    await proveFake(true);
    await p.click('#ai-close');
  } finally {
    remove('allow-update');
    remove('claude.hold');
    await restoreStartup();
    await restoreSize();
    await restoreAis();
  }
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, DATA, inv, createRoom, openRoom, setText, keepMyAisExpanded } from './fixtures.mjs';

const root = process.env.OFFICE_LOGOUT_E2E_ROOT;
const fake = fileURLToPath(new URL('./fake-logout', import.meta.url));
const commands = { claude: 'claude', codex: 'codex', gemini: 'agy' };
const ais = Object.keys(commands);
const mark = (ai, name) => path.join(DATA, `${commands[ai]}.${name}`);
const status = (ai, value) => `#ai-setup [data-ai="${ai}"][data-status="${value}"]`;
const calls = (ai) => fs.existsSync(mark(ai, 'calls')) ? fs.readFileSync(mark(ai, 'calls'), 'utf8').trim().split('\n').length : 0;

async function proveFake(p) {
  if (!root?.startsWith('/private/tmp/office-logout-e2e.') || DATA !== path.join(root, 'data')) {
    throw new Error('Run this spec via e2e/run.sh logout.spec.mjs');
  }
  // Verify the live app's resolver and the fresh marker left by each actual
  // status process. Refuse to click a login or logout control without both.
  for (const ai of ais) {
    const cmd = commands[ai];
    expect(await inv(p, 'which', { cmd })).toEqual({ ok: path.join(fake, cmd) });
    expect(fs.existsSync(mark(ai, 'checked'))).toBe(true);
  }
}

async function ask(p, ai) {
  await proveFake(p);
  await p.click(`[data-logout="${ai}"]`);
  await p.waitForSelector('#logout-dialog');
  expect(await p.evaluate('document.activeElement.id')).toBe('logout-cancel');
}

async function confirm(p) {
  await proveFake(p);
  await p.click('#logout-confirm');
}

test('격리된 계정만 로그아웃하고 다시 로그인할 수 있다', async ({ tauriPage: p }) => {
  test.setTimeout(90000);
  await p.waitForSelector('#my-ais');
  const restoreAis = await keepMyAisExpanded(p);
  try {
    await p.click('#ai-manage');
    for (const ai of ais) await p.waitForSelector(status(ai, 'ok'));
    await proveFake(p);
    await p.click('#ai-close');

    await createRoom(p, '로그아웃 시험 방', ['claude']);
    const before = (await inv(p, 'room_list')).ok.find((room) => room.topic === '로그아웃 시험 방');
    await createRoom(p, '다른 방', ['codex']);
    await openRoom(p, '로그아웃 시험 방');
    fs.writeFileSync(mark('claude', 'hold'), '');
    try {
      await setText(p, '#msg', '남길 대화');
      await p.click('#send');
      await p.waitForSelector('#live');
      await openRoom(p, '다른 방');
      await p.click('#ai-manage');
      expect(await p.isDisabled('[data-logout="claude"]')).toBe(true);
      expect(await p.isDisabled('[data-logout="codex"]')).toBe(false);
      await ask(p, 'codex');
      await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      await p.waitForFunction("document.activeElement.dataset.logout === 'codex'");
      expect(calls('codex')).toBe(0);
      await p.click('#ai-close');
    } finally {
      fs.rmSync(mark('claude', 'hold'), { force: true });
    }
    await openRoom(p, '로그아웃 시험 방');
    await p.waitForFunction("!document.querySelector('#live')", 30000);
    await p.click('#ai-manage');

    fs.writeFileSync(mark('gemini', 'verify'), '');
    await p.click('#ai-find');
    await p.waitForSelector(status('gemini', 'verify'));
    for (const ai of ais) {
      await ask(p, ai);
      if (ai === 'claude') {
        fs.writeFileSync(mark(ai, 'fail'), '');
        await confirm(p);
        await expect(p.locator('#logout-failed')).toHaveText('로그아웃하지 못했습니다. 다시 시도해 주세요.');
        expect(await p.count(status(ai, 'ok'))).toBe(1);
        fs.rmSync(mark(ai, 'fail'));
      }
      if (ai === 'codex') {
        const hold = mark(ai, 'logout-hold');
        fs.writeFileSync(hold, '');
        try {
          await confirm(p);
          await p.waitForSelector('#logout-confirm[aria-disabled="true"]');
          expect(await p.isDisabled('#logout-cancel')).toBe(true);
          for (const shiftKey of [false, true]) {
            expect(await p.evaluate(`(() => {
              const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: ${shiftKey}, bubbles: true, cancelable: true });
              document.activeElement.dispatchEvent(event);
              return event.defaultPrevented && document.activeElement.id === 'logout-confirm';
            })()`)).toBe(true);
          }
          await proveFake(p);
          await p.evaluate("(document.getElementById('logout-confirm').click(), true)");
        } finally {
          fs.rmSync(hold, { force: true });
        }
      } else await confirm(p);
      await p.waitForSelector(status(ai, 'login'));
      expect(await p.count('#logout-dialog')).toBe(0);
      expect(fs.existsSync(mark(ai, 'out'))).toBe(true);
      expect(await p.count(`#my-ais [data-ai="${ai}"][data-used]`)).toBe(0);
      expect(calls(ai)).toBe(ai === 'claude' ? 2 : 1);
      for (const other of ais.filter((item) => item !== ai)) {
        await p.waitForSelector(status(other, other === 'gemini' ? 'verify' : 'ok'));
        expect(fs.existsSync(mark(other, 'out'))).toBe(false);
      }
      await proveFake(p);
      await p.click(`[data-login="${ai}"]`);
      if (ai === 'gemini') {
        await p.waitForSelector('#login-code');
        await setText(p, '#login-code-input', 'good-code');
        await p.click('#login-code-ok');
      }
      await p.waitForSelector(status(ai, 'ok'));
      expect(fs.existsSync(mark(ai, 'out'))).toBe(false);
    }

    await p.click('#ai-close');
    const after = (await inv(p, 'room_list')).ok.find((room) => room.id === before.id);
    expect(after).toMatchObject({ topic: before.topic, ais: before.ais, roles: before.roles });
    await expect(p.locator('#log .mine .bubble')).toHaveText('남길 대화');
  } finally {
    await restoreAis();
  }
});

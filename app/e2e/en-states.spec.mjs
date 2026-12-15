import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, keep, setText, createRoom, makeFast, openRoom, openTour, shortcut } from './fixtures.mjs';
import { checkStateSizes, englishScreen, hasHangul } from './en-check.mjs';

const reveal = (p, selector, block = 'nearest') => p.evaluate(
  `(document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: '${block}' }), true)`,
);

test('제어 탭의 MCP 문제와 훅 승인 경고', async ({ tauriPage: p }) => {
  await checkStateSizes(p, async (shot) => {
    await p.waitForSelector('#settings[data-alert] #settings-alert', 30000);
    await expect(p.locator('#settings-alert')).toHaveAttribute('aria-label', englishScreen ? /Check MCP servers/ : /MCP 서버 확인 필요/);
    await shot('settings-alert');
    await p.click('#settings');
    await p.click('#settings-tab-control');
    await p.waitForSelector('#settings-hooks-codex-note');
    await expect(p.locator('#settings-hooks-codex')).toHaveAttribute('aria-label', englishScreen ? /Approval required/ : /승인 필요/);
    await shot('hooks-approval');
    for (const [ai, marker, action] of [
      ['claude', 'office-test-claude', '[data-mcp-open="claude.ai Office Test"]'],
      ['codex', 'office-test-codex', '[data-mcp-login="office-test-codex"]'],
    ]) {
      const row = `#settings-mcp-${ai} .settings-item[data-alert]:has([data-mcp-name="${marker}"])`;
      await expect(p.locator(`${row} .settings-item-state`)).toHaveText(
        ai === 'claude'
          ? (englishScreen ? '(Connection failed)' : '(연결 실패)')
          : (englishScreen ? '(Login required)' : '(로그인 필요)'),
      );
      if (ai === 'claude') await p.waitForSelector(`${row} .settings-desc`);
      await p.waitForSelector(action);
      const verb = ai === 'claude' ? (englishScreen ? 'Open' : '열기') : (englishScreen ? 'Log in' : '로그인');
      const server = ai === 'claude' ? 'claude.ai Office Test' : marker;
      expect(await p.getAttribute(action, 'aria-label')).toContain(`${verb} (${server}`);
      expect(await p.evaluate(`document.querySelector(${JSON.stringify(action)}).getBoundingClientRect().width`)).toBeGreaterThanOrEqual(127);
      await reveal(p, row, 'start');
      await reveal(p, action);
      await shot(`mcp-${ai}`);
    }
    await p.click('#settings-close');
  });
});

test('확인 카드, 대화 오류, 작업 알림', async ({ tauriPage: p }) => {
  const restoreNotify = await keep(p, 'office.notify');
  const restoreRail = await keep(p, 'office.info.rail');
  const wasRailed = !!await p.count('#info[data-rail]');
  try {
    await p.evaluate("(document.hasFocus = () => false, localStorage.setItem('office.notify', '1'), true)");
    expect(await inv(p, 'e2e_notices')).toEqual({ ok: [] });
    await checkStateSizes(p, async (shot, percent) => {
      const topic = `English states ${percent}`;
      await createRoom(p, topic, ['claude']);
      if (await p.count('#info[data-rail]')) await p.click('#info-side');
      const room = await makeFast(p, topic);
      const files = ['영업팀/10월/회의록.txt', '개발팀/10월/회의록.txt', '보관/지난해/11월/회의록.txt'];
      for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(room.folder, file)), { recursive: true });
        fs.writeFileSync(path.join(room.folder, file), 'notes');
      }
      const alias = '공유/영업팀 회의록.txt';
      fs.mkdirSync(path.join(room.folder, '공유'));
      fs.symlinkSync('../' + files[0], path.join(room.folder, alias));
      for (const [kind, summary, detail] of [
        ['delete', englishScreen ? 'Delete three old meeting notes?' : '이전 회의록 3개를 삭제할까요?', files.join('\n')],
        ['browse', 'Open the reference site?', 'https://example.com/reference'],
        ['install', 'Install the packages?', 'npm install'],
        ['run', 'Run the checks?', 'npm test'],
      ]) {
        expect(await inv(p, 'confirm_add', { confirm: {
          id: crypto.randomUUID(), roomId: room.id, kind, summary, detail, createdAt: new Date().toISOString(),
        } })).toEqual({ ok: null });
      }
      await openTour(p);
      await shortcut(p, 'Escape', 'Escape', false);
      await openRoom(p, topic);
      await expect.poll(() => p.count('#cards .card')).toBe(4);
      const later = englishScreen ? 'Later' : '나중에';
      await expect(p.locator('#cards [data-kind="run"] [data-later]')).toHaveAttribute('aria-label', `${later} (Run the checks?)`);
      await expect(p.locator('#cards [data-kind="install"] [data-later]')).toHaveAttribute('aria-label', `${later} (Install the packages?)`);
      const card = '#cards [data-kind="delete"]';
      await expect(p.locator(`${card} [data-delete-affected]`)).toHaveText(/1/);
      expect(await p.allTextContents(`${card} .files li`)).toEqual([files[0], files[1], '11월/회의록.txt']);
      await p.waitForSelector('#cards [data-kind="run"] [data-remember]');
      if (englishScreen) expect.soft(await p.evaluate(`(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('#cards [data-kind="run"] [data-remember]'));
        return range.getClientRects().length;
      })()`), 'Always allow npm fits on one line').toBe(1);
      await p.evaluate("(document.querySelector('#cards [data-kind=browse] details').open = true, true)");
      await reveal(p, '#cards [data-kind="delete"]', 'start');
      await shot('cards-delete-browse');
      await expect(p.locator(`${card} [data-file-details]`)).toHaveAttribute('aria-label',
        englishScreen ? 'View details (Delete three old meeting notes?)' : '상세 보기 (이전 회의록 3개를 삭제할까요?)');
      await p.click(`${card} [data-file-details]`);
      await p.waitForSelector('#file-details-close');
      expect(await p.allTextContents('#file-details ul:first-of-type li')).toEqual(files.map(file => `${room.folder}/${file}`));
      expect(await p.allTextContents('#file-details-affected li')).toEqual([alias]);
      expect(await p.count('#file-details [data-approve]')).toBe(0);
      await shot('cards-delete-details');
      if (percent === 100) await p.click('#file-details-close');
      else await p.evaluate(`(document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
      await expect.poll(() => p.count('#file-details')).toBe(0);
      await expect(p.locator(card)).toHaveAttribute('data-status', 'pending');
      // 미리 본 뒤에 연결이 생기면 원본은 남고 바뀐 수로 다시 묻는다.
      fs.symlinkSync(files[1], path.join(room.folder, '추가 연결'));
      await p.click(`${card} [data-approve]`);
      await p.waitForSelector(`${card} [data-delete-changed]`);
      await expect(p.locator(`${card} [data-delete-affected]`)).toHaveText(/2/);
      expect(files.every(file => fs.existsSync(path.join(room.folder, file)))).toBe(true);
      const review = [];
      await expect.poll(async () => {
        review.push(...(await inv(p, 'e2e_notices')).ok);
        return review.length;
      }).toBe(1);
      expect(review[0]).toMatchObject({ roomId: room.id, body: englishScreen ? 'Confirmation required.' : '확인이 필요합니다.' });
      await reveal(p, '#cards [data-kind="run"]', 'end');
      await shot('cards-install-remember');

      await setText(p, '#msg', '끊겨');
      await p.click('#send');
      await p.waitForSelector('#problem[data-problem="server"]', 30000);
      await shot('chat-error');
      const notices = [];
      await expect.poll(async () => {
        notices.push(...(await inv(p, 'e2e_notices')).ok);
        return notices.length;
      }).toBe(1);
      expect(notices[0]).toMatchObject({ title: topic, roomId: room.id });
      expect(notices[0].body).toBeTruthy();
      if (englishScreen) expect(hasHangul(notices[0].title) || hasHangul(notices[0].body), JSON.stringify(notices[0])).toBe(false);
    });
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    if (!!await p.count('#info[data-rail]') !== wasRailed && await p.count('#info-side')) await p.click('#info-side');
    await restoreRail();
    await p.evaluate('(delete document.hasFocus, true)');
    await restoreNotify();
  }
});

import { test, expect, inv } from './fixtures.mjs';

// CLI를 따로 설치하지 않은 사람처럼 띄운다(e2e/all.sh): PATH는 /usr/bin:/bin뿐이고 로그인 셸에도 묻지 않는다.
// 공식 데스크톱 앱(Claude, ChatGPT, Gemini) 안에 든 CLI를 찾아야 한다. 세 공식 앱이 깔려 있어야 통과한다.
test('공식 앱만 깔려 있어도 그 안의 AI를 찾는다', async ({ tauriPage: p }) => {
  const where = {};
  for (const cmd of ['claude', 'codex', 'agy']) where[cmd] = (await inv(p, 'which', { cmd })).ok;
  console.log('찾은 자리:', JSON.stringify(where));
  expect(where.claude).toContain('/Library/Application Support/Claude/claude-code/');
  expect(where.codex).toBe('/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex');
  expect(where.agy).toBe('/Applications/Gemini.app/Contents/Helpers/agy');
  // 찾은 것이 실제로 돈다.
  for (const [cmd, args] of [['claude', ['--version']], ['codex', ['--version']], ['agy', ['--version']]]) {
    expect(await inv(p, 'run_cli', { runId: `v-${cmd}`, cmd, args, prompt: '' })).toEqual({ ok: 0 });
  }
});

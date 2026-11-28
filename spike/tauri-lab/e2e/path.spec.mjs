import { test, expect, inv } from './fixtures.mjs';
// LAB_EXPECT=missing: PATH 보정을 끈 최소 환경. LAB_EXPECT=found: 보정을 켠 최소 환경.
test('아이콘으로 띄운 것과 같은 최소 PATH에서 CLI를 찾는다', async ({ tauriPage: p }) => {
  const path = (await inv(p, 'env_path')).ok;
  const where = (await inv(p, 'which', { cmd: 'claude' })).ok;
  console.log(`PATH 항목 ${path.split(':').length}개, claude=${where}`);
  if (process.env.LAB_EXPECT === 'missing') { expect(where).toBeNull(); return; }
  expect(where).toBeTruthy();
  if (process.env.LAB_REAL) {
    const r = await inv(p, 'run_cli', { runId: 'real', cmd: 'claude', args: ['-p', '--output-format', 'stream-json', '--verbose'], prompt: '한 단어로 OK 라고만 답해' });
    expect(r).toEqual({ ok: 0 });
    const last = await p.evaluate(`window.__lab.lines.real.map(x => { try { return JSON.parse(x.line) } catch { return {} } }).filter(j => j.type === 'result')[0]`);
    console.log('claude 결과:', JSON.stringify({ subtype: last.subtype, result: last.result }));
    expect(last.result).toContain('OK');
  }
});

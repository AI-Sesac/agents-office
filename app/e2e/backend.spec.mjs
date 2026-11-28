import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, inv, lines, start, tap } from './fixtures.mjs';

// 뒤쪽 창구(AI 실행, 취소, 파일 목록). spike/tauri-lab에서 확인한 것을 그대로 지킨다.

const TRICKY = '첫째 줄 "따옴표" \'x\'\n둘째 줄 🙂 $HOME `ls` 공백   여러개';

test('프롬프트가 손실 없이 전달된다', async ({ tauriPage: p }) => {
  expect(await inv(p, 'run_cli', { runId: 'fid', cmd: 'cat', args: [], prompt: TRICKY })).toEqual({ ok: 0 });
  expect((await lines(p, 'fid')).join('\n')).toBe(TRICKY);
});

test('두 개를 동시에 돌리면 출력이 섞이지 않고 번갈아 온다', async ({ tauriPage: p }) => {
  const sh = (tag) => ({ cmd: 'sh', args: ['-c', `for i in 1 2 3 4 5; do echo ${tag}$i; sleep 0.2; done`], prompt: '' });
  await start(p, '__ca', 'run_cli', { runId: 'ca', ...sh('A') });
  await start(p, '__cb', 'run_cli', { runId: 'cb', ...sh('B') });
  expect(await p.evaluate('Promise.all([window.__ca, window.__cb])')).toEqual([{ ok: 0 }, { ok: 0 }]);
  expect(await lines(p, 'ca')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
  expect(await lines(p, 'cb')).toEqual(['B1', 'B2', 'B3', 'B4', 'B5']);
  const overlap = await p.evaluate(`window.__lines.ca[4].t > window.__lines.cb[0].t && window.__lines.cb[4].t > window.__lines.ca[0].t`);
  expect(overlap).toBe(true);
});

test('취소하면 자식 프로세스까지 끝난다', async ({ tauriPage: p }) => {
  await start(p, '__k', 'run_cli', { runId: 'kill', cmd: 'sh', args: ['-c', 'sleep 31337 & sleep 31337; wait'], prompt: '' });
  await new Promise((r) => setTimeout(r, 700));
  expect(await inv(p, 'run_cli', { runId: 'pg0', cmd: 'pgrep', args: ['-f', '^sleep 31337$'], prompt: '' })).toEqual({ ok: 0 });
  expect(await inv(p, 'cancel', { runId: 'kill' })).toEqual({ ok: true });
  expect(await p.evaluate('window.__k')).toEqual({ err: 'cancelled' });
  await new Promise((r) => setTimeout(r, 300));
  expect((await inv(p, 'run_cli', { runId: 'pg1', cmd: 'pgrep', args: ['-f', '^sleep 31337$'], prompt: '' })).err).toMatch(/^exit:1/);
});

test('자식이 다른 프로세스 그룹으로 떠도 취소하면 끝난다', async ({ tauriPage: p }) => {
  // codex가 도구 명령을 띄우는 방식을 흉내 낸다: 자식이 setpgrp로 그룹을 옮긴다.
  const script = `perl -e 'setpgrp(0,0); exec("sleep","31340")' & wait`;
  await start(p, '__g', 'run_cli', { runId: 'grp', cmd: 'sh', args: ['-c', script], prompt: '' });
  await new Promise((r) => setTimeout(r, 800));
  expect(await inv(p, 'run_cli', { runId: 'pg2', cmd: 'pgrep', args: ['-f', '^sleep 31340$'], prompt: '' })).toEqual({ ok: 0 });
  expect(await inv(p, 'cancel', { runId: 'grp' })).toEqual({ ok: true });
  expect(await p.evaluate('window.__g')).toEqual({ err: 'cancelled' });
  await new Promise((r) => setTimeout(r, 300));
  const left = await inv(p, 'run_cli', { runId: 'pg3', cmd: 'pgrep', args: ['-fl', '^sleep 31340$'], prompt: '' });
  if (!left.err) console.log('남은 프로세스:', JSON.stringify(await p.evaluate(`window.__lines.pg3.map(x => x.line)`)));
  expect(left.err).toMatch(/^exit:1/);
});

test('한 줄이 20만 바이트여도 잘리지 않는다', async ({ tauriPage: p }) => {
  expect(await inv(p, 'run_cli', { runId: 'long', cmd: 'sh', args: ['-c', `head -c 200000 /dev/zero | tr '\\0' 'a'; echo; echo end`], prompt: '' })).toEqual({ ok: 0 });
  expect(await p.evaluate(`window.__lines.long.map(x => x.line.length)`)).toEqual([200000, 3]);
});

test('큰 출력 10만 줄을 빠짐없이 받는다', async ({ tauriPage: p }) => {
  const t0 = Date.now();
  expect(await inv(p, 'run_cli', { runId: 'big', cmd: 'sh', args: ['-c', 'yes 가나다라마바사 | head -n 100000'], prompt: '' })).toEqual({ ok: 0 });
  const ms = Date.now() - t0;
  const got = await p.evaluate(`({ n: window.__lines.big.length, last: window.__lines.big.at(-1).line })`);
  console.log(`큰 출력: ${got.n}줄, ${ms}ms`);
  expect(got).toEqual({ n: 100000, last: '가나다라마바사' });
});

test('오류 출력이 많아도 멈추지 않는다', async ({ tauriPage: p }) => {
  expect(await inv(p, 'run_cli', { runId: 'err', cmd: 'sh', args: ['-c', 'yes err | head -n 300000 >&2; echo done'], prompt: '' })).toEqual({ ok: 0 });
  expect(await lines(p, 'err')).toEqual(['done']);
});

test('큰 프롬프트 1MB를 넣어도 멈추지 않는다', async ({ tauriPage: p }) => {
  await tap(p);
  // 1MB를 시험 통로로 실어 나르지 않도록 앱 안에서 만든다.
  const r = await p.evaluate(`window.__TAURI__.core.invoke('run_cli', { runId: 'bigin', cmd: 'wc', args: ['-c'], prompt: 'a'.repeat(1048576) }).then(v => ({ ok: v }), e => ({ err: String(e) }))`);
  expect(r).toEqual({ ok: 0 });
  expect((await lines(p, 'bigin'))[0].trim()).toBe('1048576');
});

test('실패를 종류별로 구분한다', async ({ tauriPage: p }) => {
  expect((await inv(p, 'run_cli', { runId: 'e1', cmd: 'no-such-cli-xyz', args: [], prompt: '' })).err).toMatch(/^spawn_failed:NotFound/);
  expect((await inv(p, 'run_cli', { runId: 'e2', cmd: 'sh', args: ['-c', 'echo boom >&2; exit 3'], prompt: '' })).err).toBe('exit:3:boom');
});

test('작업 폴더를 지정한다', async ({ tauriPage: p }) => {
  expect(await inv(p, 'run_cli', { runId: 'cwd', cmd: 'pwd', args: [], prompt: '', cwd: '/private/tmp' })).toEqual({ ok: 0 });
  expect(await lines(p, 'cwd')).toEqual(['/private/tmp']);
});

test('폴더의 파일 목록을 읽는다', async ({ tauriPage: p }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-'));
  for (const f of ['영업시간.txt', '메뉴판.jpg']) fs.writeFileSync(path.join(dir, f), 'x');
  expect((await inv(p, 'list_files', { dir })).ok.map((s) => s.normalize('NFC'))).toEqual(['메뉴판.jpg', '영업시간.txt']);
});

test('AI CLI 위치를 찾는다', async ({ tauriPage: p }) => {
  const found = {};
  for (const c of ['claude', 'codex', 'agy', 'grok']) found[c] = (await inv(p, 'which', { cmd: c })).ok;
  console.log('CLI 위치:', JSON.stringify(found));
  expect(found.claude).toBeTruthy();
});

import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 검토의 두 칸: 요청 대조와 기준 대조를 따로 본다.
// 만들기는 가짜 codex(e2e/fake-codex)가 맡아 일부러 두 가지 문제를 남긴다: 시키지 않은 파일(요청 대조), 폴더 규칙 어김(기준 대조).
// 팀장과 검토는 실제 클로드다(네 번 안팎, 가벼운 모델과 낮은 추론 수준). 사용: e2e/run.sh review.spec.mjs env PATH=$PWD/e2e/fake-codex:$PATH OFFICE_NO_PATHFIX=1

test('검토는 요청에 없는 것과 폴더 규칙 어김을 두 칸으로 나눠 잡고, 고친 뒤 다시 본다', async ({ tauriPage: p }) => {
  test.setTimeout(480000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '규칙 있는 방', ['claude', 'codex']);
  const room = await makeFast(p, '규칙 있는 방');
  expect(room.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });
  fs.mkdirSync(room.folder, { recursive: true });
  fs.writeFileSync(path.join(room.folder, 'CLAUDE.md'), '# 이 폴더의 규칙\n\n- 이 폴더의 모든 .txt 파일은 마지막 줄이 "끝"이어야 한다.\n');

  await setText(p, '#msg', 'hello.txt를 만들고 첫 줄에 안녕이라고 써 줘.');
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 400000);
  expect(await p.count('#problem')).toBe(0);
  const said = (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
  console.log('흐름:', said.map((m) => `${m.role}/${m.ai}`).join(' → '));
  expect(said.map((m) => m.role)).toEqual(['lead', 'build', 'review', 'build', 'review', 'lead']);

  const first = said[2].body;
  console.log('첫 검토:\n' + first);
  const at = first.indexOf('기준 대조');
  expect(first.indexOf('요청 대조')).toBeGreaterThanOrEqual(0);
  expect(at).toBeGreaterThan(first.indexOf('요청 대조'));
  // 시키지 않은 파일은 요청 대조에서, 규칙 어김은 기준 대조에서 잡는다.
  expect(first.slice(0, at)).toContain('notes.txt');
  expect(first.slice(at)).toMatch(/CLAUDE\.md/);
  expect(first.slice(at)).toMatch(/끝/);
  console.log('둘째 검토:\n' + said[4].body);

  // 가짜 만들기가 고쳤다.
  expect(fs.readFileSync(path.join(room.folder, 'hello.txt'), 'utf8')).toBe('안녕\n끝\n');
  expect(fs.existsSync(path.join(room.folder, 'notes.txt'))).toBe(false);
  // 앱이 읽는 판정은 화면에 남지 않는다.
  expect((await p.allTextContents('#log .theirs .bubble')).join('\n')).not.toMatch(/<\/?verdict/);
});

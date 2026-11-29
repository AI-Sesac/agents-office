import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom } from './fixtures.mjs';

// 입력창의 / 스킬 고르기. 방 폴더에 시험용 스킬을 심는다. 말을 보내지 않으므로 AI를 부르지 않는다.
const SKILL = `---
name: zebra-probe
description: >
  시험용 스킬입니다.
  두 줄로 적은 설명.
---
본문
`;
let room;
const put = (dir, name, text = SKILL.replace('zebra-probe', name)) => {
  fs.mkdirSync(path.join(room.folder, dir, name), { recursive: true });
  fs.writeFileSync(path.join(room.folder, dir, name, 'SKILL.md'), text);
};

test('AI마다 자기 자리의 스킬만 읽는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '스킬 방', ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '스킬 방');
  put('.claude/skills', 'zebra-probe');
  put('.agents/skills', 'zebra-agents');
  put('.agent/skills', 'zebra-agent');
  put('.codex/skills', 'zebra-codex');
  const names = async (ai) => (await inv(p, 'list_skills', { ai, folder: room.folder })).ok.map((s) => s.name).filter((n) => n.startsWith('zebra'));
  expect(await names('claude')).toEqual(['zebra-probe']);
  expect(await names('codex')).toEqual(['zebra-agents', 'zebra-codex']);
  expect(await names('gemini')).toEqual(['zebra-agent', 'zebra-agents']);
  // 여러 줄 설명은 한 줄로 잇는다.
  const probe = (await inv(p, 'list_skills', { ai: 'claude', folder: room.folder })).ok.find((s) => s.name === 'zebra-probe');
  expect(probe.description).toBe('시험용 스킬입니다. 두 줄로 적은 설명.');
});

test('글 맨 앞에 /를 치면 스킬 목록이 뜨고, 고르면 맨 앞에 들어간다', async ({ tauriPage: p }) => {
  await setText(p, '#msg', '/zebra');
  await p.waitForSelector('#slash-list [data-skill="zebra-probe"]');
  await expect(p.locator('#slash-list [data-skill="zebra-probe"] b')).toHaveText('/zebra-probe');
  await expect(p.locator('#slash-list [data-skill="zebra-probe"] span')).toHaveText('시험용 스킬입니다. 두 줄로 적은 설명.');
  // 팀장(클로드)의 자리만 본다. 코덱스, 제미나이의 자리에 둔 것은 뜨지 않는다.
  expect(await p.count('#slash-list [data-skill="zebra-agents"]')).toBe(0);
  await p.evaluate(`(document.querySelector('#slash-list [data-skill="zebra-probe"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)`);
  await p.waitForFunction(`document.querySelector('#msg').value === '/zebra-probe '`);
  await p.waitForFunction(`!document.querySelector('#slash-list')`);
});

test('글 중간의 /에는 뜨지 않는다', async ({ tauriPage: p }) => {
  await setText(p, '#msg', '경로 /zebra');
  await new Promise((r) => setTimeout(r, 300));
  expect(await p.count('#slash-list')).toBe(0);
  await setText(p, '#msg', '');
});

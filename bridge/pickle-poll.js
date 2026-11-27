#!/usr/bin/env node
/**
 * 피클 5분 감시 폴링 — @피클 멘션만 낚아채는 스크립트
 * ---------------------------------------------------------------
 * 브릿지 서버에 쌓인 대표님 메시지 중 "@피클"이 붙은 것만 5분마다 확인해
 * data/pickle-inbox.md 에 쌓고, 터미널에 보여줍니다.
 *
 * 실행: node pickle-poll.js            (5분 간격으로 계속)
 *       node pickle-poll.js --once     (한 번만 확인)
 *       node pickle-poll.js --every 60 (60초 간격)
 *       node pickle-poll.js --reply "처리했습니다"  (마지막 확인분에 대해 회의실로 답장)
 */
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = (process.env.HQ_URL || 'http://127.0.0.1:' + (process.env.PORT || 4100)).replace(/\/+$/, '');
const TOKEN = process.env.HQ_TOKEN || '';
const DIR = path.resolve(process.env.HQ_DIR || path.join(__dirname, 'data'));
const STATE = path.join(DIR, 'pickle-poll-state.json');
const INBOX = path.join(DIR, 'pickle-inbox.md');

const args = process.argv.slice(2);
const once = args.includes('--once');
const everyIdx = args.indexOf('--every');
const replyIdx = args.indexOf('--reply');
const every = (everyIdx >= 0 ? Number(args[everyIdx + 1]) : 300) * 1000;
const reply = replyIdx >= 0 ? args[replyIdx + 1] : '';

fs.mkdirSync(DIR, { recursive: true });

function state() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { since: 0 }; }
}
function saveState(s) { fs.writeFileSync(STATE, JSON.stringify(s, null, 1)); }

async function call(pathname, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (TOKEN) headers.Authorization = 'Bearer ' + TOKEN;
  const r = await fetch(BASE + pathname, { ...opts, headers });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function tick() {
  const s = state();
  let data;
  try {
    data = await call('/api/pickle/pending?since=' + encodeURIComponent(s.since));
  } catch (e) {
    console.error('[' + new Date().toLocaleTimeString('ko-KR') + '] 브릿지에 연결하지 못했습니다:', e.message);
    return;
  }
  const rows = data.messages || [];
  if (!rows.length) {
    console.log('[' + new Date().toLocaleTimeString('ko-KR') + '] 새 @피클 멘션 없음 (마지막 확인 ' + (s.since ? new Date(s.since).toLocaleString('ko-KR') : '없음') + ')');
    return;
  }
  const stamp = new Date().toLocaleString('ko-KR');
  let text = '\n## ' + stamp + ' — ' + rows.length + '건\n\n';
  rows.forEach((m) => {
    text += '- [' + m.room + '] ' + String(m.text).replace(/\n/g, ' ') + '\n';
  });
  fs.appendFileSync(INBOX, text, 'utf8');
  console.log('🔔 @피클 멘션 ' + rows.length + '건 → ' + INBOX);

  if (reply) {
    for (const m of rows) {
      try {
        await call('/api/messages', {
          method: 'POST',
          body: JSON.stringify({
            room: m.room, from: 'pickle', text: reply, ts: Date.now()
          })
        });
      } catch (e) { console.error('답장 실패:', e.message); }
    }
    console.log('↩︎ 회의실에 답장을 남겼습니다: ' + reply);
  }
  saveState({ since: Math.max(...rows.map((m) => Number(m.ts) || 0)) });
}

(async () => {
  console.log('🥒 피클 5분 감시 시작 — ' + BASE + (once ? ' (1회)' : ' / ' + Math.round(every / 1000) + '초 간격'));
  await tick();
  if (!once) setInterval(tick, every);
})();

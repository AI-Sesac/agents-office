#!/usr/bin/env node
/**
 * 택권 비서실 — 로컬 브릿지 서버 (의존성 없음, Node 18+)
 * ---------------------------------------------------------------
 * 이 서버가 하는 일
 *   1) 회의실 메시지를 JSON 파일에 보관 — 피클의 5분 폴링이 여기서 @피클 멘션만 낚아챕니다.
 *   2) 배턴(Baton): 이 PC에 설치된 claude / codex / gemini CLI를 실제로 실행합니다.
 *   3) 이 앱(index.html)을 http://localhost:4100 에서 함께 서빙합니다.
 *   4) (선택) 그록봇 웹훅 프록시 — 브라우저 CORS를 우회하고 토큰을 서버에 숨깁니다.
 *
 * 실행: node server.js            (기본 포트 4100, 127.0.0.1 바인딩)
 * 환경변수:
 *   PORT=4100            HQ_DIR=./data       HQ_TOKEN=(선택) 요청 인증 토큰
 *   GROK_WEBHOOK_URL=…   GROK_WEBHOOK_TOKEN=…
 *   BATON_CLAUDE="claude -p {prompt}"  BATON_CODEX="codex exec {prompt}"  BATON_GEMINI="gemini -p {prompt}"
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 4100);
const HOST = process.env.HOST || '127.0.0.1';
const DIR = path.resolve(process.env.HQ_DIR || path.join(__dirname, 'data'));
const MSG_FILE = path.join(DIR, 'messages.json');
const TOKEN = process.env.HQ_TOKEN || '';
const VERSION = 1;
const MAX_BODY = 1 << 20; // 1MB

fs.mkdirSync(DIR, { recursive: true });

/* ---------------- 저장소 ---------------- */
function loadMessages() {
  try { return JSON.parse(fs.readFileSync(MSG_FILE, 'utf8')); } catch { return []; }
}
let messages = loadMessages();
let writeTimer = null;
function persist() {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    fs.writeFile(MSG_FILE, JSON.stringify(messages.slice(-2000), null, 1), (err) => {
      if (err) console.error('[store] write failed:', err.message);
    });
  }, 120);
}

/* ---------------- 유틸 ---------------- */
function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store'
  });
  res.end(data);
}
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, apikey, Prefer');
  res.setHeader('Access-Control-Max-Age', '86400');
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve({ text: raw }); }
    });
    req.on('error', reject);
  });
}
function authorized(req) {
  if (!TOKEN) return true;
  const h = req.headers.authorization || '';
  return h === 'Bearer ' + TOKEN || req.url.includes('token=' + encodeURIComponent(TOKEN));
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------------- 배턴 CLI 실행 ---------------- */
const CLI_DEFAULTS = {
  claude: process.env.BATON_CLAUDE || 'claude -p {prompt}',
  codex: process.env.BATON_CODEX || 'codex exec {prompt}',
  gemini: process.env.BATON_GEMINI || 'gemini -p {prompt}'
};
let running = 0;

function splitCommand(template, prompt) {
  // "{prompt}" 자리에 프롬프트를 넣고, 따옴표는 단순 처리 (셸 미사용)
  const full = template.replace(/\{prompt\}/g, () => prompt);
  const out = [];
  let cur = '';
  let q = null;
  for (const ch of full) {
    if (q) {
      if (ch === q) q = null; else cur += ch;
    } else if (ch === '"' || ch === "'") {
      q = ch;
    } else if (ch === ' ') {
      if (cur) { out.push(cur); cur = ''; }
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function runCli(agent, prompt, cwd, timeoutMs = 150000) {
  return new Promise((resolve) => {
    const tpl = CLI_DEFAULTS[agent];
    if (!tpl) return resolve({ ok: false, code: 'unknown_agent', error: '지원하지 않는 비서: ' + agent });
    const parts = splitCommand(tpl, prompt);
    const cmd = parts.shift();
    const started = Date.now();
    let child;
    try {
      child = spawn(cmd, parts, { cwd: cwd && fs.existsSync(cwd) ? cwd : process.cwd(), env: process.env });
    } catch (e) {
      return resolve({ ok: false, code: 'cli_missing', error: e.message, hint: cmd + ' 설치·로그인 확인' });
    }
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      resolve({ ok: false, code: 'timeout', error: timeoutMs + 'ms 초과', output: out.slice(-4000) });
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); if (out.length > 200000) out = out.slice(-200000); });
    child.stderr.on('data', (d) => { err += d.toString(); if (err.length > 40000) err = err.slice(-40000); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: e.code === 'ENOENT' ? 'cli_missing' : 'spawn_error',
        error: e.message, hint: cmd + ' 가 설치되어 있고 로그인되어 있는지 확인하세요.' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0,
        code: code === 0 ? 'ok' : 'exit_' + code,
        agent,
        output: (out || err || '').trim().slice(-12000),
        ms: Date.now() - started
      });
    });
  });
}

/* ---------------- 라우팅 ---------------- */
const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = url.pathname;

  if (p === '/api/health') {
    return json(res, 200, {
      ok: true, service: 'agents-office-bridge', name: '택권 비서실 브릿지', version: VERSION,
      time: new Date().toISOString(), messages: messages.length, running,
      cli: Object.keys(CLI_DEFAULTS), grok: !!process.env.GROK_WEBHOOK_URL, auth: !!TOKEN
    });
  }

  if (p.startsWith('/api/')) {
    if (!authorized(req)) return json(res, 401, { ok: false, error: 'unauthorized' });

    // --- 메시지 ---
    if (p === '/api/messages' && req.method === 'GET') {
      const room = url.searchParams.get('room');
      const since = Number(url.searchParams.get('since') || 0);
      const limit = Math.min(500, Number(url.searchParams.get('limit') || 200));
      const mention = (url.searchParams.get('mention') || '').toLowerCase();
      let rows = messages.filter((m) => (!room || m.room === room) && Number(m.ts || 0) > since);
      if (mention) rows = rows.filter((m) => String(m.text || '').toLowerCase().includes(mention));
      rows = rows.sort((a, b) => a.ts - b.ts).slice(-limit);
      return json(res, 200, { ok: true, count: rows.length, messages: rows });
    }

    if (p === '/api/messages' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body || !body.text) return json(res, 400, { ok: false, error: 'text required' });
      const msg = {
        id: body.id || uid(),
        room: body.room || 'command',
        from: body.from || 'boss',
        text: String(body.text).slice(0, 8000),
        ts: Number(body.ts) || Date.now(),
        state: body.state || 'sent',
        via: 'bridge'
      };
      if (!messages.some((m) => m.id === msg.id)) messages.push(msg);
      persist();
      return json(res, 200, { ok: true, id: msg.id, message: msg });
    }

    if (p === '/api/messages/clear' && req.method === 'POST') {
      const body = await readBody(req);
      messages = body.room ? messages.filter((m) => m.room !== body.room) : [];
      persist();
      return json(res, 200, { ok: true, messages: messages.length });
    }

    // --- 피클 대기열: @피클 멘션만 ---
    if (p === '/api/pickle/pending' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') || 0);
      const rows = messages.filter((m) =>
        Number(m.ts || 0) > since &&
        m.from === 'boss' &&
        /@(피클|pickle)/i.test(String(m.text || ''))
      );
      return json(res, 200, { ok: true, count: rows.length, messages: rows });
    }

    // --- 배턴 ---
    if (p === '/api/baton/ping' && req.method === 'POST') {
      const body = await readBody(req);
      const agent = body.agent || 'claude';
      const tpl = CLI_DEFAULTS[agent];
      if (!tpl) return json(res, 400, { ok: false, error: 'unknown agent' });
      const cmd = splitCommand(tpl, '')[0];
      const probe = spawn(cmd, ['--version'], { env: process.env });
      let out = '';
      let settled = false;
      const done = (body) => { if (settled) return; settled = true; json(res, 200, body); };
      probe.stdout.on('data', (d) => (out += d.toString()));
      probe.stderr.on('data', (d) => (out += d.toString()));
      probe.on('error', (e) => done({ ok: false, agent, cmd, error: e.code === 'ENOENT' ? 'cli_missing' : 'spawn_error', message: e.message }));
      probe.on('close', (code) => done({ ok: code === 0, agent, cmd, version: out.trim().slice(0, 200) }));
      return;
    }

    if (p === '/api/baton/run' && req.method === 'POST') {
      const body = await readBody(req);
      const agent = String(body.agent || '').toLowerCase();
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return json(res, 400, { ok: false, error: 'prompt required' });
      if (!CLI_DEFAULTS[agent]) return json(res, 400, { ok: false, error: 'agent must be claude|codex|gemini' });
      running++;
      const result = await runCli(agent, prompt, body.cwd, Number(body.timeoutMs) || 150000);
      running--;
      // 실행 로그는 data/baton-log.jsonl 에 남기고, 회의실 기록은 앱이 직접 올립니다(중복 방지).
      try {
        fs.appendFileSync(path.join(DIR, 'baton-log.jsonl'),
          JSON.stringify({ ts: Date.now(), agent, cwd: body.cwd || null, ok: result.ok, code: result.code, ms: result.ms, prompt: prompt.slice(0, 500) }) + '\n');
      } catch {}
      return json(res, 200, result);
    }

    // --- 그록봇 웹훅 프록시 (CORS 우회) ---
    if (p === '/api/grok' && req.method === 'POST') {
      const hook = process.env.GROK_WEBHOOK_URL;
      if (!hook) return json(res, 400, { ok: false, error: 'GROK_WEBHOOK_URL 환경변수가 없습니다' });
      const body = await readBody(req);
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.GROK_WEBHOOK_TOKEN) headers.Authorization = 'Bearer ' + process.env.GROK_WEBHOOK_TOKEN;
      try {
        const r = await fetch(hook, { method: 'POST', headers, body: JSON.stringify(body) });
        const text = await r.text();
        let parsed; try { parsed = JSON.parse(text); } catch { parsed = { text }; }
        return json(res, 200, { ok: r.ok, status: r.status, reply: parsed });
      } catch (e) {
        return json(res, 502, { ok: false, error: e.message });
      }
    }

    return json(res, 404, { ok: false, error: 'unknown endpoint' });
  }

  // --- 정적 파일: 이 앱 + 동봉 파일 ---
  let file = p === '/' ? '/index.html' : p;
  file = path.normalize(file).replace(/^([/\\])+/, '');
  const roots = [__dirname, path.resolve(__dirname, '..')];
  const full = roots.map((r) => path.join(r, file)).find((f) => roots.some((r) => f === r || f.startsWith(r + path.sep)) && fs.existsSync(f) && fs.statSync(f).isFile());
  if (!full) return json(res, 404, { ok: false, error: 'not found' });
  fs.readFile(full, (err, data) => {
    if (err) return json(res, 404, { ok: false, error: 'not found' });
    const ext = path.extname(full).toLowerCase();
    const type = ext === '.html' ? 'text/html; charset=utf-8'
      : ext === '.js' ? 'text/javascript; charset=utf-8'
      : ext === '.json' ? 'application/json; charset=utf-8'
      : ext === '.css' ? 'text/css; charset=utf-8'
      : ext === '.webp' ? 'image/webp'
      : ext === '.png' ? 'image/png'
      : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log('👑 택권 비서실 브릿지 — http://' + HOST + ':' + PORT);
  console.log('   health : GET  /api/health');
  console.log('   대화   : GET/POST /api/messages');
  console.log('   피클   : GET  /api/pickle/pending   (pickle-poll.js가 사용)');
  console.log('   배턴   : POST /api/baton/run        {agent,prompt,cwd}');
  console.log('   앱     : GET  /  (index.html)');
  console.log('   저장   : ' + MSG_FILE + ' (' + messages.length + '건)');
  if (TOKEN) console.log('   🔒 HQ_TOKEN 인증이 켜져 있습니다');
});
process.on('SIGINT', () => { persist(); setTimeout(() => process.exit(0), 200); });

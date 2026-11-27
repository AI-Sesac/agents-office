/* ============================================================
   택권 비서실 (Agents Office) — app logic
   Single-file build target. State lives in localStorage.
   Optional adapters: Baton local bridge, Grok webhook, Supabase/Firebase.
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'agentsOffice.v1';

  var AGENTS = {
    pickle: { key:'pickle', name:'피클', emoji:'🥒', aliases:['피클','pickle'], color:'#7BA05B',
      role:'팀장 AI · 생활/외부실행', mode:'5분마다 확인', modeTag:'amber',
      desc:'일정·메일·구매·예약 같은 생활 업무를 5분마다 확인하고 실행합니다.' },
    grok:   { key:'grok', name:'그록봇', emoji:'⚡', aliases:['그록봇','grok','그록'], color:'#E0A020',
      role:'담당 AI · 실시간 리서치', mode:'실시간', modeTag:'green',
      desc:'웹훅으로 즉시 깨어나 최신 정보를 찾아 정리합니다.' },
    claude: { key:'claude', name:'클로드', emoji:'🧠', aliases:['클로드','claude'], color:'#C2410C',
      role:'담당 AI · 설계/기획/리뷰', mode:'PC에서 실행', modeTag:'violet',
      desc:'구조 설계와 문서, 코드 리뷰를 맡습니다. 대표님 PC에서 실행됩니다.' },
    codex:  { key:'codex', name:'코덱스', emoji:'💻', aliases:['코덱스','codex'], color:'#2563EB',
      role:'담당 AI · 구현/빌드/테스트', mode:'PC에서 실행', modeTag:'violet',
      desc:'실제 구현과 빌드, 테스트 실행을 맡습니다. 대표님 PC에서 실행됩니다.' },
    gemini: { key:'gemini', name:'제미나이', emoji:'✨', aliases:['제미나이','gemini'], color:'#7C3AED',
      role:'담당 AI · 아이디어/멀티모달', mode:'PC에서 실행', modeTag:'violet',
      desc:'아이디어 발산과 이미지·영상 같은 멀티모달 작업을 맡습니다.' }
  };
  var AGENT_ORDER = ['pickle','grok','claude','codex','gemini'];
  var BOSS = { key:'boss', name:'택권', emoji:'👑', role:'대표님', aliases:['택권','대표님','대표'] };

  var ROOMS = {
    board:   { key:'board', emoji:'🏛️', name:'대회의실', desc:'전체 회의 · 공지' },
    command: { key:'command', emoji:'🎯', name:'지휘실', desc:'일상 지시 · 작업 배분' },
    lounge:  { key:'lounge', emoji:'☕', name:'라운지', desc:'가벼운 잡담 · 아이디어' }
  };
  var ROOM_ORDER = ['command','board','lounge'];

  /* assistant positions over the illustration (percent of image box) */
  var DOT_POS = {
    pickle: { left:43.5, top:19 },
    grok:   { left:70, top:29 },
    claude: { left:57, top:39 },
    codex:  { left:77, top:50 },
    gemini: { left:78, top:66.5 }
  };

  var RULES = [
    { key:'noPingpong', title:'자동 핑퐁 제한', desc:'비서끼리 멘션으로 무한히 주고받지 않습니다. 대표님·피클 지시에만 반응.' },
    { key:'stopAt80', title:'한도 80%에서 자동 실행 중단', desc:'세션 한도가 80%를 넘으면 자동 실행을 멈춥니다.' },
    { key:'oneAtATime', title:'동시 실행 1개 제한', desc:'여러 담당 AI를 동시에 돌려 한도를 몰아 쓰지 않습니다.' },
    { key:'night', title:'야간(00–07시) 자동 실행 금지', desc:'자는 동안 자동 실행하지 않습니다.' }
  ];

  function defaults () {
    var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    var bridge = local && location.port === '4100' ? location.origin : 'http://localhost:4100';
    return {
      v: 1,
      ui: { tab:'map', room:'command', moving:true, mapStyle:'clay', sender:'boss', mapFilter:null },
      settings: {
        bridgeUrl: bridge,
        grokUrl: '', grokToken: '',
        db: { type:'none', url:'', key:'' },
        demo: { pickle:true, grok:true, baton:true },
        rules: { noPingpong:true, stopAt80:true, oneAtATime:true, night:false }
      },
      agents: {
        pickle: { on:true, role:'팀장 AI · 생활/외부실행' },
        grok:   { on:true, role:'담당 AI · 실시간 리서치' },
        claude: { on:true, role:'담당 AI · 설계/기획/리뷰' },
        codex:  { on:true, role:'담당 AI · 구현/빌드/테스트' },
        gemini: { on:true, role:'담당 AI · 아이디어/멀티모달' }
      },
      limits: {
        claude: { session:0, week:0, reset:'5시간 세션 · 주간 한도' },
        codex:  { session:0, week:0, reset:'5시간 세션 · 주간 한도' },
        gemini: { session:0, week:0, reset:'세션 · 주간 한도' }
      },
      msgs: { board:[], command:[], lounge:[] },
      pending: [],
      tasks: [],
      folders: ['~/projects/agents-office', '~/projects/fastmake'],
      memos: { facts:[], orders:[] }
    };
  }

  var S = load();
  var conn = { bridge:'unknown', db:'unknown', grok:'unknown' }; // unknown | ok | fail
  var typing = {}; // room -> bool
  var timers = [];

  /* ---------------- storage ---------------- */
  function load () {
    var base = defaults();
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return base;
      var saved = JSON.parse(raw);
      return merge(base, saved);
    } catch (e) { return base; }
  }
  function merge (base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    Object.keys(saved).forEach(function (k) {
      if (k === 'v') return;
      var sv = saved[k];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
        base[k] = merge(base[k], sv);
      } else if (sv !== undefined) { base[k] = sv; }
    });
    return base;
  }
  function save () {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('저장 공간이 가득 찼어요'); }
  }

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function uid () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c];
    });
  }
  function timeLabel (ts) {
    var d = new Date(ts); if (isNaN(d)) return '';
    var h = d.getHours(), m = ('0' + d.getMinutes()).slice(-2);
    return (h < 12 ? '오전' : '오후') + ' ' + (h % 12 || 12) + ':' + m;
  }
  function dateLabel (ts) {
    var d = new Date(ts); if (isNaN(d)) return '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + timeLabel(ts);
  }
  function toast (msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function agentByAlias (word) {
    var w = String(word).toLowerCase();
    for (var i = 0; i < AGENT_ORDER.length; i++) {
      var a = AGENTS[AGENT_ORDER[i]];
      if (a.aliases.indexOf(w) >= 0) return a;
    }
    return null;
  }
  function parseMentions (text) {
    var found = [], all = false;
    var re = /@([가-힣A-Za-z]+)/g, m;
    while ((m = re.exec(text))) {
      var w = m[1].toLowerCase();
      if (w === 'all' || w === '전체') { all = true; continue; }
      var a = agentByAlias(w);
      if (a && found.indexOf(a.key) < 0) found.push(a.key);
    }
    if (all) return AGENT_ORDER.filter(function (k) { return S.agents[k].on; });
    return found;
  }

  /* ---------------- network adapters ---------------- */
  function bridgeBase () { return (S.settings.bridgeUrl || '').replace(/\/+$/, ''); }
  function jfetch (url, opts, ms) {
    opts = opts || {};
    ms = ms || 8000;
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    if (ctl) { opts.signal = ctl.signal; var t = setTimeout(function () { ctl.abort(); }, ms); }
    return fetch(url, opts).then(function (r) {
      if (t) clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var ct = r.headers.get('content-type') || '';
      return ct.indexOf('json') >= 0 || ct.indexOf('text') >= 0 ? r.text().then(function (t) {
        try { return JSON.parse(t); } catch (e) { return { text: t }; }
      }) : r.text();
    }, function (e) { if (t) clearTimeout(t); throw e; });
  }
  function postBridge (path, body, ms) {
    return jfetch(bridgeBase() + path, {
      method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(body)
    }, ms);
  }
  function health (silent) {
    if (!bridgeBase()) { setConn('bridge', 'fail'); return Promise.resolve(false); }
    var refresh = function () { if (S.ui.tab === 'limits') renderLimits(); if (S.ui.tab === 'agents') renderAgents(); };
    return jfetch(bridgeBase() + '/api/health', {}, 5000).then(function (r) {
      var ok = !!(r && (r.ok === true || r.service || r.name));
      setConn('bridge', ok ? 'ok' : 'fail', r && r.version ? 'v' + r.version : '');
      refresh();
      if (!silent) toast(ok ? '연결됐어요 — 담당 AI가 PC에서 실행됩니다' : '브릿지 응답을 이해할 수 없어요');
      return ok;
    }).catch(function () {
      setConn('bridge', 'fail'); refresh();
      if (!silent) toast('브릿지에 연결하지 못했어요 (서버 실행·주소 확인)');
      return false;
    });
  }
  function setConn (which, state, extra) {
    conn[which] = state;
    renderConn();
  }
  function renderConn () {
    var pill = $('connPill'), txt = $('connText'), dot = pill.querySelector('.dot');
    var live = conn.bridge === 'ok' || conn.db === 'ok';
    var partial = !live && (S.settings.grokUrl || (S.settings.db && S.settings.db.type !== 'none') || bridgeBase());
    pill.classList.remove('local', 'off');
    if (live) { txt.textContent = '실시간 연결'; dot.className = 'dot dot-green'; }
    else if (partial) { txt.textContent = '로컬 모드'; pill.classList.add('local'); dot.className = 'dot dot-amber'; }
    else { txt.textContent = '로컬 모드'; pill.classList.add('off'); dot.className = 'dot'; }
  }

  /* ---------------- messages ---------------- */
  function addMsg (room, m) {
    m.id = m.id || uid();
    m.ts = m.ts || Date.now();
    m.room = room;
    S.msgs[room] = S.msgs[room] || [];
    if (S.msgs[room].some(function (x) { return x.id === m.id; })) return m;
    S.msgs[room].push(m);
    S.msgs[room].sort(function (a, b) { return a.ts - b.ts; });
    save();
    return m;
  }
  function updateMsg (room, id, patch) {
    (S.msgs[room] || []).forEach(function (m) { if (m.id === id) Object.assign(m, patch); });
    save();
  }

  function send () {
    var input = $('chatInput');
    var text = (input.value || '').trim();
    if (!text) { input.focus(); return; }
    var room = S.ui.room, from = S.ui.sender;
    var msg = addMsg(room, { from: from, text: text, state:'sent', via:'local' });
    input.value = ''; autosize(input);
    renderChat(); scrollChat();
    mirror(msg);
    if (from === 'boss' || (from === 'pickle' && !S.settings.rules.noPingpong)) {
      var targets = parseMentions(text);
      targets.forEach(function (key, i) {
        setTimeout(function () { dispatch(key, text, room, msg.id); }, 350 + i * 260);
      });
      if (!targets.length && from === 'boss') {
        // no explicit mention: boss's words go to the 총괄 비서 by default
        setTimeout(function () { dispatch('pickle', text, room, msg.id, true); }, 350);
      }
    }
  }

  function mirror (msg) {
    if (conn.bridge === 'ok') {
      postBridge('/api/messages', msg).then(function () {
        // nothing to show on success; keep bubble clean
      }).catch(function () { setConn('bridge', 'fail'); toast('브릿지 전송 실패 — 로컬에 저장했어요'); });
    }
    if (S.settings.db && S.settings.db.type !== 'none') dbPush(msg);
  }

  function dispatch (key, text, room, replyTo, implicit) {
    var a = AGENTS[key];
    if (!a) return;
    if (!S.agents[key].on) {
      addMsg(room, { from:'system', text:a.name + '은(는) 지금 OFF 상태예요. 비서현황 탭에서 켤 수 있어요.', ts:Date.now(), state:'err', via:'local' });
      renderChat(); scrollChat(); return;
    }
    if (key === 'pickle') return runPickle(text, room, replyTo, implicit);
    if (key === 'grok') return runGrok(text, room, replyTo);
    return runBaton(key, text, room, replyTo);
  }

  function think (room, key) {
    typing[room] = typing[room] || {};
    typing[room][key] = true;
    renderChat(); scrollChat();
  }
  function unthink (room, key) {
    if (typing[room]) delete typing[room][key];
    renderChat();
  }

  /* ---- 피클 : 5분 폴링 대기열 ---- */
  function runPickle (text, room, replyTo, implicit) {
    var item = { id: uid(), room: room, text: text, ts: Date.now(), status:'waiting', replyTo: replyTo || null };
    S.pending.push(item); save(); renderPickleBadge();
    var waitMsg = addMsg(room, {
      from:'pickle', text:'접수했어요. 5분 감시 주기에 맞춰 확인하고 실행하겠습니다.',
      ts:Date.now(), state:'wait', via:'local', note:'피클 5분 감시 대기 중', replyTo: replyTo || null
    });
    renderChat(); scrollChat(); mirror(waitMsg);

    think(room, 'pickle');
    var delay = S.settings.demo.pickle ? 2600 + Math.random() * 1800 : 4200;
    timers.push(setTimeout(function () {
      unthink(room, 'pickle');
      if (S.settings.demo.pickle || conn.bridge !== 'ok') {
        item.status = 'answered'; save(); renderPickleBadge();
        updateMsg(room, waitMsg.id, { state:'ok', note:'폴링 확인 완료' });
        var demo = addMsg(room, {
          from:'pickle', ts:Date.now(), via:'demo', demo:true, replyTo: replyTo || null,
          text: '확인했습니다, 대표님. "' + shorten(text, 60) + '" 건은 대기열에서 집어 갔어요.\n' +
                '지금은 체험 응답이라 실제 실행은 하지 않았습니다. PC에서 브릿지를 켜고 pickle-poll.js를 돌리면 5분 주기로 이 메시지를 실제로 낚아챕니다.'
        });
        renderChat(); scrollChat(); mirror(demo);
      }
    }, delay));
  }

  /* ---- 그록봇 : 웹훅 ---- */
  function runGrok (text, room, replyTo) {
    var url = (S.settings.grokUrl || '').trim();
    think(room, 'grok');
    if (!url) {
      timers.push(setTimeout(function () {
        unthink(room, 'grok');
        if (!S.settings.demo.grok) {
          addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local',
            text:'그록봇 웹훅 URL이 비어 있어요. AI한도 & 연동 탭에서 Webhook URL을 등록하면 실제로 호출됩니다.' });
          renderChat(); scrollChat(); return;
        }
        var demo = addMsg(room, { from:'grok', ts:Date.now(), via:'demo', demo:true, replyTo: replyTo || null,
          text: '⚡ 리서치 요청 접수: "' + shorten(text, 50) + '"\n체험 응답입니다. 웹훅 URL을 등록하면 이 자리에서 실제 그록봇이 답하고, 결과는 회의실에 그대로 남습니다.' });
        renderChat(); scrollChat(); mirror(demo);
      }, 1100));
      return;
    }
    var headers = { 'Content-Type':'application/json' };
    if ((S.settings.grokToken || '').trim()) headers.Authorization = 'Bearer ' + S.settings.grokToken.trim();
    var payload = { source:'agents-office', room: room, from:'택권', text: text, ts: new Date().toISOString() };
    jfetch(url, { method:'POST', headers: headers, body: JSON.stringify(payload) }, 12000).then(function (r) {
      unthink(room, 'grok');
      var out = pickText(r) || '웹훅 전송 완료 (응답 본문 없음)';
      var msg = addMsg(room, { from:'grok', ts:Date.now(), via:'webhook', replyTo: replyTo || null, text: out });
      renderChat(); scrollChat(); mirror(msg); setConn('grok', 'ok');
    }).catch(function (e) {
      unthink(room, 'grok');
      setConn('grok', 'fail');
      addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local',
        text:'그록봇 웹훅 호출 실패: ' + (e && e.message ? e.message : '네트워크 오류') + '\n(웹훅이 CORS를 허용하지 않으면 브라우저에서 막힙니다. 그때는 브릿지의 /api/grok 프록시를 쓰세요.)' });
      if (S.settings.demo.grok) {
        addMsg(room, { from:'grok', ts:Date.now(), via:'demo', demo:true, replyTo: replyTo || null,
          text:'⚡ (체험 응답) 웹훅이 닿지 않아 대신 정리해 둡니다: "' + shorten(text, 50) + '"\nURL·토큰을 확인하거나 브릿지를 켜고 다시 보내 주세요.' });
      }
      renderChat(); scrollChat();
    });
  }
  function pickText (r) {
    if (!r) return '';
    if (typeof r === 'string') return r;
    return r.reply || r.text || r.message || r.output || r.content ||
      (r.choices && r.choices[0] && (r.choices[0].message ? r.choices[0].message.content : r.choices[0].text)) || '';
  }
  function shorten (s, n) { s = String(s).replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  /* ---- 배턴 : 로컬 CLI ---- */
  var BATON_DEMO = {
    claude: function (t) { return '🧠 설계안을 정리했습니다.\n1) 요구 정리 — "' + shorten(t, 46) + '"\n2) 구조: 화면/상태/어댑터 3층으로 나누고 상태는 단일 store에 모읍니다.\n3) 리스크: 외부 API CORS, 한도 소진.\n체험 응답입니다 — 브릿지를 켜면 이 설계가 실제 CLI 결과로 바뀝니다.'; },
    codex: function (t) { return '💻 구현 계획을 잡았습니다.\n• 파일: src/*, build 스크립트, 테스트 1개\n• 순서: 스키마 → 렌더 → 이벤트 → 테스트\n체험 응답입니다. 실행 엔진(AI한도 & 연동)을 연결하면 실제로 코드를 쓰고 빌드까지 돌립니다.'; },
    gemini: function (t) { return '✨ 아이디어 3개를 뽑았습니다.\n1) 상단에 오늘의 브리핑 카드\n2) 비서별 성격 말투 프리셋\n3) 작업 완료 시 오피스 맵에 불 켜지는 연출\n체험 응답입니다 — 실행 엔진 연결 시 실제 멀티모달 결과로 대체됩니다.'; }
  };
  function runBaton (key, text, room, replyTo) {
    think(room, key);
    var blocked = batonBlocked();
    if (blocked) {
      timers.push(setTimeout(function () {
        unthink(room, key);
        addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local', text: blocked });
        renderChat(); scrollChat();
      }, 700));
      return;
    }
    if (conn.bridge !== 'ok') {
      timers.push(setTimeout(function () {
        unthink(room, key);
        if (!S.settings.demo.baton) {
          addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local',
            text:'아직 실행 엔진이 연결되지 않았어요. AI한도 & 연동 탭에서 브릿지를 켜고 연결 테스트를 하면 PC에서 실제로 실행됩니다.' });
          renderChat(); scrollChat(); return;
        }
        var demo = addMsg(room, { from:key, ts:Date.now(), via:'demo', demo:true, replyTo: replyTo || null,
          text: BATON_DEMO[key](text) });
        renderChat(); scrollChat(); mirror(demo);
      }, 1300));
      return;
    }
    postBridge('/api/baton/run', { agent: key, prompt: text, room: room, cwd: S.tasks[0] ? S.tasks[0].cwd : '' }, 120000)
      .then(function (r) {
        unthink(room, key);
        if (r && r.ok === false) {
          var why = r.code === 'cli_missing' ? (AGENTS[key].name + ' CLI가 이 PC에 설치되어 있지 않거나 PATH에 없어요.')
            : r.code === 'timeout' ? '실행이 시간 안에 끝나지 않았어요 (제한 시간 초과).'
            : '실행이 정상 종료되지 않았어요 (' + (r.code || 'error') + ').';
          addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local',
            text:'실행 엔진 응답: ' + why + (r.error ? '\n' + r.error : '') + (r.hint ? '\n힌트: ' + r.hint : '') });
          if (S.settings.demo.baton) {
            addMsg(room, { from:key, ts:Date.now(), via:'demo', demo:true, replyTo: replyTo || null, text: BATON_DEMO[key](text) });
          }
          renderChat(); scrollChat(); return;
        }
        var out = pickText(r);
        if (!out) out = AGENTS[key].name + ' 실행이 끝났지만 출력이 비어 있어요. (exit 0)';
        var msg = addMsg(room, { from:key, ts:Date.now(), via:'baton', replyTo: replyTo || null, text: out });
        renderChat(); scrollChat(); mirror(msg);
      }).catch(function (e) {
        unthink(room, key);
        addMsg(room, { from:'system', ts:Date.now(), state:'err', via:'local',
          text:'실행 엔진 호출 실패: ' + (e && e.message ? e.message : '네트워크 오류') });
        renderChat(); scrollChat();
      });
  }
  function batonBlocked () {
    var r = S.settings.rules;
    if (r.stopAt80) {
      for (var i = 0; i < ['claude','codex','gemini'].length; i++) {
        var lim = S.limits[['claude','codex','gemini'][i]];
        if (lim && (lim.session >= 80 || lim.week >= 80)) {
          return '한도 보호 규칙에 걸려 자동 실행을 멈췄습니다 (' + AGENTS[['claude','codex','gemini'][i]].name + ' 한도 80% 이상). AI한도 탭에서 값을 조정하거나 규칙을 끄세요.';
        }
      }
    }
    var h = new Date().getHours();
    if (r.night && (h < 7)) return '야간 자동 실행 금지 규칙이 켜져 있어 지금은 실행하지 않습니다.';
    return '';
  }

  /* ---- 공유 DB (Supabase / Firebase) ---- */
  function dbPush (msg) {
    var db = S.settings.db; if (!db || db.type === 'none' || !db.url) return;
    var row = { id: msg.id, room: msg.room, from: msg.from, text: msg.text, ts: msg.ts };
    var p;
    if (db.type === 'supabase') {
      p = jfetch(db.url.replace(/\/+$/, '') + '/rest/v1/hq_messages', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', apikey: db.key, Authorization:'Bearer ' + db.key, Prefer:'resolution=merge-duplicates' },
        body: JSON.stringify(row)
      }, 10000);
    } else {
      p = jfetch(db.url.replace(/\/+$/, '') + '/hq/messages/' + msg.id + '.json', {
        method:'PUT', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(row)
      }, 10000);
    }
    p.catch(function () { if (conn.db === 'ok') setConn('db', 'fail'); });
  }
  function dbPull () {
    var db = S.settings.db; if (!db || db.type === 'none' || !db.url || conn.db !== 'ok') return;
    var p;
    if (db.type === 'supabase') {
      p = jfetch(db.url.replace(/\/+$/, '') + '/rest/v1/hq_messages?select=*&order=ts.asc&limit=200', {
        headers:{ apikey: db.key, Authorization:'Bearer ' + db.key }
      }, 10000).then(function (rows) { return Array.isArray(rows) ? rows : []; });
    } else {
      p = jfetch(db.url.replace(/\/+$/, '') + '/hq/messages.json', {}, 10000).then(function (obj) {
        return obj ? Object.keys(obj).map(function (k) { return obj[k]; }) : [];
      });
    }
    p.then(function (rows) {
      var added = false;
      rows.forEach(function (r) {
        if (!r || !ROOMS[r.room]) return;
        if (r.from && (AGENTS[r.from] || r.from === 'boss' || r.from === 'system')) {
          var m = addMsg(r.room, { id:r.id, from:r.from, text:r.text, ts:Number(r.ts) || Date.now(), via:'db', state:'sent' });
          if (m && m.__new !== false) added = true;
        }
      });
      if (added && (S.ui.tab === 'chat')) { renderChat(); scrollChat(); }
    }).catch(function () { if (conn.db === 'ok') setConn('db', 'fail'); });
  }
  function dbTest () {
    var db = S.settings.db;
    if (!db.url) { toast('DB URL을 입력하세요'); return Promise.resolve(false); }
    var p = db.type === 'supabase'
      ? jfetch(db.url.replace(/\/+$/, '') + '/rest/v1/hq_messages?select=id&limit=1', { headers:{ apikey: db.key, Authorization:'Bearer ' + db.key } }, 10000)
      : jfetch(db.url.replace(/\/+$/, '') + '/hq/messages.json?shallow=true', {}, 10000);
    return p.then(function () { setConn('db', 'ok'); setStatus('dbStatus', 'ok', '연결됨'); return true; })
      .catch(function (e) { setConn('db', 'fail'); setStatus('dbStatus', 'fail', '실패: ' + (e.message || 'CORS/권한 확인')); return false; });
  }
  function setStatus (id, state, text) {
    var el = $(id); if (!el) return;
    el.innerHTML = '<span class="dot ' + (state === 'ok' ? 'dot-green' : state === 'fail' ? 'dot-red' : 'dot-amber') + '"></span>' + esc(text);
  }

  /* ---------------- rendering : map ---------------- */
  function renderMap () {
    var on = AGENT_ORDER.filter(function (k) { return S.agents[k].on; }).length;
    $('readyCount').textContent = on;
    $('badgeOn').textContent = 'ON ' + on + '명';
    $('badgeRooms').textContent = ROOM_ORDER.length + '개 방 가동';
    var wrap = $('mapWrap');
    wrap.className = 'map-wrap style-' + S.ui.mapStyle + (S.ui.moving ? ' moving' : '');
    document.querySelectorAll('#mapStyleSeg .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-style') === S.ui.mapStyle);
    });
    var mt = $('movingToggle');
    mt.classList.toggle('on', !!S.ui.moving);
    mt.textContent = '✨ 움직임 ' + (S.ui.moving ? 'ON' : 'OFF');

    // room filter chips + highlight
    var flt = S.ui.mapFilter || null;
    $('mapFilters').innerHTML = ['<button class="mini-chip' + (!flt ? ' active' : '') + '" data-filter="" type="button">전체 방</button>']
      .concat(ROOM_ORDER.map(function (k) {
        var r = ROOMS[k];
        return '<button class="mini-chip' + (flt === k ? ' active' : '') + '" data-filter="' + k + '" type="button">' + r.emoji + ' ' + r.name + '</button>';
      })).join('');
    wrap.classList.toggle('focused', !!flt);
    document.querySelectorAll('.room-hl').forEach(function (h) {
      h.classList.toggle('on', !!flt && h.getAttribute('data-hl') === flt);
    });
    document.querySelectorAll('.room-pin').forEach(function (b) {
      b.classList.toggle('active', flt === b.getAttribute('data-room'));
    });
    if (flt) {
      var cnt = (S.msgs[flt] || []).length;
      var who = flt === 'command' ? '피클 · 클로드 · 코덱스' : flt === 'lounge' ? '그록봇 · 제미나이' : '전체 비서 소집';
      $('mapHint').textContent = ROOMS[flt].emoji + ' ' + ROOMS[flt].name + ' · ' + who + ' · 메시지 ' + cnt + '개 — 눌러서 들어가기';
    } else {
      $('mapHint').textContent = '핀을 누르면 그 방 회의실로 이동해요';
    }

    var layer = $('dotLayer');
    layer.innerHTML = AGENT_ORDER.map(function (k) {
      var a = AGENTS[k], p = DOT_POS[k], on = S.agents[k].on;
      return '<button class="dot-pin' + (on ? '' : ' off') + '" data-agent="' + k + '" type="button" ' +
        'style="left:' + p.left + '%;top:' + p.top + '%" aria-label="' + esc(a.name) + ' 정보">' +
        '<span aria-hidden="true">' + a.emoji + '</span></button>';
    }).join('');

    $('quickGrid').innerHTML = ROOM_ORDER.map(function (k) {
      var r = ROOMS[k], n = (S.msgs[k] || []).length;
      var members = k === 'command' ? '피클 · 클로드 · 코덱스' : k === 'lounge' ? '그록봇 · 제미나이' : '전체 비서 소집';
      return '<button class="quick-card" data-goroom="' + k + '" type="button">' +
        '<span class="qc-emoji">' + r.emoji + '</span><span><strong>' + r.name + '</strong>' +
        '<span>' + members + ' · 메시지 ' + n + '개</span></span></button>';
    }).join('');
  }

  function openAgentPop (key) {
    var a = AGENTS[key], p = DOT_POS[key], pop = $('agentPop');
    var on = S.agents[key].on;
    pop.innerHTML =
      '<div class="ap-top"><div class="ap-av">' + a.emoji + '</div>' +
      '<div><strong>' + esc(a.name) + '</strong><div class="ap-role">' + esc(S.agents[key].role || a.role) + '</div></div></div>' +
      '<div class="ap-meta"><span class="tag ' + a.modeTag + '">' + esc(a.mode) + '</span>' +
      '<span class="tag ' + (on ? 'green' : '') + '">' + (on ? 'ON' : 'OFF') + '</span>' +
      '<span class="tag">메시지 ' + countFrom(key) + '</span></div>' +
      '<div class="ap-btns"><button data-pop-room="' + key + '" class="primary" type="button">회의실로 부르기</button>' +
      '<button data-pop-toggle="' + key + '" type="button">' + (on ? 'OFF로' : 'ON으로') + '</button></div>';
    pop.hidden = false;
    pop.style.left = Math.min(88, Math.max(14, p.left)) + '%';
    pop.style.top = Math.max(14, p.top) + '%';
    document.querySelectorAll('.dot-pin').forEach(function (d) {
      d.classList.toggle('selected', d.getAttribute('data-agent') === key);
    });
  }
  function closeAgentPop () {
    $('agentPop').hidden = true;
    document.querySelectorAll('.dot-pin.selected').forEach(function (d) { d.classList.remove('selected'); });
  }
  function countFrom (key) {
    var n = 0;
    ROOM_ORDER.forEach(function (r) { (S.msgs[r] || []).forEach(function (m) { if (m.from === key) n++; }); });
    return n;
  }

  /* ---------------- rendering : chat ---------------- */
  function renderRooms () {
    $('roomChips').innerHTML = ROOM_ORDER.map(function (k) {
      var r = ROOMS[k];
      return '<button class="room-chip' + (S.ui.room === k ? ' active' : '') + '" data-room="' + k + '" type="button">' +
        r.emoji + ' ' + r.name + '</button>';
    }).join('');
    var on = AGENT_ORDER.filter(function (k) { return S.agents[k].on; }).length;
    $('roomLineText').textContent = ROOMS[S.ui.room].emoji + ' ' + ROOMS[S.ui.room].name + ' · ON ' + on + '명';
    renderPickleBadge();
  }
  function renderPickleBadge () {
    var waiting = S.pending.filter(function (p) { return p.status === 'waiting'; }).length;
    var b = $('pickleQueueBtn');
    if (b) b.textContent = '피클 대기 ' + waiting;
  }
  function renderChat () {
    var room = S.ui.room, list = $('chatList');
    var msgs = (S.msgs[room] || []).slice();
    var html = '';
    if (!msgs.length) {
      html = '<div class="chat-empty"><span class="ce-emoji">' + ROOMS[room].emoji + '</span>' +
        '<b>' + ROOMS[room].name + '</b>은 아직 조용해요.<br>아래에서 지시를 보내보세요.<br>' +
        '<span style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:12px">' +
        ['@피클 오늘 일정 정리해줘', '@그록봇 최신 AI 뉴스 3건', '@코덱스 이 화면 다크모드 추가'].map(function (t) {
          return '<button class="mini-chip" data-fill="' + esc(t) + '" type="button">' + esc(t) + '</button>';
        }).join('') + '</span></div>';
    } else {
      msgs.forEach(function (m) { html += bubble(m); });
    }
    var slot = $('confirmSlot');
    if (slot) {
      var waiting = room === 'command' ? S.pending.filter(function (p) { return p.status === 'waiting'; }) : [];
      if (waiting.length) {
        var it = waiting[0];
        slot.innerHTML = '<div class="confirm-card"><div class="cc-head">🔔 확인 카드 <em>피클이 실행 전에 대표님 확인을 기다려요' +
          (waiting.length > 1 ? ' · 외 ' + (waiting.length - 1) + '건' : '') + '</em></div>' +
          '<div class="cc-text">' + esc(it.text) + '</div><div class="cc-btns">' +
          '<button class="primary" data-approve="' + it.id + '" type="button">승인하고 진행</button>' +
          '<button data-hold="' + it.id + '" type="button">보류</button></div></div>';
      } else slot.innerHTML = '';
    }
    Object.keys(typing[room] || {}).forEach(function (key) {
      var a = AGENTS[key];
      html += '<div class="msg typing"><div class="avatar">' + a.emoji + '</div><div class="body">' +
        '<div class="meta"><strong>' + esc(a.name) + '</strong> <span>' + esc(a.role) + '</span></div>' +
        '<div class="bubble"><i></i><i></i><i></i></div></div></div>';
    });
    list.innerHTML = html;
  }
  function bubble (m) {
    if (m.from === 'system') {
      return '<div class="msg"><div class="avatar">⚠️</div><div class="body">' +
        '<div class="meta"><strong>시스템</strong><span>' + timeLabel(m.ts) + '</span></div>' +
        '<div class="bubble" style="background:#FCF3EE;border-color:#F0D9CF;font-size:13px">' + esc(m.text) + '</div></div></div>';
    }
    var a = m.from === 'boss' ? BOSS : AGENTS[m.from];
    if (!a) a = { name:m.from, emoji:'🙂', role:'' };
    var mine = m.from === 'boss';
    var tags = '';
    if (m.state === 'wait' || m.note) tags += '<span class="mstate wait">⏳ ' + esc(m.note || '대기 중') + '</span>';
    if (m.state === 'err') tags += '<span class="mstate err">오류</span>';
    if (m.demo) tags += '<span class="mstate demo">체험 응답</span>';
    if (m.via === 'webhook') tags += '<span class="mstate ok">웹훅</span>';
    if (m.via === 'baton') tags += '<span class="mstate ok">PC 실행</span>';
    if (m.via === 'bridge') tags += '<span class="mstate ok">브릿지</span>';
    if (m.via === 'db') tags += '<span class="mstate">DB 동기화</span>';
    return '<div class="msg' + (mine ? ' me' : '') + (m.state === 'wait' ? ' pending' : '') + '">' +
      '<div class="avatar">' + (a.emoji || '🙂') + '</div><div class="body">' +
      '<div class="meta"><strong>' + esc(a.name) + '</strong>' + (a.role ? '<span>' + esc(a.role) + '</span>' : '') +
      '<span>' + timeLabel(m.ts) + '</span></div>' +
      '<div class="bubble">' + esc(m.text) + '</div>' +
      (tags ? '<div class="meta" style="margin-top:6px">' + tags + '</div>' : '') +
      '</div></div>';
  }
  function scrollChat () {
    var list = $('chatList');
    if (list) requestAnimationFrame(function () { list.scrollTop = list.scrollHeight; });
  }
  function autosize (el) {
    el.style.height = 'auto';
    el.style.height = Math.min(150, el.scrollHeight) + 'px';
  }

  /* ---------------- rendering : tasks ---------------- */
  var LANES = [{ k:'todo', n:'대기', e:'⏳' }, { k:'doing', n:'진행중', e:'🔨' }, { k:'review', n:'리뷰', e:'🔍' }, { k:'done', n:'완료', e:'✅' }];

  function renderTasks () {
    $('folderChips').innerHTML = S.folders.map(function (f) {
      return '<span class="folder-chip">📁 ' + esc(f) + '<button data-delfolder="' + esc(f) + '" title="삭제" type="button">×</button></span>';
    }).join('') || '<span class="empty-note">폴더 없음</span>';
    $('cwdList').innerHTML = S.folders.map(function (f) { return '<option value="' + esc(f) + '">'; }).join('');
    $('taskOwner').innerHTML = AGENT_ORDER.map(function (k) {
      return '<option value="' + k + '">' + AGENTS[k].emoji + ' ' + AGENTS[k].name + '</option>';
    }).join('');

    $('taskBoard').innerHTML = LANES.map(function (lane) {
      var items = S.tasks.filter(function (t) { return t.status === lane.k; });
      return '<div class="lane"><div class="lane-head"><span>' + lane.e + ' ' + lane.n + '</span>' +
        '<span class="count">' + items.length + '</span></div>' +
        (items.length ? items.map(taskCard).join('') : '<div class="empty-note">비어 있음</div>') +
        '</div>';
    }).join('');
  }
  function taskCard (t) {
    var a = AGENTS[t.owner] || { emoji:'🙂', name:t.owner };
    var idx = LANES.findIndex(function (l) { return l.k === t.status; });
    return '<div class="task-card' + (t.status === 'done' ? ' done' : '') + '">' +
      '<div class="tc-title">' + esc(t.title) + '</div>' +
      '<div class="tc-meta"><span class="tag">' + a.emoji + ' ' + esc(a.name) + '</span>' +
      (t.cwd ? '<span class="tag">📁</span>' : '') + '</div>' +
      (t.cwd ? '<div class="tc-cwd">' + esc(t.cwd) + '</div>' : '') +
      '<div class="tc-actions">' +
      '<button data-tpass="' + t.id + '" type="button" title="담당 AI에게 일을 넘깁니다">🪄 바통 터치</button>' +
      '</div>' +
      '<div class="tc-actions">' +
      (idx > 0 ? '<button data-tmove="' + t.id + '" data-dir="-1" type="button">←</button>' : '') +
      '<button data-tedit="' + t.id + '" type="button">수정</button>' +
      (idx < LANES.length - 1 ? '<button data-tmove="' + t.id + '" data-dir="1" type="button">→</button>' : '') +
      '<button data-tdel="' + t.id + '" type="button">삭제</button>' +
      '</div></div>';
  }

  /* ---------------- rendering : agents ---------------- */
  function renderAgents () {
    var on = AGENT_ORDER.filter(function (k) { return S.agents[k].on; }).length;
    $('agentsOn').textContent = 'ON ' + on + '명';
    $('agentGrid').innerHTML = AGENT_ORDER.map(function (k) {
      var a = AGENTS[k], st = S.agents[k], isOn = st.on;
      var integration = k === 'pickle' ? (conn.bridge === 'ok' ? '자동 확인 켜짐' : '연결 전 (체험 응답)')
        : k === 'grok' ? (S.settings.grokUrl ? (conn.grok === 'ok' ? '실시간 연결됨' : '연결 주소 등록됨') : '연결 전 (체험 응답)')
        : (conn.bridge === 'ok' ? 'PC 실행 준비됨' : '연결 전 (체험 응답)');
      return '<div class="agent-card" style="--agent:' + a.color + '">' +
        '<div class="agent-top"><div class="agent-av">' + a.emoji + '</div>' +
        '<div class="agent-id"><strong>' + a.name + '</strong>' +
        '<span class="tag ' + (k === 'pickle' ? 'green' : '') + '" style="margin-left:6px">' + (k === 'pickle' ? '팀장 AI' : '담당 AI') + '</span>' +
        '<div class="a-role">' + esc(st.role) + '</div>' +
        '<div class="a-mode"><span class="tag ' + a.modeTag + '">' + esc(a.mode) + '</span> ' +
        '<span class="tag ' + (isOn ? 'green' : '') + '">' + (isOn ? 'ON' : 'OFF') + '</span></div></div>' +
        '<div class="switch' + (isOn ? ' on' : '') + '" data-toggle="' + k + '" role="switch" aria-checked="' + isOn + '" tabindex="0" aria-label="' + a.name + ' 상태 전환"></div></div>' +
        '<div class="agent-body">' +
        '<div class="agent-row"><span>연동 방식</span><span class="val">' + esc(a.mode) + '</span></div>' +
        '<div class="agent-row"><span>현재 상태</span><span class="val">' + (isOn ? 'ON' : 'OFF') + ' · ' + esc(integration) + '</span></div>' +
        '<div class="agent-row"><span>최근 메시지</span><span class="val">' + countFrom(k) + '건</span></div>' +
        '<p class="hint" style="margin:0">' + esc(a.desc) + '</p>' +
        '<div class="role-edit"><input data-role-input="' + k + '" value="' + esc(st.role) + '" placeholder="역할을 적어주세요" maxlength="60" aria-label="' + a.name + ' 역할">' +
        '<button class="btn-ghost" data-role-save="' + k + '" type="button">저장</button></div>' +
        '<div class="agent-actions"><button data-agent-room="' + k + '" type="button">회의실에서 부르기</button>' +
        '<button class="primary" data-agent-test="' + k + '" type="button">연동 테스트</button></div>' +
        '</div></div>';
    }).join('');
  }

  /* ---------------- rendering : limits ---------------- */
  function renderLimits () {
    $('limitGrid').innerHTML = ['claude','codex','gemini'].map(function (k) {
      var a = AGENTS[k], lim = S.limits[k] || { session:0, week:0, reset:'' };
      return '<div class="limit-card"><div class="limit-head"><div class="lh-av">' + a.emoji + '</div>' +
        '<div><strong>' + a.name + '</strong><span>' + esc(a.mode) + ' · 수동 기록</span></div></div>' +
        gauge(k, 'session', '세션 한도', lim.session) + gauge(k, 'week', '주간 한도', lim.week) +
        '<p class="hint" style="margin-top:2px">' + esc(lim.reset || '') + '</p></div>';
    }).join('');

    $('ruleList').innerHTML = RULES.map(function (r) {
      var on = !!S.settings.rules[r.key];
      return '<div class="rule"><div class="r-txt"><strong>' + r.title + '</strong><small>' + r.desc + '</small></div>' +
        '<div class="switch' + (on ? ' on' : '') + '" data-rule="' + r.key + '" role="switch" aria-checked="' + on + '" tabindex="0" aria-label="' + r.title + '"></div></div>';
    }).join('');

    $('demoToggles').innerHTML = [
      ['pickle','피클 체험 응답 (5분 대기 흉내)'],
      ['grok','그록봇 체험 응답'],
      ['baton','클로드·코덱스·제미나이 체험 응답']
    ].map(function (d) {
      var on = !!S.settings.demo[d[0]];
      return '<div class="toggle-line"><span>' + d[1] + '</span><div class="switch' + (on ? ' on' : '') +
        '" data-demo="' + d[0] + '" role="switch" aria-checked="' + on + '" tabindex="0" aria-label="' + d[1] + '"></div></div>';
    }).join('');

    $('bridgeUrl').value = S.settings.bridgeUrl || '';
    $('grokUrl').value = S.settings.grokUrl || '';
    $('grokToken').value = S.settings.grokToken || '';
    $('dbType').value = (S.settings.db && S.settings.db.type) || 'none';
    $('dbUrl').value = (S.settings.db && S.settings.db.url) || '';
    $('dbKey').value = (S.settings.db && S.settings.db.key) || '';
    $('dbKeyField').style.display = (S.settings.db && S.settings.db.type === 'supabase') ? '' : 'none';
    setStatus('bridgeStatus', conn.bridge === 'ok' ? 'ok' : conn.bridge === 'fail' ? 'fail' : 'idle',
      conn.bridge === 'ok' ? '연결됨 — ' + bridgeBase() : conn.bridge === 'fail' ? '연결 안 됨' : '확인 전');
    setStatus('grokStatus', conn.grok === 'ok' ? 'ok' : conn.grok === 'fail' ? 'fail' : 'idle',
      S.settings.grokUrl ? (conn.grok === 'ok' ? '웹훅 응답 정상' : conn.grok === 'fail' ? '웹훅 호출 실패' : 'URL 등록됨') : 'URL 미등록');
    setStatus('dbStatus', conn.db === 'ok' ? 'ok' : conn.db === 'fail' ? 'fail' : 'idle',
      conn.db === 'ok' ? '동기화 연결됨' : conn.db === 'fail' ? '연결 실패' : '확인 전');
  }
  function gauge (key, kind, label, val) {
    val = Math.max(0, Math.min(100, Number(val) || 0));
    var cls = val >= 80 ? 'danger' : val >= 60 ? 'warn' : '';
    return '<div class="gauge"><div class="gauge-top"><span>' + label + '</span><span class="pct">' + val + '%</span></div>' +
      '<div class="bar ' + cls + '"><i style="width:' + val + '%"></i></div>' +
      '<input type="range" min="0" max="100" step="1" value="' + val + '" data-limit="' + key + '" data-kind="' + kind + '" aria-label="' + AGENTS[key].name + ' ' + label + '">' +
      '</div>';
  }

  /* ---------------- rendering : memos ---------------- */
  function renderMemos () {
    $('factList').innerHTML = memoItems('facts');
    $('orderList').innerHTML = memoItems('orders');
  }
  function memoItems (kind) {
    var arr = S.memos[kind] || [];
    if (!arr.length) return '<div class="empty-note">아직 없어요. 첫 메모를 남겨보세요.</div>';
    return arr.map(function (m) {
      return '<div class="memo-item" data-memo="' + m.id + '" data-kind="' + kind + '">' +
        '<div class="mi-text" data-memo-text="' + m.id + '">' + esc(m.text) + '</div>' +
        '<div class="mi-foot"><span>' + dateLabel(m.ts) + '</span><span class="mi-btns">' +
        '<button data-memo-edit="' + m.id + '" type="button">수정</button>' +
        '<button data-memo-del="' + m.id + '" type="button">삭제</button></span></div></div>';
    }).join('');
  }

  /* ---------------- tab / pane ---------------- */
  function isSplit () {
    return window.matchMedia && window.matchMedia('(min-width:1024px)').matches;
  }
  function go (tab) {
    S.ui.tab = tab; save();
    var split = isSplit() && (tab === 'map' || tab === 'chat');
    var main = document.querySelector('main');
    if (main) main.classList.toggle('split', split);
    document.querySelectorAll('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.pane').forEach(function (p) {
      var active = p.id === 'pane-' + tab || (split && (p.id === 'pane-map' || p.id === 'pane-chat'));
      p.classList.toggle('active', active);
    });
    if (tab === 'map') renderMap();
    if (tab === 'chat') { renderRooms(); renderChat(); scrollChat(); }
    if (tab === 'tasks') renderTasks();
    if (tab === 'agents') renderAgents();
    if (tab === 'limits') renderLimits();
    if (tab === 'memos') renderMemos();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    closeAgentPop();
  }
  function goRoom (room) {
    S.ui.room = room; save();
    if (isSplit() && (S.ui.tab === 'map' || S.ui.tab === 'chat')) {
      go(S.ui.tab); return;   // 양쪽 패널이 함께 보이므로 탭을 바꾸지 않습니다
    }
    go('chat');
  }

  /* ---------------- events ---------------- */
  function bind () {
    $('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab'); if (b) go(b.getAttribute('data-tab'));
    });
    $('connPill').addEventListener('click', function () { go('limits'); });

    /* map */
    $('mapStyleSeg').addEventListener('click', function (e) {
      var b = e.target.closest('.seg-btn'); if (!b) return;
      S.ui.mapStyle = b.getAttribute('data-style'); save(); renderMap();
    });
    $('mapFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-filter]'); if (!b) return;
      var f = b.getAttribute('data-filter') || null;
      S.ui.mapFilter = (S.ui.mapFilter === f) ? null : f;
      save(); renderMap();
    });
    $('mapHint').addEventListener('click', function () { if (S.ui.mapFilter) goRoom(S.ui.mapFilter); });
    $('movingToggle').addEventListener('click', function () {
      S.ui.moving = !S.ui.moving; save(); renderMap();
      toast('움직임 ' + (S.ui.moving ? 'ON' : 'OFF'));
    });
    $('mapWrap').addEventListener('click', function (e) {
      var pin = e.target.closest('.room-pin');
      if (pin) { goRoom(pin.getAttribute('data-room')); return; }
      var dot = e.target.closest('.dot-pin');
      if (dot) {
        var k = dot.getAttribute('data-agent');
        if (!$('agentPop').hidden && $('agentPop').getAttribute('data-for') === k) { closeAgentPop(); return; }
        openAgentPop(k); $('agentPop').setAttribute('data-for', k); return;
      }
      if (!e.target.closest('.agent-pop')) closeAgentPop();
    });
    $('agentPop').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-pop-room')) { goRoom('command'); }
      if (b.hasAttribute('data-pop-toggle')) toggleAgent(b.getAttribute('data-pop-toggle'));
    });
    $('quickGrid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-goroom]'); if (b) goRoom(b.getAttribute('data-goroom'));
    });

    /* chat */
    $('roomChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-room]'); if (!b) return;
      S.ui.room = b.getAttribute('data-room'); save(); renderRooms(); renderChat(); scrollChat();
    });
    $('senderChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sender]'); if (!b) return;
      S.ui.sender = b.getAttribute('data-sender'); save(); renderSenders();
    });
    $('mentionChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mention]'); if (!b) return;
      var input = $('chatInput'), v = b.getAttribute('data-mention') + ' ';
      var start = input.selectionStart || input.value.length;
      input.value = input.value.slice(0, start) + v + input.value.slice(input.selectionEnd || start);
      input.focus(); input.selectionStart = input.selectionEnd = (start + v.length);
      autosize(input);
    });
    $('chatList').addEventListener('click', function (e) {
      var f = e.target.closest('[data-fill]'); if (!f) return;
      var input = $('chatInput'); input.value = f.getAttribute('data-fill') + ' '; input.focus(); autosize(input);
    });
    document.addEventListener('click', function (e) {
      var ap = e.target.closest('[data-approve]'), hd = e.target.closest('[data-hold]');
      if (!ap && !hd) return;
      var id = (ap || hd).getAttribute(ap ? 'data-approve' : 'data-hold');
      var it = S.pending.find(function (p) { return p.id === id; });
      if (!it) return;
      if (ap) {
        it.status = 'approved'; save(); renderPickleBadge();
        var m = addMsg('command', { from:'pickle', ts:Date.now(), state:'ok', via:'local', note:'확인 카드 승인',
          text:'확인 카드 승인 받았습니다, 대표님. 바로 진행하고 결과를 올리겠습니다.' });
        renderChat(); scrollChat(); mirror(m); toast('승인했어요 — 피클이 진행합니다');
      } else {
        it.status = 'held'; save(); renderPickleBadge();
        renderChat(); toast('보류했어요 — 피클은 실행하지 않습니다');
      }
    });
    $('sendBtn').addEventListener('click', send);
    $('chatInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    $('chatInput').addEventListener('input', function (e) { autosize(e.target); });
    $('clearRoomBtn').addEventListener('click', function () {
      var room = S.ui.room;
      if (!(S.msgs[room] || []).length) { toast('비울 대화가 없어요'); return; }
      if (!confirm(ROOMS[room].name + ' 대화 ' + S.msgs[room].length + '개를 지울까요? 되돌릴 수 없어요.')) return;
      S.msgs[room] = []; save(); renderChat(); toast('대화를 비웠어요');
    });
    $('pickleQueueBtn').addEventListener('click', function () {
      var waiting = S.pending.filter(function (p) { return p.status === 'waiting'; });
      if (!waiting.length) { toast('피클 대기열이 비어 있어요'); return; }
      go('chat');
      toast('피클 대기 ' + waiting.length + '건 · 5분 주기로 확인합니다');
    });

    /* tasks */
    $('taskForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var title = $('taskTitle').value.trim(); if (!title) return;
      S.tasks.push({ id:uid(), title:title, owner:$('taskOwner').value, status:$('taskStatus').value,
        cwd:$('taskCwd').value.trim(), ts:Date.now() });
      $('taskTitle').value = '';
      save(); renderTasks(); toast('작업을 등록했어요');
    });
    $('addFolderBtn').addEventListener('click', function () {
      var v = prompt('작업 폴더(cwd) 경로를 입력하세요', '~/projects/');
      if (!v) return;
      v = v.trim(); if (!v) return;
      if (S.folders.indexOf(v) < 0) S.folders.push(v);
      save(); renderTasks(); toast('폴더를 추가했어요');
    });
    $('folderChips').addEventListener('click', function (e) {
      var d = e.target.closest('[data-delfolder]'); if (!d) return;
      var f = d.getAttribute('data-delfolder');
      S.folders = S.folders.filter(function (x) { return x !== f; });
      save(); renderTasks();
    });
    $('taskBoard').addEventListener('click', function (e) {
      var mv = e.target.closest('[data-tmove]');
      if (mv) {
        var t = S.tasks.find(function (x) { return x.id === mv.getAttribute('data-tmove'); });
        if (!t) return;
        var i = LANES.findIndex(function (l) { return l.k === t.status; });
        var ni = Math.max(0, Math.min(LANES.length - 1, i + Number(mv.getAttribute('data-dir'))));
        t.status = LANES[ni].k; save(); renderTasks(); return;
      }
      var ps = e.target.closest('[data-tpass]');
      if (ps) {
        var tp = S.tasks.find(function (x) { return x.id === ps.getAttribute('data-tpass'); });
        if (!tp) return;
        var owner = AGENTS[tp.owner] ? AGENTS[tp.owner].name : tp.owner;
        var line = '@' + owner + ' [바통 터치] "' + tp.title + '"' + (tp.cwd ? ' — 작업 폴더 ' + tp.cwd : '') + ' 시작 전에 "실행하겠습니다" 먼저 보고해 주세요.';
        S.ui.room = 'command'; S.ui.sender = 'boss';
        addMsg('command', { from:'boss', text: line, ts: Date.now(), state:'sent', via:'local' });
        if (tp.status === 'todo') tp.status = 'doing';
        save(); toast(owner + '에게 바통을 넘겼어요'); goRoom('command');
        setTimeout(function () { dispatch(tp.owner, line, 'command'); }, 500);
        return;
      }
      var ed = e.target.closest('[data-tedit]');
      if (ed) {
        var t2 = S.tasks.find(function (x) { return x.id === ed.getAttribute('data-tedit'); });
        if (!t2) return;
        var nt = prompt('작업 제목', t2.title); if (nt === null) return;
        t2.title = nt.trim() || t2.title; save(); renderTasks(); return;
      }
      var del = e.target.closest('[data-tdel]');
      if (del) {
        var id = del.getAttribute('data-tdel');
        var t3 = S.tasks.find(function (x) { return x.id === id; });
        if (!t3) return;
        if (!confirm('"' + t3.title + '" 작업을 삭제할까요?')) return;
        S.tasks = S.tasks.filter(function (x) { return x.id !== id; });
        save(); renderTasks(); toast('삭제했어요');
      }
    });

    /* agents */
    $('agentGrid').addEventListener('click', function (e) {
      var sw = e.target.closest('[data-toggle]');
      if (sw) { toggleAgent(sw.getAttribute('data-toggle')); return; }
      var sv = e.target.closest('[data-role-save]');
      if (sv) {
        var k = sv.getAttribute('data-role-save');
        var inp = document.querySelector('[data-role-input="' + k + '"]');
        S.agents[k].role = (inp.value || '').trim() || AGENTS[k].role;
        save(); renderAgents(); toast(AGENTS[k].name + ' 역할을 저장했어요'); return;
      }
      var rm = e.target.closest('[data-agent-room]');
      if (rm) { goRoom('command'); $('chatInput').value = '@' + AGENTS[rm.getAttribute('data-agent-room')].name + ' '; $('chatInput').focus(); return; }
      var ts = e.target.closest('[data-agent-test]');
      if (ts) { testAgent(ts.getAttribute('data-agent-test')); }
    });

    /* limits + settings */
    $('limitGrid').addEventListener('input', function (e) {
      var r = e.target.closest('[data-limit]'); if (!r) return;
      var k = r.getAttribute('data-limit'), kind = r.getAttribute('data-kind');
      S.limits[k][kind] = Number(r.value); save();
      var card = r.closest('.gauge');
      card.querySelector('.pct').textContent = r.value + '%';
      var bar = card.querySelector('.bar');
      bar.className = 'bar ' + (r.value >= 80 ? 'danger' : r.value >= 60 ? 'warn' : '');
      bar.querySelector('i').style.width = r.value + '%';
    });
    $('ruleList').addEventListener('click', function (e) {
      var sw = e.target.closest('[data-rule]'); if (!sw) return;
      var k = sw.getAttribute('data-rule');
      S.settings.rules[k] = !S.settings.rules[k]; save(); renderLimits();
    });
    $('demoToggles').addEventListener('click', function (e) {
      var sw = e.target.closest('[data-demo]'); if (!sw) return;
      var k = sw.getAttribute('data-demo');
      S.settings.demo[k] = !S.settings.demo[k]; save(); renderLimits();
    });
    $('bridgeSave').addEventListener('click', function () {
      S.settings.bridgeUrl = $('bridgeUrl').value.trim(); save(); toast('브릿지 주소를 저장했어요'); health();
    });
    $('bridgeTest').addEventListener('click', function () {
      S.settings.bridgeUrl = $('bridgeUrl').value.trim(); save(); health();
    });
    $('grokSave').addEventListener('click', function () {
      S.settings.grokUrl = $('grokUrl').value.trim();
      S.settings.grokToken = $('grokToken').value.trim(); save(); toast('웹훅 설정을 저장했어요');
    });
    $('grokTest').addEventListener('click', function () { testGrok(); });
    $('dbSave').addEventListener('click', function () {
      S.settings.db = { type:$('dbType').value, url:$('dbUrl').value.trim(), key:$('dbKey').value.trim() };
      save(); $('dbKeyField').style.display = S.settings.db.type === 'supabase' ? '' : 'none';
      toast('DB 설정을 저장했어요');
    });
    $('dbTest').addEventListener('click', function () {
      S.settings.db = { type:$('dbType').value, url:$('dbUrl').value.trim(), key:$('dbKey').value.trim() };
      save(); dbTest();
    });
    $('dbType').addEventListener('change', function () {
      $('dbKeyField').style.display = $('dbType').value === 'supabase' ? '' : 'none';
    });
    $('exportBtn').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(S, null, 2)], { type:'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'agents-office-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
      toast('JSON으로 내보냈어요');
    });
    $('resetBtn').addEventListener('click', function () {
      if (!confirm('대화·작업·메모를 모두 지우고 처음 상태로 돌릴까요? 되돌릴 수 없어요.')) return;
      localStorage.removeItem(KEY); S = defaults(); save();
      renderAll(); toast('초기화했어요');
    });

    /* memos */
    $('factAdd').addEventListener('click', function () { addMemo('facts', 'factInput'); });
    $('orderAdd').addEventListener('click', function () { addMemo('orders', 'orderInput'); });
    ['factInput','orderInput'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          addMemo(id === 'factInput' ? 'facts' : 'orders', id);
        }
      });
    });
    document.querySelector('.memo-grid').addEventListener('click', function (e) {
      var ed = e.target.closest('[data-memo-edit]');
      if (ed) {
        var item = ed.closest('.memo-item'), kind = item.getAttribute('data-kind'), id = item.getAttribute('data-memo');
        var m = S.memos[kind].find(function (x) { return x.id === id; });
        var box = item.querySelector('.mi-text');
        box.innerHTML = '<textarea>' + esc(m.text) + '</textarea><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:6px">' +
          '<button class="btn-ghost" data-memo-cancel type="button">취소</button>' +
          '<button class="btn-primary" data-memo-save type="button">저장</button></div>';
        return;
      }
      var sv = e.target.closest('[data-memo-save]');
      if (sv) {
        var item2 = sv.closest('.memo-item'), kind2 = item2.getAttribute('data-kind'), id2 = item2.getAttribute('data-memo');
        var m2 = S.memos[kind2].find(function (x) { return x.id === id2; });
        var ta = item2.querySelector('textarea');
        m2.text = (ta.value || '').trim() || m2.text; m2.ts = Date.now(); save(); renderMemos(); toast('수정했어요');
        return;
      }
      if (e.target.closest('[data-memo-cancel]')) { renderMemos(); return; }
      var del = e.target.closest('[data-memo-del]');
      if (del) {
        var item3 = del.closest('.memo-item'), kind3 = item3.getAttribute('data-kind'), id3 = item3.getAttribute('data-memo');
        if (!confirm('이 메모를 삭제할까요?')) return;
        S.memos[kind3] = S.memos[kind3].filter(function (x) { return x.id !== id3; });
        save(); renderMemos(); toast('삭제했어요');
      }
    });
  }

  function addMemo (kind, inputId) {
    var el = $(inputId), v = (el.value || '').trim();
    if (!v) { el.focus(); return; }
    S.memos[kind].unshift({ id:uid(), text:v, ts:Date.now() });
    el.value = ''; save(); renderMemos(); toast(kind === 'facts' ? '사실을 남겼어요' : '지시사항을 남겼어요');
  }
  function toggleAgent (k) {
    S.agents[k].on = !S.agents[k].on; save();
    renderMap(); renderAgents(); renderRooms();
    toast(AGENTS[k].name + ' ' + (S.agents[k].on ? 'ON' : 'OFF'));
  }
  function testAgent (k) {
    if (k === 'grok') { testGrok(); return; }
    if (k === 'pickle') {
      health(false).then(function (ok) {
        toast(ok ? '피클 대기열 브릿지 연결됨 — pickle-poll.js를 켜두세요' : '브릿지 미연결 — 5분 폴링은 브릿지가 필요해요');
      });
      return;
    }
    health(false).then(function (ok) {
      if (!ok) { toast(AGENTS[k].name + ' 실행에는 PC의 실행 엔진(브릿지)이 필요해요'); return; }
      postBridge('/api/baton/ping', { agent:k }, 15000).then(function (r) {
        toast(AGENTS[k].name + ' CLI: ' + (r && r.ok ? '사용 가능' : '응답 확인 필요'));
      }).catch(function () { toast(AGENTS[k].name + ' CLI 응답 없음 — 설치·로그인 확인'); });
    });
  }
  function testGrok () {
    S.settings.grokUrl = $('grokUrl').value.trim();
    S.settings.grokToken = $('grokToken').value.trim(); save();
    if (!S.settings.grokUrl) { setStatus('grokStatus', 'fail', 'URL을 먼저 입력하세요'); toast('웹훅 URL이 필요해요'); return; }
    var headers = { 'Content-Type':'application/json' };
    if (S.settings.grokToken) headers.Authorization = 'Bearer ' + S.settings.grokToken;
    setStatus('grokStatus', 'idle', '보내는 중…');
    jfetch(S.settings.grokUrl, { method:'POST', headers:headers,
      body: JSON.stringify({ source:'agents-office', room:'test', from:'택권', text:'연결 테스트입니다. 이 메시지가 보이면 성공!', ts:new Date().toISOString() })
    }, 12000).then(function (r) {
      setConn('grok', 'ok'); setStatus('grokStatus', 'ok', '테스트 발송 성공');
      toast('그록봇 웹훅으로 보냈어요');
      if (S.ui.tab === 'limits') renderLimits();
    }).catch(function (e) {
      setConn('grok', 'fail'); setStatus('grokStatus', 'fail', '실패: ' + (e.message || '')); 
    });
  }

  function renderSenders () {
    var rows = [BOSS].concat(AGENT_ORDER.map(function (k) { return AGENTS[k]; }));
    $('senderChips').innerHTML = rows.map(function (a) {
      return '<button class="sender-chip' + (S.ui.sender === a.key ? ' active' : '') + '" data-sender="' + a.key + '" type="button">' +
        a.emoji + ' ' + a.name + '</button>';
    }).join('');
    $('mentionChips').innerHTML =
      '<button class="mention-chip" data-mention="@all" type="button">@all</button>' +
      AGENT_ORDER.map(function (k) {
        return '<button class="mention-chip" data-mention="@' + AGENTS[k].name + '" type="button">@' + AGENTS[k].name + '</button>';
      }).join('');
  }

  function renderAll () {
    renderConn(); renderSenders(); renderMap(); renderRooms(); renderChat(); renderTasks(); renderAgents(); renderLimits(); renderMemos();
    document.querySelectorAll('.tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === S.ui.tab); });
    var split = isSplit() && (S.ui.tab === 'map' || S.ui.tab === 'chat');
    var main = document.querySelector('main'); if (main) main.classList.toggle('split', split);
    document.querySelectorAll('.pane').forEach(function (p) {
      p.classList.toggle('active', p.id === 'pane-' + S.ui.tab || (split && (p.id === 'pane-map' || p.id === 'pane-chat')));
    });
  }

  /* ---------------- boot ---------------- */
  function boot () {
    bind();
    renderAll();
    autosize($('chatInput'));
    // background probes (silent)
    if (bridgeBase()) health(true);
    if (S.settings.db && S.settings.db.type !== 'none' && S.settings.db.url) dbTest();
    // bridge: is this page served by the bridge itself?
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port === '4100') {
      S.settings.bridgeUrl = location.origin; save();
    }
    // poll shared sources
    setInterval(function () {
      if (conn.bridge === 'ok') pollBridge();
      if (conn.db === 'ok') dbPull();
    }, 9000);
    setInterval(function () { renderConn(); }, 15000);
    var lastSplit = isSplit();
    window.addEventListener('resize', function () {
      var now = isSplit();
      if (now !== lastSplit) { lastSplit = now; go(S.ui.tab); }
    });
    renderConn();
  }

  /* pull messages other agents wrote into the bridge store */
  function pollBridge () {
    var room = S.ui.room;
    jfetch(bridgeBase() + '/api/messages?limit=100', {}, 8000).then(function (r) {
      var rows = (r && (r.messages || r.data || r)) || [];
      if (!Array.isArray(rows)) return;
      var added = false;
      rows.forEach(function (x) {
        if (!x || !ROOMS[x.room]) return;
        var exists = (S.msgs[x.room] || []).some(function (m) { return m.id === x.id; });
        if (exists) return;
        addMsg(x.room, { id:x.id, from:x.from, text:x.text, ts:Number(x.ts) || Date.now(), via:'bridge' });
        added = true;
      });
      if (added) { renderChat(); scrollChat(); }
    }).catch(function () { setConn('bridge', 'fail'); });
  }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();

  /* test / debug hook */
  window.__office = { state: S, go: go, send: send, dispatch: dispatch, health: health, conn: conn,
    keys: AGENT_ORDER, rooms: ROOM_ORDER, save: save };
})();

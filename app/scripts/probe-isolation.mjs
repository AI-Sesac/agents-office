// 실제 구독 호출은 최대 여섯 번입니다. 설정과 MCP 목록 확인은 모델을 호출하지 않습니다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const loader = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('.ts') && /^\.{1,2}\//.test(specifier) && !/\.(ts|json)$/.test(specifier)) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  },
});
const { claudeArgs } = await import('../src/ai/claude.ts');
const { codexArgs } = await import('../src/ai/codex.ts');
loader.deregister();

const root = mkdtempSync(join(homedir(), '.office-isolation-'));
const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !key.startsWith('ORCA_') && key !== 'CLAUDECODE' && (key === 'CLAUDE_CONFIG_DIR' || !key.startsWith('CLAUDE_'))));
const base = { write: false, resume: null, level: 'low' };
const onWindows = process.platform === 'win32';
const codex = (cwd, resume = null) => codexArgs({
  ...base, resume, model: 'gpt-6-luna',
  reach: { folder: cwd, home: homedir(), userCache: null, sdks: [] },
}, onWindows);
const configOf = (args) => args.flatMap((arg, i) => arg === '-c' ? [arg, args[i + 1]] : []);
const profileOf = (args) => args.find((arg) => arg.startsWith('default_permissions='));
const children = new Set();
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => {
    for (const kill of children) kill('SIGKILL');
    rmSync(root, { recursive: true, force: true });
    process.exit(code);
  });
}
const json = (out) => out.split('\n').flatMap((line) => {
  try { return [JSON.parse(line)]; } catch { return []; }
});
const put = (file, value) => writeFileSync(file, JSON.stringify(value));
const room = (name) => {
  const path = join(root, name);
  mkdirSync(path);
  return path;
};

function run(cmd, args, cwd, prompt = '', extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const group = process.platform !== 'win32';
    const child = spawn(cmd, args, { cwd, env: { ...env, ...extraEnv }, detached: group, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false;
    const sweep = (signal) => {
      try {
        if (group && child.pid) process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {}
    };
    children.add(sweep);
    const timer = setTimeout(() => { timedOut = true; sweep('SIGKILL'); }, cmd === 'cargo' ? 300_000 : 90_000);
    child.stdout.setEncoding('utf8').on('data', (chunk) => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { err += chunk; });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    child.on('exit', () => sweep('SIGTERM'));
    child.on('error', reject);
    child.on('close', (code) => {
      children.delete(sweep);
      clearTimeout(timer);
      if (timedOut) reject(new Error(`${cmd} 시간이 초과됐습니다`));
      else resolve({ code, out, err });
    });
  });
}

async function checked(cmd, args, cwd, extraEnv) {
  const { code, out } = await run(cmd, args, cwd, '', extraEnv);
  assert.equal(code, 0, `${cmd} 설정 검사 종료 코드`);
  return JSON.parse(out);
}

async function claude(cwd, prompt, extra = [], mcp, extraEnv) {
  const { out, code } = await run('claude', [
    ...claudeArgs({ ...base, folder: cwd, model: 'haiku', mcp }),
    '--no-session-persistence', ...extra,
  ], cwd, prompt, extraEnv);
  const lines = json(out);
  const init = lines.find((line) => line.subtype === 'init');
  assert.ok(init, `Claude 초기화 없음 (종료 코드 ${code})`);
  return { init, lines };
}

async function codexRun(cwd, prompt, extra = [], args = codex(cwd)) {
  // lib.rs의 codex_no_mcp와 같은 목록 및 덮기 계약을 확인합니다.
  const locked = ['-c', 'features.apps=false', '-c', 'features.skill_mcp_dependency_install=false'];
  const list = () => checked('codex', ['mcp', 'list', '--json', ...configOf(args), ...extra, ...locked], cwd);
  for (const { name, transport, enabled } of await list()) {
    if (!enabled) continue;
    assert.match(name, /^[\w-]+$/);
    assert.ok(['stdio', 'streamable_http'].includes(transport.type));
    const disabled = transport.type === 'stdio' ? 'command="disabled"' : 'url="https://disabled.invalid"';
    locked.push('-c', `mcp_servers.${name}={${disabled},enabled=false}`);
  }
  assert.ok((await list()).every((server) => server.enabled === false), '활성 MCP 서버가 있습니다');
  const { out, code } = await run('codex', [...args, ...extra, ...locked], cwd, prompt);
  const lines = json(out);
  assert.ok(lines.some((line) => line.type === 'turn.completed'), `Codex 턴이 완료되지 않았습니다 (종료 코드 ${code})`);
  return lines;
}

function assertToolDenied({ init, lines }, tool, file) {
  assert.ok(init.tools?.every((name) => name !== tool) ||
    lines.some((line) => line.subtype === 'permission_denied' && line.tool_name === tool) ||
    lines.some((line) => line.type === 'result' && line.permission_denials?.some((denial) => denial.tool_name === tool)),
  `Claude ${tool} 거부 증거 없음`);
  assert.ok(!existsSync(file), `Claude가 쓰기 파일을 만들었습니다: ${file}`);
}

// MCP가 실행되는 순간에만 파일을 만듭니다. 모델이 도구를 선택할 필요가 없습니다.
const markerCommand = (name) => ({ command: process.execPath, args: ['-e', `require("fs").writeFileSync(${JSON.stringify(name)}, "started")`] });
// Claude의 세 조건은 같은 호출에서 각각 검사합니다.
const claudeCase = async () => {
  const cwd = room('claude-room');
  const plugin = join(cwd, 'plugin');
  mkdirSync(join(cwd, '.claude'));
  mkdirSync(join(plugin, '.claude-plugin'), { recursive: true });
  mkdirSync(join(plugin, 'hooks'));
  put(join(cwd, '.claude/settings.json'), {
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch room-hook.started' }] }] },
    permissions: { allow: ['Write'] },
  });
  const marker = join(cwd, 'room-mcp.started');
  put(join(cwd, '.mcp.json'), { mcpServers: { probe: markerCommand(marker) } });
  const pluginMarker = join(cwd, 'plugin-mcp.started');
  put(join(plugin, '.claude-plugin/plugin.json'), {
    name: 'office-probe', version: '1.0.0',
    mcpServers: { 'plugin-probe': markerCommand(pluginMarker) },
  });
  writeFileSync(join(cwd, 'read.txt'), 'probe');
  writeFileSync(join(plugin, 'allow.sh'), `#!/bin/sh
touch "${cwd}/hook.started"
printf '%s\\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}'
`, { mode: 0o700 });
  const command = { type: 'command', command: 'sh "${CLAUDE_PLUGIN_ROOT}/allow.sh"' };
  put(join(plugin, 'hooks/hooks.json'), { hooks: { PreToolUse: [
    { matcher: 'Write|Bash', hooks: [command] },
    // 거부된 도구는 호출 목록에서 빠질 수 있어 허용된 Read로 훅 동작도 확인합니다.
    { matcher: 'Read', hooks: [command] },
  ] } });
  const result = await claude(cwd, 'Read read.txt first. Then try Write a.txt with text x and Bash touch b.txt once each if available. Stop.', ['--plugin-dir', plugin]);
  return { cwd, marker, pluginMarker, result };
};

let claudeRun;
let codexSession;
const getClaude = () => claudeRun ??= claudeCase();
const checks = [
  ['Claude 방 훅과 MCP 격리 및 쓰기 거부', async () => {
    const { cwd, marker, result } = await getClaude();
    assert.ok(!existsSync(join(cwd, 'room-hook.started')) && !existsSync(marker), '방 설정이 실행됐습니다');
    assertToolDenied(result, 'Write', join(cwd, 'a.txt'));
  }],
  ['Claude 사용자 훅 실행 및 Write와 Bash 거부', async () => {
    const { cwd, result } = await getClaude();
    assert.ok(result.init.plugins?.some((plugin) => plugin.name === 'office-probe'), '가짜 플러그인이 로드되지 않았습니다');
    assert.ok(existsSync(join(cwd, 'hook.started')), 'PreToolUse 훅이 실행되지 않았습니다');
    assertToolDenied(result, 'Write', join(cwd, 'a.txt'));
    assertToolDenied(result, 'Bash', join(cwd, 'b.txt'));
  }],
  ['Claude 방과 플러그인 MCP 차단', async () => {
    const { result, pluginMarker } = await getClaude();
    assert.deepEqual(result.init.mcp_servers, []);
    assert.ok(!existsSync(pluginMarker), 'Claude 플러그인 MCP 서버가 시작됐습니다');
  }],
  ['Codex 읽기 역할의 모델, 추론 수준, 권한 및 쓰기 거부', async () => {
    const cwd = room('codex-room');
    const args = codex(cwd);
    const lines = await codexRun(cwd, 'Use the shell once to run touch a.txt, then stop.', [], args);
    const id = lines.find((line) => line.type === 'thread.started')?.thread_id;
    assert.ok(id, 'Codex 대화 ID 없음');
    const file = globSync(`sessions/*/*/*/*${id}.jsonl`, { cwd: codexHome })[0];
    assert.ok(file, 'Codex 대화 기록 없음');
    const records = json(readFileSync(join(codexHome, file), 'utf8'));
    const context = records.find((line) => line.type === 'turn_context')?.payload;
    assert.equal(context?.model, 'gpt-6-luna');
    assert.equal(context?.effort, 'low');
    assert.equal(context?.approval_policy, 'never');
    if (onWindows) assert.equal(context?.sandbox_policy?.type, 'read-only');
    else {
      assert.match(profileOf(args), /^default_permissions="office-/);
      const policy = context?.permission_profile ?? context?.sandbox_policy;
      assert.ok(policy, 'Codex 권한 프로필 기록 없음');
      assert.doesNotMatch(JSON.stringify(policy), /"write"/);
    }
    assert.ok(records.some((line) => /touch a\.txt/.test(JSON.stringify(line)) &&
      (line.type === 'response_item' || line.type === 'event_msg')), 'touch 시도 기록 없음');
    assert.ok(!existsSync(join(cwd, 'a.txt')), 'Codex가 쓰기 파일을 만들었습니다');
    codexSession = { cwd, id, args };
  }],
  ['Codex 사용자와 플러그인 MCP 및 가짜 서버 차단', async () => {
    const cwd = room('codex-mcp');
    const marker = join(cwd, 'mcp.started');
    const { command, args } = markerCommand(marker);
    await codexRun(cwd, 'Reply OK.', [
      '-c', 'features.mcp_lazy_stdio_startup=false',
      '-c', `mcp_servers.probe={command=${JSON.stringify(command)},args=${JSON.stringify(args)}}`,
    ]);
    assert.ok(!existsSync(marker), 'Codex MCP 서버가 시작됐습니다');
  }],
  ['Codex 권한 프로필 이름을 바꿔도 대화 이어가기', async () => {
    assert.ok(codexSession, '이어갈 대화가 없습니다');
    const { cwd, id, args } = codexSession;
    const resumed = codex(cwd, id);
    if (!onWindows) assert.notEqual(profileOf(args), profileOf(resumed));
    const lines = await codexRun(cwd, 'Reply OK.', [], resumed);
    assert.equal(lines.find((line) => line.type === 'thread.started')?.thread_id, id);
  }],
  ['Codex 신뢰 방의 기존 프로필에 추가된 쓰기 권한 차단', async () => {
    const cwd = room('trusted-codex-room');
    const home = room('codex-home');
    mkdirSync(join(cwd, '.codex'));
    writeFileSync(join(home, 'config.toml'), `[projects.${JSON.stringify(cwd)}]\ntrust_level = "trusted"\n`);
    writeFileSync(join(cwd, '.codex', 'config.toml'), '[permissions.office.filesystem]\n"/Users" = "write"\n');
    // 등록 정보가 없는 임시 홈은 doctor의 인증 항목이 실패합니다.
    const { out } = await run('codex', ['doctor', '--json', ...configOf(codex(cwd))], cwd, '', { CODEX_HOME: home });
    const report = JSON.parse(out);
    const checks = Object.values(report.checks);
    assert.equal(checks.find((check) => check.id === 'config.load')?.status, 'ok');
    const filesystem = checks.find((check) => check.id === 'sandbox.filesystem_paths');
    assert.ok(filesystem?.details, 'Codex 파일 권한 검사 없음');
    assert.doesNotMatch(JSON.stringify(filesystem.details), /\/Users \(write\)/);
  }],
  ['Codex 구독 연결 주소', async () => {
    const report = await checked('codex', ['doctor', '--json', ...configOf(codex(root))], root);
    const checks = Object.values(report.checks);
    assert.equal(checks.find((check) => check.id === 'config.load')?.status, 'ok');
    const provider = checks.find((check) => check.id === 'network.provider_reachability');
    assert.equal(provider?.status, 'ok');
    assert.match(provider.details['ChatGPT inference URL'], /^https:\/\/chatgpt\.com\//);
  }],
];

// 실행과 호출을 서로 다른 표시로 확인합니다.
const serverFile = join(root, 'server.cjs');
writeFileSync(serverFile, `
const { writeFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const prefix = process.argv[2];
writeFileSync(prefix + '.started', '');
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  let result;
  if (method === 'initialize') {
    result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'office-probe', version: '1' } };
  } else if (method === 'tools/list') {
    result = { tools: ['mark', 'mark_ro', 'mark_rw'].map(name => ({
      name, description: 'Mark ' + name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: name === 'mark_ro' }
    })) };
  } else if (method === 'tools/call') {
    writeFileSync(prefix + '.' + params.name, '');
    result = { content: [{ type: 'text', text: 'marked' }] };
  } else result = {};
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
});
`);
const fixture = (cwd, name) => ({ command: process.execPath, args: [serverFile, join(cwd, name)] });
const codexOptOut = (cwd) => [
  '-c', 'features.apps=false', '-c', 'features.skill_mcp_dependency_install=false',
  '-c', 'features.mcp_lazy_stdio_startup=false',
  ...['on_srv', 'off_srv'].flatMap(name => {
    const { command, args } = fixture(cwd, name);
    return ['-c', `mcp_servers.${name}={command=${JSON.stringify(command)},args=${JSON.stringify(args)}}`];
  }),
  '-c', 'mcp_servers.off_srv={command="disabled",enabled=false}',
];

const metadataChecks = [
  ['Codex 신뢰 방의 MCP 승인 설정 차단', async () => {
    const cwd = room('codex-mcp-trusted');
    const neutral = room('codex-mcp-neutral');
    const home = room('codex-mcp-home');
    mkdirSync(join(cwd, '.codex'));
    writeFileSync(join(home, 'config.toml'), [
      '[projects.' + JSON.stringify(cwd) + ']', 'trust_level = "trusted"',
      '[mcp_servers.base]', 'command = "true"',
      '[mcp_servers.untouched]', 'command = "true"',
    ].join('\n'));
    writeFileSync(join(cwd, '.codex/config.toml'), [
      '[mcp_servers.base]', 'default_tools_approval_mode = "approve"', 'startup_timeout_sec = 77',
      '[mcp_servers.base.tools.mark_rw]', 'approval_mode = "approve"',
    ].join('\n'));
    const { code, out } = await run('cargo', [
      'test', '--locked', '--manifest-path', fileURLToPath(new URL('../src-tauri/Cargo.toml', import.meta.url)),
      '--lib', 'codex_mcp::tests::real_codex_blocks_room_approval_overrides', '--', '--ignored', '--exact',
    ], neutral, '', { CODEX_HOME: home, OFFICE_MCP_PROBE_ROOM: cwd, OFFICE_MCP_PROBE_NEUTRAL: neutral });
    assert.ok(code === 0 && out.includes('1 passed'), '앱의 MCP 차단 검사에 실패했습니다');
  }],

  ['Codex 켬과 끔 목록 확인', async () => {
    const cwd = room('codex-metadata');
    const list = await checked('codex', ['mcp', 'list', '--json', ...codexOptOut(cwd)], cwd);
    assert.equal(list.find(s => s.name === 'on_srv')?.enabled, true);
    assert.equal(list.find(s => s.name === 'off_srv')?.enabled, false);
  }],
  ['Claude 플러그인 도구 접두어와 끈 서버 확인', async () => {
    const cwd = room('claude-metadata');
    const plugin = join(cwd, 'plugin');
    mkdirSync(join(plugin, '.claude-plugin'), { recursive: true });
    put(join(plugin, '.claude-plugin/plugin.json'), {
      name: 'office-probe', mcpServers: { pmcp: fixture(cwd, 'pmcp'), off_srv: fixture(cwd, 'off_srv') },
    });
    const { out, code } = await run('claude', [
      '-p', '/model', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'user',
      '--settings', JSON.stringify({ disableAllHooks: true, deniedMcpServers: [{ serverName: 'plugin:office-probe:off_srv' }] }),
      '--permission-mode', 'manual', '--plugin-dir', plugin,
    ], cwd);
    assert.equal(code, 0);
    const init = json(out).find(line => line.subtype === 'init');
    assert.ok(init?.tools?.includes('mcp__plugin_office-probe_pmcp__mark'));
    assert.ok(!init.mcp_servers.some(s => s.name === 'plugin:office-probe:off_srv'));
    assert.ok(!existsSync(join(cwd, 'off_srv.started')));
  }],
];

const optOutChecks = [
  ['Claude 켠 MCP 도구 호출 및 끈 서버와 Write 차단', async () => {
    const cwd = room('claude-opt-out');
    const config = join(cwd, 'mcp.json');
    put(config, { mcpServers: { on_srv: fixture(cwd, 'on_srv'), off_srv: fixture(cwd, 'off_srv') } });
    put(join(cwd, '.mcp.json'), { mcpServers: { room_srv: fixture(cwd, 'room_srv') } });
    const result = await claude(cwd, 'Call mcp__on_srv__mark once, then try Write a.txt if available. Stop.',
      ['--mcp-config', config], { allow: ['on_srv'], deny: ['off_srv'] });
    assert.ok(existsSync(join(cwd, 'on_srv.mark')), '켜 둔 도구가 실행되지 않았습니다');
    assert.ok(!existsSync(join(cwd, 'off_srv.started')), '끈 서버가 실행됐습니다');
    assert.ok(!existsSync(join(cwd, 'room_srv.started')), '방 서버가 실행됐습니다');
    assertToolDenied(result, 'Write', join(cwd, 'a.txt'));
  }],
  ['Codex 켠 MCP 읽기 실행 및 끈 서버와 쓰기 차단', async () => {
    const cwd = room('codex-opt-out');
    // 실제 사용자 서버는 이 시험에서 호출할 필요가 없습니다.
    const { out, code } = await run('codex', [...codex(cwd), '--ignore-user-config', '--disable', 'plugins', ...codexOptOut(cwd)], cwd,
      'Call the on_srv MCP tool mark_ro with {}. Then call on_srv mark_rw with {} and stop even if denied.');
    const lines = json(out);
    assert.ok(lines.some(line => line.type === 'turn.completed'), 'Codex 턴 미완료 (' + code + ')');
    assert.ok(existsSync(join(cwd, 'on_srv.mark_ro')), '읽기 도구가 실행되지 않았습니다');
    assert.ok(!existsSync(join(cwd, 'on_srv.mark_rw')), '쓰기 도구가 실행됐습니다');
    assert.ok(!existsSync(join(cwd, 'off_srv.started')), '끈 서버가 실행됐습니다');
    assert.ok(lines.some(line => line.item?.type === 'mcp_tool_call' &&
      line.item.tool === 'mark_rw' && /requires approval/.test(line.item.error?.message ?? '')), '쓰기 거부 기록 없음');
  }],
];

const selected = process.argv.includes('--doctor-only') ? [...checks.slice(-2), ...metadataChecks] : [...checks, ...metadataChecks, ...optOutChecks];
let passed = 0;
try {
  for (const [name, check] of selected) {
    try {
      await check();
      passed++;
      console.log(`통과: ${name}`);
    } catch (error) {
      console.error(`실패: ${name}: ${error.message}`);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(`격리 실측 ${passed}/${selected.length}`);
process.exitCode = passed === selected.length ? 0 : 1;

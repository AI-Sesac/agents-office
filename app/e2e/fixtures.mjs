import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTauriTest } from '@srsholmes/tauri-playwright';

// 실제 앱 모드에서는 devUrl을 주지 않는다(주면 앱 창을 개발 서버 주소로 옮긴다).
export const { test, expect } = createTauriTest({ devUrl: undefined, mcpSocket: '/tmp/tauri-playwright.sock' });

/** 시험용 자료 폴더. run.sh가 앱에 OFFICE_DATA_DIR로 넘긴다. */
export const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '.data');

// 시험용 빌드는 window.__TAURI__를 연다. 앱 코드에 시험용 통로를 두지 않고 이것으로 뒤쪽을 직접 부른다.
// cli-line 이벤트는 window.__lines에 모은다.
const TAP = `(window.__tap ??= (window.__lines = {}, window.__TAURI__.event.listen('cli-line', (e) => (window.__lines[e.payload.runId] ??= []).push({ t: performance.now(), line: e.payload.line }))))`;
export const tap = (p) => p.evaluate(`${TAP}.then(() => true)`);
export const inv = (p, cmd, args = {}) =>
  p.evaluate(`${TAP}.then(() => window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})).then(v => ({ ok: v }), e => ({ err: String(e) }))`);
/** 기다리지 않고 시작만 한다. 결과는 window[name]에 약속으로 남는다. */
export const start = async (p, name, cmd, args) => {
  await tap(p);
  await p.evaluate(`(window[${JSON.stringify(name)}] = window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(v => ({ ok: v }), e => ({ err: String(e) })), true)`);
};
export const lines = (p, id) => p.evaluate(`(window.__lines[${JSON.stringify(id)}] || []).map(x => x.line)`);

// 플러그인의 fill/type은 <textarea>에서 실패한다. React가 알아채도록 값을 넣고 input 이벤트를 보낸다.
export const setText = (p, sel, v) =>
  p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);

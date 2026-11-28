import { createTauriTest } from '@srsholmes/tauri-playwright';
// 실제 앱 모드에서는 devUrl을 주지 않는다(주면 앱 창을 개발 서버 주소로 옮긴다).
export const { test, expect } = createTauriTest({
  devUrl: process.env.LAB_BROWSER ? 'http://localhost:1420' : undefined,
  ipcMocks: { run_cli: () => 0 },
  mcpSocket: '/tmp/tauri-playwright.sock',
});
export const inv = (p, cmd, args = {}) =>
  p.evaluate(`window.__lab.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(v => ({ ok: v }), e => ({ err: String(e) }))`);
export const lines = (p, id) => p.evaluate(`(window.__lab.lines[${JSON.stringify(id)}] || []).map(x => x.line)`);
// 플러그인의 fill/type은 <textarea>에서 실패한다. React가 알아채도록 값을 넣고 input 이벤트를 보낸다.
export const setText = (p, sel, v) =>
  p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);

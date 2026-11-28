// 실행 중인 시험 앱에서 스크립트 한 줄을 실행하고 결과를 찍는다. 사용: node e2e/eval.mjs "<js>"
import net from 'node:net';
const s = net.connect('/tmp/tauri-playwright.sock');
s.on('connect', () => s.write(JSON.stringify({ type: 'eval', script: process.argv[2] }) + '\n'));
s.on('data', (d) => { console.log(String(d).trim().slice(0, 400)); s.end(); process.exit(0); });
s.on('error', (e) => { console.log('ERR', e.message); process.exit(1); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 10000);

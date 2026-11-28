// 실행 중인 시험 앱에 오래 도는 작업 하나를 시작시키고 빠진다(강제 종료 시험용).
import net from 'node:net';
const s = net.connect('/tmp/tauri-playwright.sock');
const script = "(window.__lab.invoke('run_cli',{runId:'z',cmd:'sh',args:['-c','sleep 31339 & sleep 31339; wait'],prompt:''}).catch(()=>null), true)";
s.on('connect', () => s.write(JSON.stringify({ type: 'eval', script }) + '\n'));
s.on('data', (d) => { console.log('eval:', String(d).trim().slice(0, 60)); s.end(); process.exit(0); });
setTimeout(() => process.exit(1), 8000);

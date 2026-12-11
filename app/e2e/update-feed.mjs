import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const origin = 'http://127.0.0.1:8765';
const artifact = '/Agent-Office-mac.app.tar.gz';
const { plugins } = createRequire(import.meta.url)('../src-tauri/tauri.conf.json');
const publicKey = Buffer.from(plugins.updater.pubkey, 'base64').toString().split('\n')[1];
// 공개 키 ID는 맞추고 서명 바이트를 비워 검증에서 거절되게 한다.
const keyId = Buffer.from(publicKey, 'base64').subarray(2, 10);
const invalid = Buffer.concat([Buffer.from('ED'), keyId, Buffer.alloc(64)]).toString('base64');
const signature = Buffer.from(
  `untrusted comment: test signature\n${invalid}\ntrusted comment: version:99.0.0\n${Buffer.alloc(64).toString('base64')}\n`,
).toString('base64');

export function updateFeed() {
  let version = '99.0.0';
  let download;
  let downloads = 0;
  const server = createServer((req, res) => {
    if (req.url === '/latest.json') {
      const release = { url: origin + artifact, signature };
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ version, platforms: { 'darwin-aarch64': release, 'darwin-x86_64': release } }));
    } else if (req.url === artifact) {
      downloads++;
      download = res;
      // 진행률을 확인할 때까지 마지막 절반은 보내지 않는다.
      res.writeHead(200, { 'Content-Length': 8 });
      res.write('fake');
    } else {
      res.writeHead(404).end();
    }
  });

  const listen = () => new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(new URL(origin).port, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });
  const close = () => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  return { listen, close, setVersion: (next) => { version = next; },
    downloads: () => downloads, finish: () => download.end('file') };
}

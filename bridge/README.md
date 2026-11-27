# 🏢 택권 비서실 — 로컬 브릿지 (Baton Bridge)
Node 18+ 만 있으면 됩니다. 설치할 패키지가 없습니다(`npm install` 불필요).
이 폴더에는 앱 화면(`index.html`)도 함께 들어 있어서, 서버를 켜면 `http://localhost:4100` 에서 앱이 바로 열립니다.

```bash
cd bridge
node server.js            # http://localhost:4100  (앱 화면도 같이 서빙)
node pickle-poll.js       # 다른 터미널: @피클 멘션을 5분마다 확인
```

## 이 서버가 하는 일

| 엔드포인트 | 설명 |
| --- | --- |
| `GET /api/health` | 연결 확인. 앱의 **연결 테스트** 버튼이 이걸 부릅니다. |
| `GET /api/messages?room=&since=&limit=` | 저장된 회의실 메시지 조회 |
| `POST /api/messages` | 메시지 저장 `{id,room,from,text,ts}` |
| `POST /api/messages/clear` | `{room}` 지우기 (없으면 전체) |
| `GET /api/pickle/pending?since=` | **대표님 메시지 중 `@피클` 멘션만.** 피클 폴링이 사용 |
| `POST /api/baton/run` | `{agent:"claude\|codex\|gemini", prompt, cwd?}` → 실제 CLI 실행 |
| `POST /api/baton/ping` | `{agent}` → `--version` 으로 설치·로그인 상태 확인 |
| `POST /api/grok` | 그록봇 웹훅 프록시 (브라우저 CORS 우회, 토큰은 서버에만) |
| `GET /` | 이 폴더의 `index.html` (앱) |

메시지는 `data/messages.json` 에 저장됩니다. 피클의 5분 감시는 이 파일이 아니라
`/api/pickle/pending` 을 보면 됩니다 — 그래야 "이미 처리한 멘션"을 구분할 수 있습니다.

## 배턴 CLI 연결 확인

```bash
claude --version ; codex --version ; gemini --version
```

앱의 **비서현황 → 연동 테스트** 로도 확인할 수 있습니다. 실행 명령은 환경변수로 바꿀 수 있습니다.

```bash
BATON_CLAUDE='claude -p {prompt}' \
BATON_CODEX='codex exec {prompt}' \
BATON_GEMINI='gemini -p {prompt}' \
node server.js
```

## 앱 연결 방법 (2가지)

1. **브릿지가 서빙하는 앱을 연다 (가장 확실)** — 폰 브라우저에서 `http://<PC-IP>:4100`
   (같은 Wi-Fi). 이 경우 페이지와 API가 같은 출처라 CORS·HTTPS 혼합 문제가 없습니다.
   같은 Wi-Fi 밖에서 쓰려면 Cloudflare Tunnel 등으로 4100 포트를 HTTPS로 노출하세요.
2. **공개 URL(GitHub Pages / deed.page)의 앱에서 로컬 브릿지를 부른다** — 앱의
   `AI한도 & 연동 → 브릿지 URL` 에 `http://localhost:4100` 을 넣고 연결 테스트.
   HTTPS 페이지에서 `http://localhost` 호출은 브라우저에 따라 차단됩니다(특히 iOS Safari).
   이때는 1번 방식을 쓰는 것이 맞습니다.

## 옵션

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | `4100` | 포트 |
| `HOST` | `127.0.0.1` | 같은 Wi-Fi 폰에서 접속하려면 `0.0.0.0` |
| `HQ_TOKEN` | (없음) | 켜면 `Authorization: Bearer <token>` 필요 |
| `HQ_DIR` | `./data` | 메시지 저장 폴더 |
| `GROK_WEBHOOK_URL` / `GROK_WEBHOOK_TOKEN` | (없음) | `/api/grok` 프록시용 |
| `BATON_CLAUDE` / `BATON_CODEX` / `BATON_GEMINI` | `claude -p {prompt}` 등 | CLI 실행 명령 |

## 피클 5분 감시 붙이기

```bash
node pickle-poll.js                 # 5분마다 → data/pickle-inbox.md 에 쌓기
node pickle-poll.js --every 60      # 1분 간격으로 테스트
node pickle-poll.js --reply "처리했습니다, 대표님"   # 확인한 멘션에 회의실 답장
```

`pickle-poll-state.json` 에 마지막으로 확인한 시각을 저장하므로, 같은 멘션을 두 번 집지 않습니다.
실제 실행(메일 확인·구매·예약)은 피클에게 맡기고, 이 스크립트는 **입구**만 열어주는 역할입니다.

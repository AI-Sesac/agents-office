# 택권 비서실 — 작업 안내

이 저장소에서 일하는 AI 세션이 먼저 읽는 문서다. 내용은 `docs/`에 있고, 여기에는 일하는 규칙과 새 기기 준비만 적는다.

## 먼저 읽을 것

1. `docs/ROADMAP.md` — 지금 위치와 다음 단계.
2. `docs/기획서.md` — 무엇을 만드는가.
3. `docs/기술명세.md` — 구조와 구현 계약. AI 연결을 만질 때는 `docs/CLI_FLAGS.md`도.

## 일하는 규칙 (대표님 지시)

1. **기능 검증은 AI가 직접 한다.** 자동 시험으로 확인하고, 눈으로 보는 확인은 마지막(R6)에 모아서 한 번만 요청한다. "화면을 봐 달라", "눌러 봐 달라"를 중간에 요청하는 설계를 피한다.
2. **화면은 글로 설명하지 않는다.** 안내문, 도움말 줄, 부연 문장을 넣지 않는다. 이름표와 버튼만으로 읽히게 한다.
3. **구현을 드러내는 말을 화면에 쓰지 않는다.** "웹앱", 파일 경로, 파일명, "프로그램" 같은 말은 예시 데이터에도 넣지 않는다.
4. **글자를 크게 잡는다.** 본문 17px 안팎, 보조 15px 이상.
5. **AI가 만든 티를 줄인다.** 크림색 바탕에 갈색 강조, 알약 모양 버튼, 줄마다 둥근 카드, 배지 남발을 피한다. 지금 시안은 무채색 바탕에 AI 식별색만 쓴다.
6. **한 단계씩 끝내고 간다.** 나중에 되돌아가지 않도록 불확실한 것은 먼저 실험으로 확인한다.
7. **커밋은 로컬에, 올리기(push)는 매번 확인받는다.**
8. **실제 포인터를 움직이는 시험은 돌리기 전에 알린다.** (`spike/tauri-lab/e2e/drag.swift`, `click.swift`. R4에서 `app/e2e/`로 옮긴다)
9. **AI CLI를 띄울 때 전부 허용하는 옵션을 쓰지 않는다.** 권한 옵션은 항상 명시한다(`docs/기술명세.md` 4장).
10. 시험에서 실제 AI를 부르면 구독 사용량이 나간다. 프롬프트는 짧게, 횟수는 적게.

## 새 기기에서 먼저 확인할 것

```bash
rustc --version && node -v            # Rust, Node 22 이상
for c in claude codex agy grok; do command -v $c || echo "$c 없음"; done

cd app
npm install
npm test                              # 단위 시험 33건
npm run e2e:build                     # 시험용 빌드 (첫 빌드 1~2분)
npm run e2e                           # 실제 앱 창을 띄워 33건. 실제 클로드를 6번 부른다(가벼운 모델)
cd ..

tools/op-openpencil/install.sh        # 화면 시안용 OpenPencil 래퍼 설치 (맥 전용, 한 번만)
design/build.sh                       # 시안을 다시 만들어 본다
git status --short design/            # PNG 6장에 변경이 없으면 한글 글꼴까지 정상
```

위 명령을 순서대로 돌리고 결과를 대표님께 알린 뒤 다음 할 일로 넘어간다. `install.sh`는 원래 기기에서 돌려 보지 않았으므로, 실패하면 오류를 그대로 알리고 고친다.

- 각 AI CLI는 그 기기에서 한 번 로그인해야 한다. 제미나이는 `gemini`가 아니라 `agy`(Antigravity CLI)다.
- 기기마다 CLI의 기본 권한 설정이 다를 수 있다. 원래 기기에서는 넷 다 기본값이 넓었다.
- 실제 앱 시험이 통과하면 그 기기의 Rust, WebKit, 시험 도구가 모두 정상이다.
- 포인터 스크립트는 그 기기에서 다시 컴파일한다: `swiftc -O e2e/drag.swift -o e2e/drag`. 터미널(또는 AI 도구)에 손쉬운 사용 권한이 필요하다.
- 실제 앱을 그때그때 들여다보려면 Tauri용 MCP 서버를 등록한다: `npx -y @hypothesi/tauri-mcp-server` (시험용 빌드가 떠 있을 때 포트 9223에 붙는다). 등록 명령은 그 기기의 도구에 맞춰 확인한다.

## 알아 둘 함정

- 개발 모드(`tauri dev`)를 돌리면 시험용 실행 파일이 덮인다. 실제 앱 시험 전에 `npm run e2e:build`를 다시 돌린다.
- 시험용 통로는 `--features e2e` 빌드에만 들어간다. 배포 빌드에 섞이면 안 된다.
- Tauri는 2.12대, `@tauri-apps/api`는 `~2.12`로 묶여 있다(`docs/기술명세.md` 8장).
- 여러 줄 입력칸은 시험 도구의 `fill`, `type`이 실패한다. `e2e/fixtures.mjs`의 `setText`를 쓴다.
- 실제 앱 시험은 자료를 `app/e2e/.data`에 둔다(`OFFICE_DATA_DIR`, 시험용 빌드에서만 듣는다). 실제 자료와 문서 폴더는 건드리지 않는다. `npm run e2e`는 이 폴더를 비우고 시작한다.
- 시험 파일은 `e2e/all.sh`의 순서대로 앞의 것이 만든 자료를 쓴다. 하나만 따로 돌리면 실패할 수 있다.
- 실제 앱 시험은 클로드에 로그인돼 있어야 통과한다. 앱은 `CLAUDE_CONFIG_DIR`의 로그인을 쓴다. 원래 기기는 `~/.claude`의 로그인이 만료돼 있어, 아이콘으로 띄우면 "로그인 필요"가 뜬다.
- 화면을 바꾼 뒤에는 `npm run e2e:build`를 다시 돌려야 시험에 반영된다.
- 화면 모양을 직접 보려면 `e2e/run.sh shot.spec.mjs`. `app/e2e/shot-*.png`가 생긴다.
- 프로세스를 이름으로 끝낼 때 느슨한 식(`pkill -f vite`, `pkill -f "node server.js"`)을 쓰지 않는다. 대표님의 다른 작업이 함께 꺼진다.

## 화면 시안 고치기

`design/screens.py`를 고치고 `design/build.sh`를 돌리면 `agents-office-pc.fig`와 PNG 6장이 다시 만들어진다. 한글이 빈칸으로 나오지 않게 하는 OpenPencil 래퍼가 `tools/op-openpencil/`에 들어 있다(설치는 위 "새 기기에서 먼저 확인할 것" 참고). `.fig` 파일은 만들 때마다 바이트가 달라지므로, 시안을 고치지 않았다면 `git checkout design/agents-office-pc.fig`로 되돌린다.

## 다음 할 일

R1(앱 뼈대)과 R2(클로드와 진짜 대화)는 끝났다. 실제 앱은 `app/`에 있다.

1. 대표님께 확인받을 것: 이전 프로토타입(`src/`, `bridge/`, `index.html`, `build.py`) 삭제와 GitHub Pages 공개 페이지 내리기. 로그인 버튼(`claude auth login`) 시험.
2. `docs/ROADMAP.md`의 **R3. 역할과 여러 AI**. 코덱스와 제미나이 해석기, 역할 지시문, 팀장이 일을 넘기는 방식, 역할 화면(AI와 생각 깊이 바꾸기). 이 기기에는 `agy`가 없다. 제미나이를 붙이려면 먼저 설치와 로그인이 필요하다.

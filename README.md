# 택권 비서실

내가 이미 구독 중인 AI(클로드, 코덱스, 제미나이)를 한 화면에 모아, 메신저처럼 말하면 AI들이 역할을 나눠 내 컴퓨터에서 일하는 PC용 앱입니다.

- 구독 하나만 있어도 씁니다. 추가 요금이 없습니다.
- 방마다 주제, 폴더, 쓸 AI, 역할(팀장, 설계, 만들기, 검토)을 가집니다.
- 되돌리기 어려운 일은 확인 카드로 묻고, 승인해야 진행합니다.

## 지금 상태

기획과 화면 시안, 기술 스택 검증까지 끝났고 실제 앱은 아직 시작 전입니다.

| 무엇 | 어디 |
| --- | --- |
| 기획 | [`docs/기획서.md`](docs/기획서.md) |
| 구조와 구현 계약 | [`docs/기술명세.md`](docs/기술명세.md) |
| 작업 순서 | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| 스택 실험 결과 | [`docs/실험결과.md`](docs/실험결과.md) |
| AI CLI 실측 | [`docs/CLI_FLAGS.md`](docs/CLI_FLAGS.md) |
| PC 화면 시안 | [`design/`](design/) |
| 앱 | [`app/`](app/) |
| 실험 앱 | [`spike/tauri-lab/`](spike/tauri-lab/) |
| AI 세션용 작업 안내 | [`CLAUDE.md`](CLAUDE.md) |

## 기술 스택

Tauri 2, React, TypeScript, SQLite. 화면과 뒤쪽이 한 앱 안에서 직접 통신하며, 서버와 포트를 쓰지 않습니다.

## 앱 시험 돌리기

맥, Rust, Node 22 이상이 필요합니다.

```bash
cd app
npm install
npm test                      # 로직 단위 시험
npm run e2e:build             # 시험용 빌드
npm run e2e                   # 실제 앱 창을 띄워 돌리는 시험
```

## 저장소 구성

```
agents-office/
├─ docs/               문서
├─ design/             화면 시안 (OpenPencil 파일과 PNG)
├─ app/                실제 앱
├─ spike/tauri-lab/    스택을 검증한 실험 앱
└─ src/ bridge/ index.html build.py
                       이전 프로토타입 (브라우저 화면 + Node 서버). 새 앱에서 실제 대화가 되면 지웁니다.
```

이전 프로토타입은 <https://cheng80.github.io/agents-office/>에서 볼 수 있습니다. 지금의 기획과는 구성이 다릅니다.

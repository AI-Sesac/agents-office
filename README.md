<p align="center"><img src="docs/배포저장소/assets/icon.png" width="112" alt="Agent Office"></p>

<h1 align="center">Agent Office</h1>

<p align="center"><b>English</b> | <a href="README.ko.md">한국어</a></p>

<p align="center">
  <b>Say it once. One AI builds, another AI reviews.</b><br>
  A desktop app that turns your Claude, ChatGPT (Codex), and Gemini subscriptions into one team.
</p>

<p align="center">
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg"><img src="docs/배포저장소/assets/en/download-mac.svg" height="48" alt="Download for Mac"></a>
  &nbsp;
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-windows-setup.exe"><img src="docs/배포저장소/assets/en/download-windows.svg" height="48" alt="Download for Windows"></a>
</p>

<p align="center">For installation steps and the FAQ, see the <a href="https://github.com/cheng80/agent-office-releases">release repository</a>.</p>

<p align="center"><img src="docs/배포저장소/assets/en/main.png" alt="A team room: Claude builds, Codex reviews, and the office shows each role at work"></p>

## Who it is for

- **People with more than one AI subscription**: If you paste one AI's answer into another AI's window to check it, the app does that for you.
- **People who work alone**: With no colleague to look over your work, a different AI from the one that built it does the review.
- **People who don't use a terminal**: If you can use a messenger, you can use this. No commands, config files, or API keys.
- **People with work beyond code**: Writing, planning, and a shop website are handled the same way.

You can use it from start to finish with a single subscription. To get a review from a different AI, you need two or more.

## What happens in a room

This is the conversation in the sample room you see when you first open the app.

> **You**: Please make an introduction page for my shop. Include opening hours and directions.
>
> **Lead (Claude)**: Claude will build and Codex will review. A different AI checks the work.
>
> **Build (Claude)**: I made the page with an introduction, opening hours, and directions.
>
> **Review (Codex)**: Two things need fixing. The closing days are missing, and the map overflows the screen on phones.
>
> **Lead (Claude)**: Build fixed both, and Codex checked again. It is done.

You spoke only once. The missing closing days and the phone layout problem, which the building AI missed, were caught by a different AI in review.

## Why a different AI reviews

Each AI is good at noticing different things. When the AI that built something reviews it again, it tends to miss what it missed the first time.

We measured it. We had AI build a household budget app and checked for defects not written in the requirements with 8 extra tests (November 2026, Claude Opus 5.5 and Codex GPT-6.2-Sol). The method and full results are in [`docs/교차검토_측정.md`](docs/교차검토_측정.md) (Korean).

| Built by | Reviewed by | Extra tests passed |
| --- | --- | --- |
| Claude | Claude | All five runs stayed where they were before review (3 to 7) |
| Claude | Codex | All five runs went from 3 to 7 |

Review does not always make the result better. What the requirements stated was met without review, and when the first result was already good, review had nothing to add. Still, which AI finds what can vary by task, so mixing several AIs catches things none of them catches alone.

## How it differs from what you do now

| What is inconvenient now | Agent Office |
| --- | --- |
| You open a window for each AI and repeat the same explanation | Say it once in a room and the lead splits up the work |
| To show one AI's work to another, you copy it over by hand | Another AI picks up the review, and the building AI fixes what it finds |
| Tools that connect AIs require a terminal | Installing and logging in to AIs is done with buttons in the app |
| Connecting AI to other tools is billed per use | It uses the subscriptions you already pay for, with no extra charge |
| You worry the AI will delete or publish things on its own | Hard-to-undo actions go ahead only after you approve them |

## Features

<table>
  <tr>
    <td width="50%"><img src="docs/배포저장소/assets/en/roles.png" alt="Role editor"><br><b>Roles</b>: Choose the AI, reasoning level, and model for each role.</td>
    <td width="50%"><img src="docs/배포저장소/assets/en/card.png" alt="Confirmation card"><br><b>Confirmation cards</b>: Hard-to-undo actions wait for your approval.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/배포저장소/assets/en/office.png" alt="Office"><br><b>Office</b>: See which role is working, waiting, or resting.</td>
    <td width="50%"><img src="docs/배포저장소/assets/en/ai.png" alt="My AI"><br><b>My AI</b>: Connect each AI in the app and see how much of its limit you have used.</td>
  </tr>
</table>

- **Team**: A team room has Lead, Design, Build, and Review roles. The app recommends an AI for each role, and you can change it anytime.
- **Review by a different AI**: With two or more AIs, building and reviewing go to different AIs.
- **1:1**: Talk with a single AI without a team. When the work grows, turn that room into a team.
- **Confirmation cards**: Hard-to-undo actions such as deleting, installing, publishing, and paying are asked about on a card first and go ahead only after you approve.
- **Folders on your computer**: Each room has its own folder, and the AI works inside it.
- **Files, links, and browser**: Drag and drop files and images to attach them. Enter a web address and the app reads the page text. The AI opens and checks sites in its own browser window.
- **And more**: Usage, task notifications, Korean and English screens, light and dark themes, and in-app updates.

## Tech stack

| Area | Used |
| --- | --- |
| Screens | React 19, TypeScript, Vite |
| App and backend | Tauri 2 (Rust) |
| Storage | SQLite |
| Office | Three.js |
| AI connection | The app runs each company's official CLI (Claude Code, Codex CLI, Antigravity CLI) directly. It runs on the user's subscriptions, with no API keys |
| Tests | Vitest, Playwright (real app window), cargo test |

The screens and the backend talk directly inside one app, with no server or port.

## Repository layout

```
agents-office/
├─ app/                  The app
│  ├─ src/               Screens and conversation flow (React, TypeScript)
│  ├─ src-tauri/         Backend (Rust): running and stopping AIs, storage, confirmation cards
│  ├─ e2e/               Tests that open the real app window
│  ├─ measure/           Cross-review measurement
│  └─ scripts/           Build, signing, and release
├─ docs/                 Planning, specs, roadmap, and release docs (Korean)
├─ design/               Screen mockups (OpenPencil files and PNGs)
├─ tools/                Tools for the mockups
└─ spike/tauri-lab/      Experimental app that validated the tech stack
```

## Development and tests

You need Rust and Node 22 or later.

```bash
cd app
npm install
npm run tauri dev              # Run in development mode
npm test                       # Unit tests
(cd src-tauri && cargo test)   # Backend tests
npm run e2e:build              # Test build
npm run e2e                    # Tests that open the real app window
```

The real app tests run on macOS and need Claude, Codex, and Gemini (`agy`) installed and signed in. They call real AIs, so they use your subscription limits. For release builds and signing, see [`docs/배포.md`](docs/배포.md).

## Documents

The documents are written in Korean.

| What | Where |
| --- | --- |
| Product plan | [`docs/기획서.md`](docs/기획서.md) |
| Architecture and implementation contracts | [`docs/기술명세.md`](docs/기술명세.md) |
| Progress and next steps | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| AI CLI measurements | [`docs/CLI_FLAGS.md`](docs/CLI_FLAGS.md) |
| Build and release | [`docs/배포.md`](docs/배포.md) |
| Changes in each version | [`docs/릴리스/`](docs/릴리스/) |
| Privacy and security | [`docs/개인정보_및_보안안내.md`](docs/개인정보_및_보안안내.md) |
| Working guide for AI sessions | [`CLAUDE.md`](CLAUDE.md) |

## Notice

- Agent Office runs each company's official tools (Claude Code, Codex CLI, Antigravity CLI) as they are, without modifying them. Each service's terms of use apply to signing in to and using the AIs.
- Agent Office is not affiliated with Anthropic, OpenAI, or Google.

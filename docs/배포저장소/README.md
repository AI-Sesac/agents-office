<p align="center"><img src="assets/icon.png" width="112" alt="Agent Office"></p>

<h1 align="center">Agent Office</h1>

<p align="center"><b>English</b> | <a href="README.ko.md">한국어</a></p>

<p align="center">
  <b>Say it once. One AI builds, another AI reviews.</b><br>
  A desktop app that turns your Claude, ChatGPT (Codex), and Gemini subscriptions into one team.
</p>

<p align="center">
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg"><img src="assets/en/download-mac.svg" height="48" alt="Download for Mac"></a>
  &nbsp;
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-windows-setup.exe"><img src="assets/en/download-windows.svg" height="48" alt="Download for Windows"></a>
</p>

<p align="center"><img src="assets/en/main.png" alt="A team room: Claude builds, Codex reviews, and the office shows each role at work"></p>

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

We measured it. We had AI build a household budget app and checked for defects not written in the requirements with 8 extra tests (November 2026, Claude Opus 5.5 and Codex GPT-6.2-Sol).

| Built by | Reviewed by | Extra tests passed |
| --- | --- | --- |
| Claude | Claude | All five runs stayed where they were before review (3 to 7) |
| Claude | Codex | All five runs went from 3 to 7 |

Review does not always make the result better. What the requirements stated was met without review, and when the first result was already good, review had nothing to add. Review also takes more time and usage. Still, which AI finds what can vary by task, so mixing several AIs catches things none of them catches alone.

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
    <td width="50%"><img src="assets/en/roles.png" alt="Role editor"><br><b>Roles</b>: Choose the AI, reasoning level, and model for each role.</td>
    <td width="50%"><img src="assets/en/card.png" alt="Confirmation card"><br><b>Confirmation cards</b>: Hard-to-undo actions wait for your approval.</td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/en/office.png" alt="Office"><br><b>Office</b>: See which role is working, waiting, or resting.</td>
    <td width="50%"><img src="assets/en/ai.png" alt="My AI"><br><b>My AI</b>: Connect each AI in the app and see how much of its limit you have used.</td>
  </tr>
</table>

- **Team**: A team room has Lead, Design, Build, and Review roles. The app recommends an AI for each role, and you can change it anytime.
- **Review by a different AI**: With two or more AIs, building and reviewing go to different AIs. What the review caught shows up in the conversation.
- **1:1**: You can also talk with a single AI without a team. When the work grows, turn that room into a team.
- **Confirmation cards**: Hard-to-undo actions such as deleting, installing, publishing, and paying are asked about on a card first and go ahead only after you approve. Deleted files go to the trash.
- **Usage**: See how much of each AI's subscription limit you have used.
- **Office**: Each room has a small office. The robots in each role show whether they are working, waiting their turn, or resting.
- **Folders on your computer**: Each room has its own folder, and files the AI makes stay there.
- **Files and links**: Drag and drop files and images to attach them. Enter a web address and the app reads the page text.
- **Browser control**: The AI opens and checks sites in its own browser window. It opens only the outside sites you allow, and you can turn it off in Settings.
- **Korean and English**: The screens, help, and getting started guide come in Korean and English. The app follows your computer's language at first, and you can change it on the **Language** tab in Settings. In English, the AI also replies in English.
- **And more**: Task notifications, light and dark themes in several color sets, and adjustable text size. New versions update inside the app.

## Getting started

1. **Download and install.**
   - Mac: Open [Agent-Office-mac.dmg](https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg) and move Agent Office to the Applications folder. The file is notarized by Apple and runs on both Apple silicon and Intel Macs.
   - Windows: Run [Agent-Office-windows-setup.exe](https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-windows-setup.exe). The file is not signed, so "Windows protected your PC" may appear. If it does, click **More info**, then **Run anyway**.
2. **Connect your AIs.** Open **Manage** under **My AI** at the bottom left. The app finds the AIs installed on your computer, and if one is missing, click **Install**. Then click **Log in** and sign in with your subscription account in the browser window that opens. Codex signs in with a ChatGPT account. For Gemini, paste the authorization code shown after you sign in into the app.
3. **Create a new room.** Write a topic and the app recommends roles.
4. **Talk like in a messenger.** You don't have to choose who gets each message. The lead splits up the work.

The first time you open the app, the getting started guide walks you through the screen.

New versions update inside the app. The download links above stay the same for new versions. See the [releases](https://github.com/cheng80/agent-office-releases/releases) for what changed in each version.

## FAQ

**Does it cost more?**
There is no extra charge for AI use. It works within the limits of the subscriptions you already pay for and does not use pay-per-use API connections.

**What if I have only one subscription?**
You can still use it. In that case, the same AI reviews in a new conversation. The same AI tends to miss what it missed before, though, so it may catch less than a different AI would.

**Which AIs can I connect?**
Claude (Anthropic), Codex (OpenAI, used with a ChatGPT account), and Gemini (Google). Connect only the ones you use. Some can be connected with a free account, but their limits are small.

**Can I use it in English?**
Yes. If your computer's language is not Korean, the app is in English from the start. On the **Language** tab in Settings, choose **System**, **한국어**, or **English** and it changes right away without restarting. Conversations already in a room stay in the language they were written in.

**Where does my conversation go?**
It is not sent to the developer's servers. Conversation history and settings are stored only on your computer. When you send a message, what you typed, the files you attached, and the contents of the room folder the AI reads while working are sent to the AI services you connected, and each service's terms apply to that processing. The full text is on the **Privacy** tab in Settings.

**What does the AI do on my computer?**
It reads and edits files and runs commands inside the room's folder. Design and Review are read-only roles. Hard-to-undo actions are asked about on a confirmation card. Do not keep passwords, credentials, or files with personal information in a room's folder.

**Does it work on phones?**
No. It is a desktop app for Mac and Windows.

## Source code

The source code is at [AI-Sesac/agents-office](https://github.com/AI-Sesac/agents-office).

## Notice

- Agent Office runs each company's official tools (Claude Code, Codex CLI, Antigravity CLI) as they are, without modifying them. Each service's terms of use apply to signing in to and using the AIs.
- Agent Office is not affiliated with Anthropic, OpenAI, or Google.

## Effective date and scope

This notice applies from December 10, 2026. It applies to the Agent Office desktop app (Mac and Windows).

## Privacy policy

### Information the developer collects

Agent Office does not send your conversations, room data, settings, usage, or login data to the developer's servers. The developer does not collect this information. Room conversation history and settings are stored only on this computer.

### Information stored on this computer

- Room conversation history, role setups, confirmation card history, always allowed items, and settings are stored in the Agent Office data area on this computer.
- Files created by AIs, attached files, and screen images captured in the browser are stored in the room's folder.
- Login data for the AI browser window is stored separately, apart from the browser you normally use.
- Each AI tool manages the login to its own AI account. Agent Office does not receive or store your AI account passwords.

On Mac, **Check permissions** runs the bundled Open Computer Use to check Agent Office access to Accessibility and screen recording. This check does not capture or control windows. **Open Settings** can display the system permission prompt.

### Information sent to connected AI services

When you send a message, the following is sent to the AI services you connected yourself (Anthropic Claude, OpenAI Codex, Google Gemini).

- The text you enter
- Attached files and images
- The contents of files in the room folder that the AI reads while working, and the output of the room's terminals
- Conversations from other rooms that you reference in a message
- Page text fetched by reading web links
- Text on screens read through browser control, and captured screen images
- Computer use normally shares control numbers, types and text matches for the approved window. If you select **Allow screenshots**, the AI also receives images of the entire selected window during this task. Hide sensitive content first. Agent Office stores each image temporarily in the room folder and removes it when replaced or when the task ends. A forced quit can leave a file behind. The AI service may retain images and text you enter.
- Content the AI receives by using MCP server tools

When checking usage and connection status, each AI tool also sends requests to its service. How the sent information is processed, retained, or used for training is governed by each AI service's terms of service and privacy policy.

### Direct requests to the web

- Reading web links: If you send a message with a public web address, Agent Office fetches that page directly. The site receives ordinary connection information (such as your IP address).
- Browser control: Sites opened in the AI browser window receive the same connection information as with an ordinary browser.

### Update checks

When update checks are on, the app downloads only version information from the release repository (GitHub) to check for a new version. It does not send conversation history or personal information, but GitHub receives ordinary connection information (such as your IP address) as part of the request. You can turn off automatic checks in the **Updates** tab in Settings.

### How to delete data yourself

- **Delete room**: Deletes that room's conversation history, confirmation card history, and always allowed items. The room's folder and the files in it remain, so delete them yourself if you do not need them.
- **Revoke** and **Revoke all** in the **Permissions** tab: Revoke always allowed commands and sites.
- **Delete** for **Login data** in the **Control** tab: Deletes the login data stored in the AI browser window.
- Conversations sent to each AI service may remain in that service's records. Delete them in each service's settings.
- Even after you delete the app, room folders and the data area on this computer may remain.

## Security notes

### Computer use

Only approve a trusted test window. Clicks and input can change real data. Stop cancels pending steps and cannot undo completed actions. Other software and independently installed MCP servers operate outside the Agent Office queue.

### Logging in to the AI browser window

Browser control uses a dedicated window separate from the browser you normally use. It does not read the login data in your usual browser. Login data in the AI browser window is stored separately according to the default security of the browser you installed (Chrome, Edge, and so on). Agent Office does not add its own encryption or password storage.

Text on screens opened in the AI browser window and captured screen images are sent to the connected AI services. Do not log in through the AI browser window to accounts that hold banking, brokerage, payment methods, personal email, or identity information. We recommend logging in only to work or test sites you use with the AI. When you are done, delete the data right away with **Delete** for **Login data** in the **Control** tab in Settings.

### External sites and web content

External sites open only when you allow them with an **Open** confirmation card. Addresses served from this computer open without asking. You can revoke sites you always allowed at any time in the **Permissions** tab in Settings.

Web pages and external files can hide malicious text meant to trick the AI (prompt injection). Do not allow opening pages from sources you do not trust, and for the same reason, do not put untrusted web addresses in a conversation.

### Confirmation cards and running commands

When you approve a confirmation card, Agent Office carries out the shown action on this computer.

- **Delete**: Moves the shown files to the Trash.
- **Export**: Copies the shown files to the location you choose.
- **Install**, **Uninstall**, **Publish**, **Pay**, **Run**: Runs the command shown on the card.
- **Open**: Opens the address shown on the card in the AI browser window.

Always check the target and command shown on the card yourself before you approve. Commands and sites you chose to **Always allow** are not asked again in that room, so revoke them in the **Permissions** tab in Settings when you no longer need them.

### Room folders and sensitive information

AIs can read and edit files and run commands inside the room's folder. Files they read and the output of the room's terminals are sent to the connected AI services. Do not keep files that contain passwords, authentication keys, or personal information in the room's folder.

### Hooks, MCP servers, and settings installed in your AI

Hooks, plugins, and global instructions you installed in Claude and Codex yourself also apply while you chat in Agent Office. Hooks run with the permissions of your user account on this computer, regardless of the permissions set for each role (read only, or editing inside the folder). If a hook is built to send information elsewhere, it does so. Do not install hooks or plugins from sources you do not trust.

MCP servers you installed in Claude and Codex (including servers installed by plugins and Claude's claude.ai connectors) are all on from the start and also run while you chat in Agent Office. MCP servers run with the permissions of your user account on this computer, and content the AI passes to an MCP server's tools is sent to that server and to any external service it connects to. Claude can use all tools of servers that are on, even in read-only roles. Codex only uses tools the server marks as read-only without approval and blocks the rest. However, the server sets that mark, so tools that do hard-to-undo things, such as controlling the screen, can run without approval. Turn off servers you do not want, one by one, under **MCP servers** in the **Control** tab in Settings. Servers that are off do not run.

Neither Claude nor Codex runs hooks or MCP server settings in a room's folder. You can turn off user hooks for each AI in the **Control** tab in Settings, and when they are off, the MCP servers installed in that AI do not run either. MCP servers installed in Gemini cannot be turned off in Agent Office and run according to Gemini's settings.

### Shared computers and device security

AI accounts logged in on this computer and sessions in the AI browser window are protected by the permissions of your user account on this computer. Avoid using the app on a computer shared with others, and we recommend setting a screen lock on your device.

## User responsibilities

- You are responsible for choosing which accounts and sites to log in to in the AI browser window, storing and deleting login data, managing the files you keep in room folders, and managing the hooks, plugins, and MCP servers installed in your AI.
- You make the final decisions and are responsible for allowing external sites, approving confirmation cards, running terminals, and verifying and using AI replies, and for any results of these actions.
- AI replies and automated actions can produce errors or unexpected results. The developer is not responsible for damage caused by the results of actions carried out with your settings and approval, by outages or policy changes of connected external AI services, or by security problems on third-party sites.
- Always back up important files and work before you proceed.

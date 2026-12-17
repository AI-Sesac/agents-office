# Settings

Select the gear next to the app name in the upper left to open Settings. The keyboard shortcut is `Cmd+,` on Mac and `Ctrl+,` on Windows. Select the **Theme**, **Text size**, **Language**, **Updates**, **New room**, **Permissions**, **Notifications**, **Control**, **Open source**, and **Privacy** tabs on the left to move between them. Each item has a one-line description below it. Turn items on and off with the switch on the right. Changes apply and are kept as soon as you make them, so you do not need to save. Select the close button (×) in the upper right, press Esc, or select outside the window to close it.

## Theme

Choose **System** or a color scheme. The list is split into three groups, **System**, **Light**, and **Dark**, and the first row of each group shows an icon and bold text. Light color schemes are indented under **Light**, and dark color schemes under **Dark**. If you choose System, the app switches between Light and Dark to follow your computer's appearance setting. There are three light color schemes and eight dark ones.

## Text size

Select the **−** or **+** button to move between five steps: 85%, 90%, 100%, 115%, and 125%. The whole screen gets larger or smaller, not just the text. Select **Reset** to go back to 100%. The preview below shows the new size right away.

You can also change the text size with keyboard shortcuts without opening Settings. With Cmd on Mac or Ctrl on Windows, `+` makes it one step larger, `-` one step smaller, and `0` resets it to 100%.

## Language

Choose **System**, Korean, or **English**. With **System**, the app is shown in Korean if your computer's language is Korean, and in English otherwise. The change applies right away, and AI also replies in the language you choose. Existing conversations do not change.

## Updates

- **Version**: Shows the version you are using. Select **Check now** to check for a new version right away. The result appears next to it. If a new version is available, you can select **Update** right there.
- **Automatic checks**: Choose when to check for new versions.
  - **At startup and every 6 hours**: Checks once when you open the app and every 6 hours while it is running. This is the initial setting.
  - **At startup only**: Checks only once when you open the app.
  - **Never**: Does not check by itself. Checks only when you select **Check now** or the version in the upper left.

## New room

- **Default folder**: Where new rooms' folders are created. At first, this is the "agent_office" folder inside your Documents folder. Select **Change** to choose a different folder, or **Reset** to go back to the initial location. The folder path cannot contain Korean characters. Changing it does not move the folders of rooms you already created. It applies to new rooms only.
- **Default mode**: Choose which mode, **Team** or **1:1**, is selected first on the New room screen.

## Permissions

**Always allow** shows the commands and sites you always allowed on confirmation cards, grouped by room. Sites appear as "Site: " followed by the address. Select **Revoke** to remove only that item in that room, or **Revoke all** to remove all items in every room. Revoked items are asked again with a confirmation card. If nothing is always allowed, "None" appears.

On macOS 14 or later, open **Mac app control permissions** and select **Check permissions**. The bundled Open Computer Use checks Accessibility and screen recording. Use **Open Settings** for each permission and enable **Agent Office**. Reopen the app if requested, then check again. macOS access is separate from approval for a particular window.

## Notifications

- **Task notifications**: Turn on the switch to get a notification on your computer when a room's work finishes while the Agent Office window is in the background. You are notified once per room when the work is done, when a confirmation card is waiting, or when the work stopped because of a problem such as Login required or Limit reached. The notification's title is the room's topic. Select the notification to bring Agent Office to the front and open that room. No notification is sent while you are looking at the window. This is off at first.
- **Test notifications**: Select **Send test notification** to send a notification after 5 seconds. Meanwhile, switch to another window and see whether the notification appears. Select **Open system settings** to open your computer's notification settings.
- If notifications do not appear on Mac, select **Open system settings**, find Agent Office in the notification list, and allow notifications. On Windows, check that Agent Office is turned on in the notification settings.

# Updates

When you open the app, it checks for a new version, and checks again every 6 hours while it is running. You can change when it checks in the **Updates** tab in Settings. Select the version below the app name in the upper left, or **Check now** in Settings, to check right away. The version and the **Update** button appear only when the left pane is expanded. If there is no new version, "Up to date." appears briefly.

If a new version is available, the new version number and an **Update** button appear above **New room**. Select **Update** to download and install the new version, and the app reopens. Your rooms and conversations stay.

- If an AI is working in any room, you cannot select **Update**. You can select it once the work finishes.
- If any terminals are running, a confirmation window says the terminals will close. Select **Update** to close the terminals and continue.
- If the update fails, select **Retry** or **Download manually**. **Download manually** downloads the new version in your browser. Install it the same way you installed the app the first time.
- On Mac, if you opened the downloaded Agent Office where it was without moving it, you cannot update inside the app. In that case, only **Download manually** appears.

## Control

- **Computer use** starts off. Turn it on to ask Claude, Codex or Gemini to inspect an open app from a chat or team task. Open a test window, then ask it to enter a sample note and check the result. On Windows, unlock the desktop and use a window running without administrator rights.
- While computer use is on, new Codex turns in Agent Office temporarily exclude `cua_repl`. Turning it off restores the saved preference. This leaves Codex outside Agent Office unchanged.
- **How does computer use work?** opens on the first request. You can expand it again on any approval card.
- Check the room, role, purpose and requested access. Pick a window by its title, process and position. **View** checks for text and controls. **View and control** can click buttons or set a field. Choose **Allow for this task** or **Decline** within 90 seconds. Each role asks separately.
- If the app draws its own controls, select **Use visual control**. Agent Office also offers this when it finds no controls. Hide sensitive content before selecting **Allow screenshots**. The AI sees the entire selected window and can click or type only with control access. Images are temporarily saved in the room folder and may remain with the AI service. If the window changes before a click, the action stops.
- With visual control and permission to act, the AI can select all or part of the text in supported fields on Mac and in Windows Tauri apps. On Mac, keep the selected window in front. Try “Select the last three characters in the field.” Selection leaves the text unchanged.
- In Windows Tauri apps, the AI can enter one line in an empty field. It can also click a canvas.
- On Mac and in Windows Tauri apps, you can request a straight drag within one canvas. On Mac, keep the window in front. Some apps register a press without moving the item. Describe the start and end points and keep the path visible. The AI may miss the target. Stopping a drag may drop the item partway.
- One approved task runs at a time for up to five minutes and six steps. **Stop** works from any room. Switching to a different app, minimizing Agent Office or turning the feature off can interrupt control. Check any changes before retrying.
- **Browser**: Turn on the switch to let AIs open and inspect web pages themselves. They open the web pages they are building, click, type, and capture the screen to attach to the conversation. This is on at first. Turn off the switch if you do not want it. Supported browsers are Chrome, Edge, and Brave. If two or more are installed, choose one from the list. If none is installed, **Get Chrome** appears.
- **Open window**: Opens the AI browser window. If a site the AI will open requires login, log in yourself in this window first. This window runs separately from the browser you normally use, so it does not use or touch the login data in your usual browser. You cannot select it while Browser is off.
- **Login data**: In the row below Browser. The AI browser window stores login data separately. Select **Delete**, then select **Delete** again in the confirmation window, to close the AI browser window and delete all login data stored so far. You will need to log in again next time.
- Addresses served from your own computer open right away. External sites are asked first with a confirmation card. The AI does not make payments, post content, or change account settings. It leaves these to you.
- Design does not use the browser, and Review only opens addresses on your own computer and sites you always allowed. If the browser is not used for 30 minutes, the AI browser window closes by itself.
- **User hooks**: Runs the hooks you installed in Claude and Codex yourself while you chat in Agent Office too. Each AI has its own switch, and they are on at first. While Claude's hooks run, "Running hooks" appears. If a hook keeps you from getting a reply and "Hook failed" appears, turn off that AI's switch. When it is off, the AI runs without the hooks installed in it. If Codex has hooks you have not approved yet, "(Approval required)" appears next to the Codex name and "Open Codex to approve hooks before they can run." appears below it. Open Codex and approve those hooks so they also run in Agent Office. Meanwhile, a red dot appears on the gear in the upper left and on the **Control** tab, and the text in the Codex row turns to the warning color, so you can tell without opening Settings. These go away when you approve the hooks or turn off the Codex switch. To check right after approving, select the refresh icon to the right of the **User hooks** title. You cannot select it while the Codex switch is off. Hooks in a room's folder never run, whether the switch is on or off.
- **MCP servers**: The MCP servers installed in Claude and Codex are listed for each AI. They are all on at first and also run while you chat in Agent Office. Turn off the switch of a server you do not want, and that server does not run. Newly installed servers are added turned on. Select the refresh icon to the right of an AI's name to reload that AI's list right away. Select it after you install a new server or log in, or when the list could not be loaded. Servers installed by a plugin show the plugin name in parentheses next to their name, and servers that require login show "Login required". If a server that is on requires login or fails to connect, the text in its row turns to the warning color, and a red dot appears on the gear in the upper left and on the **Control** tab. These go away when you log in and select the refresh icon, or when you turn off the switch of a server you do not use. The row also shows what to do. For a Claude claude.ai connector, select **Open** and log in in your browser. For servers you installed in Claude yourself and plugin servers, open claude in a terminal and log in with /mcp. For Codex servers, select **Log in** to log in in your browser, and select **Cancel** to stop. If a server fails to connect and you do not use it, turn off its switch. Claude uses the tools of servers that are on in every role. Codex only uses tools that the server marks as read-only, and the other tools appear as blocked. For an AI with its **User hooks** switch off, MCP servers do not run either, and you cannot select their switches meanwhile. MCP servers in a room's folder never run, whether the switch is on or off. Gemini's MCP servers are not in this list. Long names are shortened, and you can hover over them to see the full name. If the list of servers gets long, scroll down to see it.

## Open source

Search by library name or license. Expand an entry to read its version and original notices. Select **View source** to open the project page in your browser.

## Privacy

Read the privacy policy, security notes, and user responsibilities. If the text is long, scroll down to read it.

## AI updates

Open **Manage** under **My AIs** to see connection status and installed versions. When a newer version is available, choose **Update** for one AI or **Update all** to update eligible AIs in order. Updates skip missing AIs and AIs assigned to a room where work or a handoff is in progress. If the installation cannot be verified, choose **Scan again**. For versions bundled with a desktop app or versions without update support, use the official app or the tool you used to install them. Choose **Scan again** to recheck connections and versions.

Agent Office checks once at startup. In **Settings** under **Updates**, turn off **Check for AI updates on startup** to skip this check. When the sidebar is collapsed, the status bar marks each AI with an available update. Choose **Manage** to open the AI management window.

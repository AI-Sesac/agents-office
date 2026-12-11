# Cost and AI

## Is there an extra charge?

No. The app uses the Claude, ChatGPT (Codex), and Gemini plans you already subscribe to. However, what you use counts against each subscription's usage limits.

## Can I use it with only one AI subscription?

Yes. Even in a team room, one AI takes all four roles and works from start to finish. However, when the same AI reviews, it tends to miss what it missed the first time. The app is most useful with two or more AIs.

## Why does a different AI review the work?

Because each AI notices different things. We had the AIs build a household budget app. Gaps in what Claude built stayed every time out of five when Claude reviewed it again, and were fixed every time out of five when Codex reviewed it. Which AI notices what can differ from task to task. That is why the key point is "a different AI from the one that built it takes a look."

## Which model should I choose?

At first, we recommend keeping the recommended settings. The most expensive models and high reasoning levels suit difficult tasks but use up your limits quickly. In the model list, each model has a one-line description of what it is for.

# Connection and login

## I logged in to the official app, but it still says "Login required".

Claude needs a separate login in addition to the official app. Select **Manage**, select **Log in** next to Claude, and allow access in the browser window. If Codex shows "Login required", log in the same way. For Gemini, select **Log in**, finish logging in in the browser, and paste the authentication code you receive into the app's authentication code window.

## I selected Log in, but no login page appears in my browser.

In the Connect AI window, select **Open browser** next to that AI to open the login page again. If login ends without finishing, "Could not complete login." appears at the top of the window. In that case, select **Log in** again. You can also select the row that shows **Login required** in **My AI** in the lower left (or that AI's name in the status bar at the bottom, if you collapsed the left pane) to open the Connect AI window directly.

## It says "Connected", but I get "Login required" when I chat.

The saved login has expired or cannot be used. Select **Log in** below the conversation, or select **Log in again** next to that AI in **Manage**, to log in again.

## It keeps saying "Not installed".

You may have downloaded the app without moving it to the Applications folder. Check in Finder that the AI's official app is in the Applications folder, then select **Scan again** in **Manage**.

## Only Gemini stays on "Checking" for a long time.

Gemini also looks up your remaining usage when it checks its status, so it takes a few seconds longer. Meanwhile, you can keep using the other AIs and rooms.

# Errors and replies

## It says "Limit reached".

You have used up that AI's subscription usage. You can use it again after some time. Meanwhile, you can use less of your limits by giving that role to another AI on the roles screen, lowering the reasoning level, or choosing a lightweight model.

## It says "No response received".

The AI did not finish its reply. Select **Retry** right next to it to send the same message once more. If this keeps happening, check in **Manage** that the AI is connected.

## It says "Server error" or "Connection lost".

**Server error** means a problem occurred on that AI's server. It is not a problem with your computer or the app, so select **Retry** after a while. The number in parentheses is the error code the server reported (for example, 529 means the server is receiving too many requests). **Connection lost** means the app could not reach the server. Check your internet connection, then select **Retry**. The AI where the problem occurred is shown before the message.

If you see "Server error (529): Retrying (2/10)" while it replies, the AI is retrying by itself. Wait, or stop it with **Stop**.

## A reply is marked "Interrupted".

The reply was cut off before it finished. Only the text written before the cut remains. Select **Retry** below the conversation to get the reply again from the beginning.

## Replies take too long.

Select **Stop** or press Esc to stop the reply. The text written so far stays. If replies often take long, try lowering the reasoning level by one step on the roles screen.

## The lead only says "I'll hand this off" and nothing happens.

If the lead says it will hand off the work but does not actually do so, the app checks with the lead once more and the work continues. If it is still stuck, send "Please proceed" once more.

# Rooms and files

## Where are the files the AIs created?

In the room's folder. Select **Folder** next to the conversation title to open it in your file manager (Finder). The default location is the "agent_office" folder inside your Documents folder, and a folder is created in it with the **Folder name** from the New room screen. The folder path cannot contain Korean characters. If your user name or Documents folder path contains Korean characters, select **Change** on the New room screen and choose a folder without them.

## Can AIs delete files or post to the internet on their own?

AIs cannot do anything hard to undo by themselves. Delete, export, install, uninstall, publishing to the internet, and payments are asked with a confirmation card, and the app carries them out only after you approve. Delete moves files to the Trash, so you can restore them. Install, Uninstall, Publish, and Pay cards show the exact command that will run, so check what will run before you approve.

However, AIs edit files inside the room's folder without approval. So do not keep important files in the room's folder.

MCP servers you installed in Claude and Codex are on from the start in Agent Office too, and AIs use their tools without a confirmation card (Codex only uses tools marked as read-only). Turn off servers you do not use by switching them to **Off** under **MCP servers** in the **Control** tab in Settings.

## Do AIs follow instruction files in the folder?

Yes. If the room's folder has a `CLAUDE.md` or `AGENTS.md`, the AIs read it and follow it. Each AI reads a file with a different name, so if only one exists, Agent Office creates the other name as a shortcut to that file (or, if that is not possible, as the same file or a copy) so every AI reads the same instructions. When it does, it says so in one line in the conversation. It does not touch files that already exist. Global instructions you set up in each AI are also followed.

## Does deleting a room also delete its files?

No. Only the conversation is deleted. The room's folder and files stay. If you create a room with the same folder name again, it continues to use that folder.

## I want to continue something discussed in another room.

Right-click that room in the list on the left and choose **Copy room ID**. Paste the copied ID into a message in the current room and send it, and that room's conversation is passed to the AI along with it. To refer to a single message, right-click it and choose **Copy message ID**.

# Display and settings

## I always want room folders created somewhere else.

In the **New room** tab in Settings (the gear in the upper left), select **Change** next to **Default folder** and choose a folder. Rooms you create after that are created in the folder you chose. The folders of rooms you already created are not moved. Select **Reset** to go back to "agent_office" inside your Documents folder. You can also choose in the same tab which mode (**Team** or **1:1**) is selected first on the New room screen.

## The text is too small or too large.

In the **Text size** tab in Settings, choose one of five steps from 85% to 125%. The whole screen gets larger or smaller. With Cmd on Mac or Ctrl on Windows, `+` and `-` also change it one step at a time, and `0` resets it to 100%.

## I want a dark screen.

Choose a color scheme in the **Theme** tab in Settings. Choose **Dark** or a dark color scheme and it changes right away. Choose **System** to follow your computer's appearance setting.

## I want always allowed commands to be asked again.

The **Permissions** tab in Settings shows the always allowed commands for each room. Select **Revoke** next to a command, and it is asked again with a confirmation card in that room from then on. To remove the items in every room at once, select **Revoke all**.

## Notifications do not appear.

First, check in the **Notifications** tab in Settings that **Task notifications** is **On**. It is **Off** at first. Notifications only arrive while the Agent Office window is in the background. If you were looking at the window, no notification is sent. If they still do not appear when it is on, select **Open system settings** in the same tab and check that notifications for Agent Office are allowed in your computer's notification settings. Notifications do not show on screen while Do Not Disturb or a Focus mode is on in macOS, or Focus assist is on in Windows, so check those too. When everything is fixed, use **Send test notification** to see whether a notification appears.

## I want AIs to open the web pages they build themselves.

Browser control is on from the start, so there is nothing to set up. The AI opens the page in the AI browser window, clicks and checks it, then attaches a captured screen to the conversation. Addresses served from your own computer open right away, and external sites are asked first with an **Open** confirmation card. Chrome, Edge, or Brave must be installed. If you do not want this, switch **Browser** to **Off** in the **Control** tab in Settings.

## I want to delete the login data of the AI browser window.

In the **Control** tab in Settings, select **Delete** next to **Login data**, then select **Delete** again in the confirmation window. Only the login data stored in the AI browser window is deleted. The login data in the browser you normally use stays.

# Updates

## How do I get a new version?

The app checks for new versions and shows a notice above **New room** in the upper left. Select **Update** to download and install the new version, and the app reopens. To check right away, select the version below the app name or select **Check now** in the **Updates** tab in Settings.

## I want to turn off checking for new versions.

Choose an option for **Automatic checks** in the **Updates** tab in Settings. **At startup only** checks only once when you open the app, and **Never** does not check by itself. Even with **Never**, selecting **Check now** or the version below the app name checks at that time.

## I cannot select the "Update" button.

You cannot select it while an AI is working in any room. You can select it once the work finishes or you stop it with **Stop**.

## It says "Could not update."

Check your internet connection and select **Retry**. If it still fails, select **Download manually** to download the new version in your browser and install it. Even if the update fails, you can keep using the app you have now.

## I only see "Download manually" and no "Update".

On Mac, if you open the downloaded Agent Office where it is without moving it, you cannot update inside the app. Download the new version with **Download manually**, move Agent Office as you did when you first installed it, and then open it.

# Office

## The robots in the Office are dozing.

That is not a malfunction. They are in the Sleeping state. Roles look like this when no work is in progress and they did not take part in the last task. When you send a message and work goes to that role, it starts moving again.

## I want to stop the motion in the Office.

In macOS System Settings, go to Accessibility, then Display, and turn on "Reduce motion". The robots stop moving.

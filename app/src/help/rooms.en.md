# Create a room

A room combines one conversation and one folder. AIs create and edit files inside that room's folder.

1. Select **New room** in the upper left.
2. Enter a room name in **Topic**. You can change it later.
3. **Folder name** is filled in from the topic. If the topic contains Korean characters, it becomes room. The folder path cannot contain Korean characters, so change it to English letters.
4. **Folder** shows where the room's folder will be created. To use a different location, select **Change**. You can change the initial location in the **New room** tab in Settings.
5. Choose a **Mode**. **Team** is selected at first. You can change it to **1:1** in the **New room** tab in Settings.
6. Choose the **AI** to use. You can only choose connected AIs. In 1:1 too, if several are on, the app recommends the one that fits the task.
7. Choose a **Recommendation**. **Automatic** is selected at first.
8. **Roles** is filled in with recommendations. To change them, select **Change** and choose the AI, reasoning level, and model for each role.
9. Select **Create**.

## Team and 1:1

- **Team**: The work is split into roles. One AI builds and another AI reviews. This is the main way to use the app.
- **1:1**: You talk directly with one AI. That AI answers and creates files itself, with no handoffs or reviews. Good for simple questions and small tasks.

If the work in a 1:1 room grows, expand **Roles** on the right and select **Convert to team** to turn it into a team. The conversation so far stays, and the lead takes it over and continues the work. You cannot turn a team back into 1:1.

# How a team works

A team has four roles.

- **Lead**: Takes your message, assigns the work, and reports the combined results. The lead is the only role that talks with you directly.
- **Design**: Decides how to build larger pieces of work.
- **Build**: Creates and edits files in the room's folder.
- **Review**: Checks the results for anything missing.

The work goes in this order.

1. You send a message to the room.
2. The lead answers directly or hands the work to Build or Design.
3. When Build finishes, Review always follows, even if the lead does not ask for it.
4. If Review finds something to fix, Build fixes it and Review checks once more.
5. The lead sums up the results for you. If Review found problems that were not resolved, the lead tells you instead of hiding them.

Each message shows the AI's name and role, so you can see who did what. To keep AIs from going back and forth endlessly, each of your messages allows the lead up to three handoffs and up to one round of fixes after review.

## Why a different AI reviews

If you ask the same AI to review its own work, it tends to miss what it missed the first time. So when you have two or more AIs, Build and Review go to different AIs. A team still works from start to finish with only one AI. In that case, the same AI reviews in a new conversation, so it catches less.

# Change roles and models

When you create a room, its roles are filled in as the app recommends. Select **Change** next to **Roles** on the right to change them.

- Turn the AIs for this room on and off in the top row of the table. You cannot turn off the last one.
- In each row, choose one AI for that role. One AI can take several roles.
- Choose the **Reasoning level** and **Model** for each role.
- The AI, reasoning level, and model you choose yourself stay when you change the recommendation. Select **Use recommended** to go back to the recommendations for everything.
- If you turn off an AI that you assigned to a role yourself, the app shows the role and asks first.
- Select **Save** to apply your changes.

If Build and Review use the same AI while another AI is also on, the notice "Build and Review use the same AI" appears with a button that changes the reviewer to the other AI.

## Recommendation

- **Automatic**: The app works out the task from your message and picks the AI and model that suit it. If the task is unclear, it is the same as **Balanced**. You can also choose the **Task** yourself.
- **Fast**: Uses lightweight models and lower reasoning levels.
- **Balanced**: Uses a suitable model for each role with the High level.
- **Best quality**: Uses top models. It can use up your limits quickly.

Set the initial recommendation for new rooms in the **New room** tab in Settings. Rooms created before this option existed keep their AIs and models. Once you choose a recommendation there, the room follows it.

- The list only shows models your account can use. Each model has a one-line description of what it is for.
- For Gemini, each model has a fixed reasoning level. So the reasoning level field is locked and follows the model you choose.

In a 1:1 room, change the AI, model, and reasoning level with **Change** next to **Roles** on the right.

## What the app asks before sending

- **When the model has to change**: If the AI is not connected, the usage limit is reached, or the model is unavailable, the app shows the reason and the models you can use instead. It sends only after you choose one.
- **When material goes to another company**: Before handing text made by one company's AI to another company's AI, the app shows who sends and who receives. It also asks before handing over the result of a command you approved. Selecting **Send** applies to that task only.
- Select **Cancel** to stop without sending. Select **Retry** to be asked again.

# Manage rooms

- Use the pencil button next to the conversation title to change the **Topic**.
- Change the text size in the **Text size** tab in Settings or with keyboard shortcuts ("Settings and updates" in Help).
- Confirmation cards appear under Roles in the right pane, whatever the window width.
- Select the **Office** and **Roles** names in the right pane to collapse or expand each one. Roles is collapsed at first and shows **Change** with a single row below it of each role's picture and status dot. Hover over it to see the roles and their status. Expand Roles to see the AI and model for each role, **Convert to team** in a 1:1 room, conversation usage, and **New conversation**. When you collapse Office and Roles, the confirmation cards move up by that much.
- Select the collapse button at the top of the left pane, to the left of the app name, to collapse the room list into a narrow strip and widen the conversation. The strip keeps only this button, Settings, and Help. **New room**, the room list, the version and updates, and **My AI** appear only when the pane is expanded. Select the button again or an empty spot in the strip to expand it.
- Select the collapse button at the top of the right pane to collapse it into a narrow strip and widen the conversation. While collapsed, it shows each role's status and, if there are confirmation cards, how many. Select it again to expand it. A collapsed pane expands by itself when a new confirmation card arrives.
- Select **Folder** to open the room's folder in Finder. The files the AIs created are here.
- Select **Delete** to delete the conversation. A deleted conversation cannot be restored, but the room's folder and files stay. If you create a room with the same topic again, it continues to use the remaining folder.
- In the list on the left, the rooms you used most recently move to the top.
- The **Getting started** room only holds a sample conversation, so it has no folder and you cannot send messages. When you are done with it, **Delete** it like any other room. You can open it again at any time with **Replay the guide** in Help.

## Status bar

A one-line status bar is always at the bottom of the window. Its height stays the same when you collapse or expand panes, so the conversation does not move.

- With the left pane expanded, the left side shows the status of the current room: the role and AI that are working (for example, "Build (Codex): Working"), the number of confirmation cards awaiting your answer (for example, "Awaiting confirmation: 2"), and the reason a reply was not received (for example, "Limit reached"). It is empty for idle rooms and for the **Getting started** room.
- With the left pane collapsed, the left side shows a compact **My AI**. Select a connected AI's usage to open the usage window. Select the name of an AI that shows **Login required** or **Not installed**, or select **Manage**, to open the Connect AI window.
- If AIs are working in other rooms, the right side shows how many, such as "2 other rooms running". Select it to open a list of those rooms above it, and choose one to go to that room. When the work in another room finishes, that room's topic and "Completed" (or the reason, if there was a problem) appear. Select it to go to that room. This also appears while you are viewing the Office or a terminal. In a narrow window, "running" is dropped and it shows "2 other rooms".

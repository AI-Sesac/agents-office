# Confirmation cards

Tell the AI what you want to achieve. It chooses how to do the work. If the request is clear and easy to undo, it gets started right away. If a choice would change the result, it asks one question at a time.

The app asks for approval on the right before actions such as deleting a file, publishing, paying, or running a command beyond the AI's permissions. If you ask to review a plan first in a team room, the team waits for you to approve it.

If an action such as sending someone your files or overwriting an original has no matching card, the AI explains the consequences in chat and waits for your answer.

Codex can create files and make small text edits in the room without asking. Deleting a file requires a Delete card. Larger changes and renames may stop. Codex may ask you to approve a command to install tools or run tests. Commands you approve and connected tools can change files directly.

- **Delete**: The card shows each file and its parent folder. Deleting a link moves only the link to the Trash and leaves the original in place. When deleting an original, the card shows how many links in this room will break. Choose **View details** to see the full paths and affected links. The app only checks links inside this room.
- **Export**: Copies files to the location you choose.
- **Install**, **Uninstall**: Installs or removes a program on this computer. The AI can set up tools for this room on its own within its permissions.
- **Publish**: Publishes to the internet so anyone can see it.
- **Pay**: You will be charged.
- **Run**: Runs a command on this computer. Commands that keep running, such as a development server, start in the room's terminal.
- **Open**: The AI opens an external site in the AI browser window. This appears only when **Browser** is turned on in the **Control** tab in Settings. Addresses served from your own computer open without asking.

Each card states in one line what it does and what happens as a result. Install, Uninstall, Publish, Pay, and Run cards show the exact command that will run. If you’re unsure, select **Later** and ask “What will this change?” Except for commands started in the terminal, a command that has not finished after 10 minutes is stopped and the lead tells you. You can return to the card at any time. When it finishes, the lead tells you the result.

Cards that run commands can have an **Always allow** button. Select it, and other Run commands using the same program can run in that room without asking again. Revoke Always allow in the **Permissions** tab in Settings.

An **Open** card shows the address it will open. Select **Open** to open that address once. Select **Always allow** to open the same site in that room without asking again. This applies to the whole site, so other addresses on the same site do not ask either. The Review role does not show this card and only opens sites you have always allowed.

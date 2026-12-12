# Confirmation cards

AIs can only create and edit files inside the room's folder. For anything hard to undo, the AI does not act on its own. Instead, it asks with a confirmation card on the right. The app carries out the action only after you approve it.

- **Delete**: The card shows each file and its parent folder. Deleting a link moves only the link to the Trash and leaves the original in place. When deleting an original, the card shows how many links in this room will break. Choose **View details** to see the full paths and affected links. The app only checks links inside this room.
- **Export**: Copies files to the location you choose.
- **Install**, **Uninstall**: Installs on or uninstalls from this computer.
- **Publish**: Publishes to the internet so anyone can see it.
- **Pay**: You will be charged.
- **Run**: Runs a command on this computer. Commands that keep running, such as a development server, start in the room's terminal.
- **Open**: The AI opens an external site in the AI browser window. This appears only when **Browser** is turned on in the **Control** tab in Settings. Addresses served from your own computer open without asking.

Each card states in one line what it does and what happens as a result. Install, Uninstall, Publish, Pay, and Run cards show the exact command that will run. Check the command before you approve. Except for commands started in the terminal, a command that has not finished after 10 minutes is stopped and the lead tells you. Select **Later** to keep the card so you can run it at any time. When it finishes, the lead tells you the result.

Cards that run commands can have an **Always allow** button. Select it, and the same command runs in that room without asking again. Revoke Always allow in the **Permissions** tab in Settings.

An **Open** card shows the address it will open. Select **Open** to open that address once. Select **Always allow** to open the same site in that room without asking again. This applies to the whole site, so other addresses on the same site do not ask either. The Review role does not show this card and only opens sites you have always allowed.

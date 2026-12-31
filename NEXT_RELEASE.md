### Features

- Sync one notebook by name from the Obsidian command line, without the prompt. This is handy for scripts, and works on desktop (#73):

    ```bash
    obsidian remarkable-synchronizer:sync-notebook name="Folder/My journal"
    ```

    - `name` is the exact name of the notebook, or its full path.
    - The command waits for the end of the sync, then prints an answer that starts with `Synced` or `Error:`. A script should read this text, not the exit code.
    - If something is missing, for example a PDF that is too large to annotate, the answer has a `Warning:` with the reason.
    - If several notebooks have that name, nothing is synced, and the answer lists the full path of each one. If there is none, it names the ones that look alike.

Run the commands one after the other, not at the same time. The [usage guide](https://dsebastien.github.io/obsidian-remarkable-sync/usage) has the details.

The **Sync a notebook** command works as before.

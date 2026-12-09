# Accounts and sharing

## Sign-in

- Accounts have a user name and a password. Anyone who can reach the server can create one unless sign-up is turned off.
- Change password signs out the other devices.

## Projects

- Projects are kept on the server. File > Open lists your projects and the ones shared with you.
- A project is shared as view only or editable. Only the owner shares or deletes it.
- Projects are imported from an `.osp` file and downloaded as one.

## Editing

| Situation | Behavior |
|---|---|
| Someone else is editing | The project opens read-only and names the editor |
| A save would replace a newer save | You choose to replace their changes or save a copy |
| A read-only project is changed | It can be saved as your own copy |
| Unsaved work | Kept on the server every 30 seconds and offered back at the next sign-in |

## Residential trace synchronization

- Trace changes use a project-scoped update path separate from the normal project edit lock. The user must still have permission to edit the project.
- When offline, trace edits and photo attachments remain queued on the device. The interface shows pending, syncing, saved, conflict or error status. Queued work is acknowledged only after the server confirms it.
- The trace queue is scoped to the signed-in account and project. Use **Sync now** after reconnecting if work is still pending.
- If the session expires, sign in again to return to the open project; queued edits remain on the device and resume syncing after reauthentication.
- Independent field changes can merge. A same-field conflict shows the local and server values and requires an explicit choice; local changes are not silently discarded.
- Clearing this device's trace cache is separate from project storage. Do not clear pending work unless it has been synchronized or is intentionally being discarded.

## Shared and personal data

| Data | Kept |
|---|---|
| Preferences, workspaces, ribbon | Per user |
| Symbol and macro library, parts, manufacturers, blocks | Shared by everyone on the server |

## Storage

- Everything is in the data folder. Back it up by copying the folder.

# @stargazing/bridge

The contract between the app and the desktop shell: what the Electron preload exposes to the app
as `window.stargazingDesktop`, and the IPC messages between the preload and the main process.
The main process, the preload and the app all import it, so none of them can drift from the
others. It is TypeScript source, bundled by Vite into each of them (no build of its own).

| Module                  | What it holds                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `src/contract.ts`       | The bridge's version (0), its global's name, its shape and schema, the IPC channels   |
| `src/deep-link.ts`      | Deep links (a room code from `@stargazing/room-protocol`) and their messages' schemas |
| `src/downloads.ts`      | The download messages: choosing where to save, writing, naming and deleting a file    |
| `src/download-names.ts` | The rules of downloaded files' names, which the Android shell follows too             |

Import a module by its path: `@stargazing/bridge/contract`, `@stargazing/bridge/deep-link`.

Every message carries a `type` and the bridge's `version`; every schema refuses any other version,
naming both (`AGENTS.md`, Formats). Everything is validated where it arrives: in the main process,
in the preload, and again in the app (`app/src/lib/platform/`).

How the shell uses it: [docs/architecture/desktop.md](../../docs/architecture/desktop.md).

## Testing

`just test` runs its unit tests (`src/**/*.test.ts`, in Node); `just check` type-checks it.

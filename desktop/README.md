# desktop

The Electron shell: the desktop app for Windows, macOS and Linux. It bundles the app's production
build (`app/build`), serves it from its own `app://stargazing/` origin, proxies the stream hosts
natively, and exposes a small typed bridge to the app (`packages/bridge/`). How it works and why:
[docs/architecture/desktop.md](../docs/architecture/desktop.md).

| Path                         | What it holds                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `src/main/`                  | The main process: window, `app` scheme, stream proxy, navigation, deep links, the downloads' files, the backup folder |
| `src/preload/index.ts`       | The preload: exposes the bridge (`window.stargazingDesktop`) via `contextBridge`                                      |
| `scripts/bundle.ts`          | Bundles the main process (ES module) and the preload (CommonJS) with Vite                                             |
| `scripts/build.ts`           | The unpackaged app in `dist/`: the bundles and a copy of `app/build`                                                  |
| `scripts/dev.ts`             | `just dev`: Vite's dev server and Electron on it                                                                      |
| `scripts/package.ts`         | Packages `dist/` with electron-builder                                                                                |
| `electron-builder.config.ts` | The packages of each platform, the fuses, the `stargazing://` scheme                                                  |
| `build-resources/`           | The app icons, rendered by `app/scripts/desktop-icons.ts` (`just artwork`)                                            |
| `tests/smoke.e2e.ts`         | The smoke test, driving the built app with Playwright                                                                 |

## Running and testing

From the repository's root:

- `just dev`: the app in Electron, on Vite's dev server (the `app` scheme and the stream proxy
  exist only in builds).
- `just check` and `just test`: `tsc`, and the main process's unit tests (its rules are written
  apart from Electron's APIs, so they run in Node).
- `just full` adds the smoke test (on a virtual display when there is none) and the packages this
  machine can make, in `release/`. On Linux they are made in electron-builder's Docker image
  (Wine and `rpmbuild`), so Docker is needed: the Linux `.deb` and `.rpm` (x64 and arm64) and the
  Windows installer (one NSIS installer holding both). macOS packages (`.dmg`, and the `.zip`
  only the updater downloads, per architecture) are made on a Mac.

Packages are unsigned; the release signs them (`package.ts --signed`) and builds in the app path
its updates come from. Updates: `src/main/updates.ts` and `updater-engine.ts`, see
[Releases and updates](../docs/architecture/releases.md).

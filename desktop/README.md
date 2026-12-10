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
| `scripts/build.ts`           | The unpackaged app in `dist/` (and the suite's in `dist-e2e/`): the bundles and the app's build                       |
| `scripts/dev.ts`             | `just dev`: Vite's dev server and Electron on it                                                                      |
| `scripts/package.ts`         | Packages `dist/` with electron-builder                                                                                |
| `scripts/check-packages.ts`  | Checks each package's executable is for its processor (arm64 builds are never run in CI)                              |
| `scripts/windows-smoke.ts`   | Installs the Windows installer, runs the packaged app's smoke test on it, uninstalls it (on Windows)                  |
| `electron-builder.config.ts` | The packages of each platform, the fuses, the `stargazing://` scheme                                                  |
| `build-resources/`           | The app icons, rendered by `app/scripts/desktop-icons.ts` (`just artwork`)                                            |
| `tests/`                     | The end-to-end suite, driving the suite's app with Playwright (`electron-app.ts`)                                     |

## Running and testing

From the repository's root:

- `just dev`: the app in Electron, on Vite's dev server (the `app` scheme and the stream proxy
  exist only in builds).
- `just check` and `just test`: `tsc`, and the main process's unit tests (its rules are written
  apart from Electron's APIs, so they run in Node).
- `just full` adds the end-to-end suite (on a virtual display when there is none; see
  [Tooling](../docs/architecture/tooling.md#end-to-end-tests)) and the packages this machine can
  make, in `release/`, their executables' processors checked (`scripts/check-packages.ts`), and
  on Linux the x64 build started, unpacked then as its AppImage (`tests/packaged/`,
  `playwright.packaged.config.ts`: watched from outside, since a packaged app refuses the
  debugging switches; the AppImage needs FUSE's `fusermount3`). On Linux
  they are made in electron-builder's Docker image (Wine and `rpmbuild`), so Docker is needed: the Linux `.deb`, `.rpm` and AppImage (x64 and arm64) and the
  Windows installer (one NSIS installer holding both). macOS packages (`.dmg`, and the `.zip`
  only the updater downloads, per architecture) are made on a Mac.

Packages are unsigned; the release signs them (`package.ts --signed`) and builds in the app path
its updates come from. Updates: `src/main/updates.ts` and `updater-engine.ts`, see
[Releases and updates](../docs/architecture/releases.md).

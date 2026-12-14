# Tooling and CI

## Workspace

A pnpm workspace (`pnpm-workspace.yaml`): `app/`, `desktop/`, `website/`, `packages/*` (room
codes in `packages/room-protocol/`, telescope in `packages/telescope/`, the desktop bridge in
`packages/bridge/`), and `backend/` (the Worker). pnpm is
pinned through `packageManager`, Node through `.node-version`, and `engineStrict` refuses other
versions. Dependencies are saved at exact versions (`savePrefix: ''`); the lockfile is the
source of truth, and CI installs with `--frozen-lockfile`. Only `esbuild` and `workerd` may run
install scripts.

## TypeScript

`tsconfig.base.json` holds the strict options `AGENTS.md` requires. `app/tsconfig.json` and
`website/tsconfig.json` extend SvelteKit's generated `$app/tsconfig` and the base; the desktop
shell (and its smoke test) and each package have their own; the root `tsconfig.json` covers the repository's scripts and configuration files,
which Node runs directly (type stripping, hence
`erasableSyntaxOnly` and `.ts` extensions in imports).

## The `just` recipes

Some files the code imports are generated and ignored by git: SvelteKit's types and the
`$app/tsconfig` the `tsconfig.json` of the app and the website extend (`svelte-kit sync`), and
Paraglide's compiled messages (`scripts/generate-messages.ts` in each, with the options in its
`i18n.config.ts` that the Vite plugin uses too). The private recipe `just generate` writes both, and `lint`, `check` and
`test` run it first, so a fresh checkout passes them without a build.

`just lint` formats with Prettier, then runs ESLint with `--max-warnings 0`
(`typescript-eslint`'s `strictTypeChecked` and `stylisticTypeChecked`, `eslint-plugin-svelte`,
and the restrictions listed in [Security](security.md)), the convention checks below and
`pnpm audit`, then Android lint. `just check` runs `svelte-check` over the app and the website
(which also covers their TypeScript) and `tsc` over the desktop shell, the packages and the
scripts. `just test` runs the unit tests (Vitest, in Node) of the app and the website
(`src/**/*.test.ts`), then the root `vitest.config.ts` (the desktop shell's tests, the packages',
telescope's offline from recorded fixtures, and the scripts'), then the Android app's JVM unit
tests. There are no component tests: the end-to-end suites check the interface. `just full` adds
the production builds of both, their end-to-end suites, the budgets
([Performance](performance.md)), the desktop app's smoke test and packages
([The desktop app](desktop.md)) and the Android release APK.
The Android steps need the Android SDK and JDK 21; without an SDK they are skipped with a
message, except in CI, where that is an error ([The Android app](android.md)).

Private recipes that call live services, never run by the checks or on pull requests:
`just check-providers` (telescope's provider check), `just update-crush-wasm` (refreshes
telescope's bundled `crush.wasm`; `--check` only compares) and `just update-anime-mapping`
(regenerates telescope's bundled anime mapping, TMDB to MyAnimeList, from Anime-Lists' and
Kometa's lists on GitHub).

## Convention checks

Small scripts in `scripts/`, over the files git tracks (ignored files, such as generated code,
are never listed):

- `check-file-headers.ts`: every TypeScript file starts with a doc comment with `@module`, every
  Svelte file with an `@component` comment, every JavaScript, CSS and Kotlin file with a block
  comment.
- `check-colour-literals.ts`: no hex colour, colour function, named colour as a CSS value, or
  class of Tailwind's default palette.
- `check-suppressions.ts`: every ESLint suppression is `eslint-disable-next-line <rule> --
<reason>`.

## End-to-end tests

Three Playwright suites, each test waiting for the event or state it expects, never a fixed
delay:

- **The app** (`app/tests/*.e2e.ts`), in Chromium, against the app's end-to-end build served by
  `vite preview --mode e2e`: the shell, accessibility (axe on every page, the player and its
  panels and every dialog, in both themes, once their animations have ended, since axe reads
  colours as drawn; 48-pixel targets on a phone and a TV; focus with a remote and a keyboard),
  browsing, playback (the best playable
  quality, a quality switch, the fallback to the next provider, PNG-wrapped segments, a slow
  provider, placeholders, nothing found), subtitles (listed, the provider's, a file from the
  device), the library (resume and start over, continue watching, watched marks, the watchlist),
  watch together, and the content security policy of the production build. Watch together
  (`together.e2e.ts`) runs two and three participants, each in a browser context of its own (its
  own IndexedDB and player), against the backend in `wrangler dev` (the local environment, whose
  allowed origins include the suite's `vite preview`; the suite's configuration starts it): a
  room started from a title, joined with its code and from its invite link's page; play, pause,
  seek, speed and provider changes from each participant, and episode and title changes, reaching
  the others with their notices; a connection dropped and refused for a while (the room socket
  routed through the test), back in the room as the same participant with the change made
  meanwhile; leaving, by Back (which asks first) and from the room's panel; and a pause the player
  didn't command, out of sync until Catch up or Play.
  Each test's room creations come from an address of its own (`CF-Connecting-IP`, added past the
  page as Cloudflare adds it), so the backend's limit per network holds at any pace.
- **The desktop app** (`desktop/tests/*.e2e.ts`), through Playwright's Electron support, on
  `desktop/dist-e2e` (the shell with the app's end-to-end build): the smoke test (the window, the
  bridge, navigation, the stream proxy's rules and redirects, deep links, backups by hand and as
  the window closes), playback through the shell's real stream proxy, a download written where the
  save dialog says, a backup restored by a second install sharing its folder (merged, and in
  place), and the trailer player leaving nothing behind.
- **The website** (`website/tests/*.e2e.ts`), against its production build served by
  `wrangler pages dev`, which emulates Cloudflare Pages (`_headers`, `_redirects`, the nearest
  `404.html`).

The packages are started too, from outside, since nothing can drive a packaged app from inside
([The desktop app](desktop.md)):

- **The packaged desktop app** (`desktop/tests/packaged/`, `playwright.packaged.config.ts`): the
  x64 Linux build after every packaging on Linux, unpacked then as its AppImage (which its
  runtime mounts through FUSE: the setup installs `fuse3`), and the app the Windows installer installed
  (`just windows-smoke`, `desktop/scripts/windows-smoke.ts`: a silent per-user install, its
  Start menu shortcut, then a silent uninstall through the command its entry in the registry's
  list of installed programs gives, which leaves neither, nor that entry). It runs the app on its
  origin (its IndexedDB appears in the data folder), asks TMDB for the home page and no host
  outside the app's services (through a local proxy that refuses everything), and refuses the
  remote debugging switches, exiting before it opens anything.
- **The APK** (`just android-smoke`, `app/scripts/android-smoke.ts`), on an emulated phone and an
  emulated Android TV (API 36, both with a WebView far past Chromium 111), scripted with the SDK's
  own tools: each AVD made in a temporary folder, booted headless with KVM (CI's job opens
  `/dev/kvm` to the runner's user with a udev rule), one at a time, with 2 processors (the
  runner's), 2.5 GiB of memory and a 3 GiB data partition (the device profiles' 6 GiB one needs more
  disk than the runner has free). The phone runs AOSP's image: on the runner's two processors, the
  Google APIs image's services keep the system busy for minutes after it boots (ANRs, even a restart
  of the system server). Once the boot's broadcasts are delivered (`am wait-for-broadcast-idle`,
  which Android may give up on when a queue stays stuck: the test then goes on), its network goes
  off, the APK is installed (a release's, signed with the release key; otherwise the unsigned one of
  `just android-apk`, signed with a key made for the run) and started from the device's launcher
  entry (`LAUNCHER`, `LEANBACK_LAUNCHER`); it passes when the WebView's accessibility tree shows the
  app's frame around the home page (its navigation's Home entry: offline, the page says the catalog
  can't be reached) and no crash was reported. On the runner, System UI answers late, and Android
  puts a "System UI isn't responding" dialog in front of the app, where `uiautomator` (which reads
  only the window in front) sees it instead: the test presses its "Wait", and a step adb fails on
  because it lost the device for a moment runs again once the device is back. Each emulator's
  output, and when the app fails, the device's log, screenshot and accessibility tree, are kept in
  `app/android/build/smoke-logs/`, the artifact `android-smoke-logs` when the job fails.
- **The update test**, before every automatic release: the published build of x64 Linux (its
  `.deb`, then its AppImage) and Windows updating itself to the new one ([Releases and updates](releases.md#the-update-test)).
  `desktop/scripts/check-packages.ts` checks after every packaging that each package is named as
  the release recipe publishes it and its update feeds list it.

Every test watches its page (`tests/page-health.ts`, `desktop/tests/electron-app.ts`) and fails
on any content security policy violation, uncaught exception or console error.

**No test calls a live service.** In the app's suite, every request off the local server is
refused and reported, except those the fakes answer; the desktop app resolves no host name but
the fake stream host's. The fakes, in `app/tests/`, are shared by both suites:

- TMDB (`tmdb-fixtures.ts`): the catalog's recorded fixtures (`just record-fixtures`), and the
  recorded title of each kind for any title a recorded list holds; images of realistic weight.
  The app's suite runs on the day the fixtures were recorded (Playwright's clock), so what is
  aired doesn't depend on the day it runs.
- telescope's services (`services/stream-services.ts`): the provider list, each provider's
  answer as the test sets it (a stream, nothing, an error, or held until the test releases it),
  the subtitle service and TheIntroDB.
- The stream hosts (`services/stream-host.ts`): HLS streams of every shape the providers serve
  (master playlists with HEVC and HDR variants declared, MPEG-TS and fragmented MP4, playlists
  without codecs, PNG-wrapped segments, a placeholder, a host whose files expire after the
  lookup), refusing any request without the playback headers. Their media is one committed
  8-second clip (`tests/fixtures/media/`, about 75 KB: one MPEG-TS segment, and one fragmented
  MP4 segment with its init segment), served as every segment of a stream with its timestamps
  moved to that segment's place (`services/media.ts`), so a stream is continuous and as long as
  its playlist says (longer than any fixture's runtime) without any file of that length. The
  tests never need ffmpeg; `just test-media` remakes the clip with it
  (`scripts/generate-test-media.ts`) when a case needs other media. The app's suite reaches the
  host through a route that plays the stream proxy, the desktop suite through a real HTTPS
  server on the loopback interface.

**The end-to-end build** (`just build-e2e`, `vite build --mode e2e` into `app/build-e2e` and
`app/.svelte-kit-e2e`) is the production build with the local configuration and one difference:
telescope's exchange with the stream API is sealed by the site's `crush.wasm` with a key only
the real stream API holds, so `tests/services/build-plugin.ts` swaps
`packages/telescope/src/sealed-exchange.ts` for the same exchange in the clear
(`clear-exchange.ts`), in the page and in the downloads worker. Everything around it (the
provider list, the replies' reading, playlists, probing, the placeholder rule, the stream
proxy) runs as in a release. The packages are made from the production build, never from this
one.

## CI

`.github/workflows/ci.yml`, on every pull request and every push to `main`:

1. **`just full`** on Linux, then a check that formatting was committed (`git diff --exit-code`):
   lint, check, test, the production and end-to-end builds, the three end-to-end suites, the
   budgets ([Performance](performance.md)), and the packages Linux can make: the Linux `.deb`,
   `.rpm` and AppImage and the Windows installer (Wine, in electron-builder's image) for x64 and arm64, and the
   Android APK. The arm64 builds are cross-compiled and never run: `desktop/scripts/check-packages.ts`
   reads each build's executable header (ELF, PE, Mach-O) and fails when one isn't for its
   processor.
2. **macOS packages**, on a push to `main` only (or a dispatch that asks for them), once `just
full` passed: `just package-desktop` on an Apple silicon runner, both architectures, checked
   the same way. A minute there is billed as ten on Linux.
3. **Smoke tests of the Windows installer and the APK**, on a push to `main` only (or a
   dispatch), once `just full` passed, from the packages that job made (kept as artifacts for a
   day): `just windows-smoke` on a Windows runner, `just android-smoke` on Linux with KVM
   (above). Every release runs them too, on its own signed packages, before it publishes
   ([Releases and updates](releases.md#the-release-recipe)).
4. **Deploy**, after a push to `main` passes: `just deploy` (the website) with the
   `CLOUDFLARE_API_TOKEN` secret and the `CLOUDFLARE_ACCOUNT_ID` variable, in the `production`
   environment, one deploy at a time, and only while the run's commit is still the tip of `main`,
   or is followed only by Daily maintenance's commits, whose pushes start no run (read from
   GitHub's API with the job's token): a run that finishes late after the owner's next push ends
   without deploying, so an older commit never replaces a newer one's deploy.

Daily maintenance's pushes to `main` start no CI run (pushes made with a workflow's token start
no workflow, and none is dispatched, to save CI minutes): CI runs on `main`, and deploys, with the
owner's next push, or when started by hand (`workflow_dispatch`, which deploys like a push and
builds no macOS package unless asked). Every action is pinned to a commit SHA, and checkouts don't keep the job's token. The
shared setup (pnpm, Node, `just`, the dependencies, and when asked Playwright's Chromium, JDK 21,
and for the desktop suite and packages Electron's downloads cached and, on Linux, its sandbox
allowed and `fuse3` installed for the AppImage) is the composite action `.github/actions/setup`; a job that runs `just full` asks for
all of it with `full`, which also makes room on the runner and logs its resources (below).

### The runner

`just full` runs on GitHub's standard Linux runner for private repositories: 2 CPUs, 7.6 GB of
memory, a 3 GB swap file, and only 14 GB of free disk guaranteed (the public repositories' runner
has twice the CPUs and memory). Its first run there lost contact with GitHub after 65 minutes,
which leaves no log at all. The run's resources, measured there since:

- **Memory**: two peaks. ESLint's typed linting takes about 3.7 GB (with a 3 GiB heap it runs
  out); the Windows installer's two 7-Zip processes (x64 and arm64, compressing at the highest
  level) take about 5 GB together, and with the rest bring the runner to 6.6 GB used and 1.1 GB
  of swap. Gradle's daemon and Kotlin's, about 2.7 GB together, stayed up from the Android lint
  to the end of the run, which brought that peak to the limit of the memory and the swap together,
  where the runner thrashes: the likely cause of the lost runner. Kotlin now compiles inside
  Gradle's daemon, which in CI stops with each build. Vitest and Playwright
  size their workers to the CPUs (one each), and the desktop suites run one at a time.
- **Disk**: `just full` writes about 11.5 GB (the dependencies, Chromium, electron-builder's
  image, about 6.5 GB once pulled, Wine's prefix, Electron's downloads, and the packages of both
  architectures, about 2 GB, and 0.25 GB more with the AppImages), close to the 14 GB guaranteed (the image had 15.6 GB free). So the
  setup first removes the toolchains the runner image preinstalls and nothing here uses (.NET,
  GHC, Swift, Boost, CodeQL and the Android NDKs: the app has no native code), as GitHub advises
  (actions/runner-images#2840): about 20 GB more, in 40 seconds. `full` asks for it, and
  `free-disk` for the release's Linux packages and the APK smoke tests (the emulators).
- **Evidence**: from the setup on, memory, swap and free disk are logged every 10 seconds; the
  `Resources` step closing each `just full` job (`.github/actions/report-resources`, even when it
  fails) prints the peaks and any process the kernel killed for memory, and keeps the log as the
  artifact `resources-<job>` for a week.

One job runs all of `just full`, as in Daily maintenance's releases, rather than several in parallel: each
would repeat the setup and the builds, which costs more minutes than the wall time it saves.

### CI minutes

The repository is private, so its workflows spend GitHub Free's 2,000 minutes a month, where a
macOS minute counts as ten and a Windows minute as two. Measured or estimated per run:

| Run                                   | Runner  | Minutes | Billed |
| ------------------------------------- | ------- | ------- | ------ |
| `just full` (a pull request's push)   | Linux   | ~32     | 32     |
| macOS packages (a push to `main`)     | macOS   | ~10     | 100    |
| Windows installer smoke test (a push) | Windows | ~8      | 16     |
| APK smoke test, phone and TV (a push) | Linux   | ~12     | 12     |
| Deploy (a push to `main`)             | Linux   | ~3      | 3      |
| Daily maintenance's daily jobs        | Linux   | ~11     | 11     |
| The weekly update (tests only)        | Linux   | ~10     | 10     |

`just full`'s minutes, measured on the runner: setup 2 (the toolchains removed, dependencies,
Chromium, JDK), lint 3.5 (ESLint 1, the audit and the Android lint 2), check 0.5, test 1, the
builds and the app's and website's suites 4.5 (watch together about 1), the budgets 1.5, the desktop suite 0.5, the
desktop packages 16 (pulling electron-builder's image, then the Linux and Windows packages of
both architectures, their check and the packaged app's smoke test, unpacked and as its AppImage;
of which about 4 for the AppImages and building each Linux package on its own, estimated, not yet
measured on the runner), the APK 1.5.

A month: Daily maintenance takes about 330 (daily) and 40 (weekly) minutes, and its hotfixes
about 360 (below), and each milestone merged to `main` about 165 (its push's `just full`, macOS
packages, smoke tests and deploy). With four merges a month, that leaves about 610 minutes, some
19 pushes to pull requests. Releases come on top, each with its
smoke tests (about 28 billed minutes), and an automatic one with its update tests. Maintenance
runs `just full` only before it releases (the owner's decision): a refresh that changes the
anime mapping or `crush.wasm` costs its tests (about 5) and a hotfix release with its
`just full` and update tests (about 120 billed minutes). The anime mapping's lists changed 17
times from mid-November to mid-December 2026, but the mapping generated from them on 3 days
only: about three hotfixes a month. When the month runs short, the pushes to pull requests are what to spend less of: push a branch once its
local checks pass, and let the cancelled runs of a pull request (each new push cancels the one
before) save the rest.

## Dependencies' age

A version is installed only once it is 7 days old (`minimumReleaseAge: 10080`, strict, in
`pnpm-workspace.yaml`). The exceptions (`minimumReleaseAgeExclude`) are grouped under a comment
giving their reason and the day their version turns 7 days old: an owner-announced `horizon-*`
release (with a dependency it requires at a version no older release satisfies), and a version
fixing an advisory. Daily maintenance removes each once it is old enough; `minimumReleaseAgeExcludePrune`
drops one the lockfile no longer holds.

## Daily maintenance

`.github/workflows/maintenance.yml` gives the guarantees of AGENTS.md (Daily maintenance), on
Linux only:

- **Every day**: `just check-providers` (run again five minutes after a failure; only the second
  result counts), `just audit` on `main`, and the `crush.wasm` refresh: `just update-crush-wasm`
  takes the site's new copy only if every verified provider serving the reference titles with
  the bundled one still serves them with it, then `just test` runs and the change is committed
  as `BUILD: refresh crush.wasm`. Once that is pushed, the anime mapping's refresh
  starts from `main` as it left it: `just update-anime-mapping` regenerates the mapping, whose
  output depends only on the lists' content in a stable order, so it changes only when a mapping
  does (a few times a week at most); a change passes `just test` and is committed as
  `BUILD: refresh the anime mapping`. Its live check is the hotfix's `just check-providers`.
- **Every Monday**: `scripts/maintenance/update-dependencies.ts` removes the age exceptions whose
  version has turned 7 days old, updates every dependency but the pinned ones (`horizon-*`,
  `@bbc/tv-lrud-spatial`) to its latest version, and lets through the versions fixing an
  advisory (grouped under a comment naming the advisories). Once `just format` has run and
  `just test` passes, the changes are committed as `BUILD: update dependencies` and, when the new tools formatted
  anything, `STYLE: format with the updated tools`. If it fails with major updates, the update is
  retried with minor and patch updates only; if that fails too, nothing changes.

Each job runs on its own and a failing one fails the run, so GitHub emails the owner. Only the
tests gate maintenance's commits to `main`, by the owner's decision to save CI minutes:
`just full` (without the audit) runs on the exact tree of every release, the hotfix's and the
weekly one's, so a commit that breaks the build reaches `main` but never a release, and the run
that finds it fails. The jobs
that run the workspace's code have no write access: they hand their commits as patches to a push
job (`.github/actions/push-to-main`), which runs only when they succeeded and the run wasn't
cancelled, applies them on the commit their job started from, refuses anything but the tree that
passed the job's tests, and pushes; a push is refused when `main` moved meanwhile.
`workflow_dispatch` runs the daily or the weekly part by
hand. Once the owner has published the first release, the daily part ships the unshipped
refreshes (`crush.wasm`, the anime mapping) as a hotfix and the weekly part releases `main` when it holds only
maintenance's changes; see [Releases and updates](releases.md#daily-maintenances-releases).

## Deploy

`just deploy` deploys the backend, then the website. `scripts/deploy-backend.ts` checks the
backend's host and keeps its DNS record ([The backend](backend.md#environments-and-deploys)),
deploys the Worker (`wrangler deploy --env production`), then makes sure the zone that holds the
backend's host has the backend's rate limiting rule (`scripts/backend-rate-limit-rule.ts`,
[The backend](backend.md#the-rate-limiting-rule)); `node scripts/deploy-backend.ts --dry-run`
builds the Worker without uploading it and reports what the record and the rule need, writing
nothing. The
zone's rules are kept by `scripts/zone-rule.ts`: each of ours found by its fixed `ref` and
description, created, rewritten or left as it is; the zone's other rules are never changed.

`scripts/deploy-website.ts` first makes sure the R2 bucket
`stargazing-downloads` exists and is served at the host of `PUBLIC_DOWNLOAD_ORIGIN`
(`scripts/download-bucket.ts`: the bucket, its custom domain with TLS 1.2 or later, then a wait,
up to five minutes, until the domain and its certificate are active), that the zone has our
Cache Rule for the bucket's feeds (`scripts/download-cache-rule.ts`), and that the bucket's CORS
policy lets the website's origin, and no other, read it with `GET` (`scripts/download-cors.ts`:
the download page reads an invite pointer and the release manifest from it,
[The website](website.md#the-download-page-unlisted-behind-an-invite-code)). The Cache Rule
caches every `.json` and `.yml` file of the download domain at the edge (matched by extension,
so it never names the app path), which Cloudflare doesn't do on its own, so the update checks of
every installed app don't each read R2, which bills reads past its free allowance. The edge keeps
a feed for 2 hours (the shortest override the free plan allows; each release purges its feeds,
so a new one is seen at once) and apps for 5 minutes. It then builds the
website, which reads nothing from the bucket, makes sure the Pages project `stargazing`
exists, uploads `website/build` with `wrangler pages deploy` to the production branch, attaches
the custom domain (the host of `PUBLIC_WEBSITE_ORIGIN` in `website/.env.production`) and its
proxied CNAME record. Each step checks what exists first, so running it again changes nothing. It never
deletes or replaces a DNS record it didn't create: a conflicting record stops the deploy with
its name. `scripts/cloudflare-api.ts` validates every Cloudflare API response by schema.

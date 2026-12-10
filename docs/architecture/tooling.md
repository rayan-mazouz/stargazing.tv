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
`just check-providers` (telescope's provider check) and `just update-crush-wasm` (refreshes
telescope's bundled `crush.wasm`; `--check` only compares).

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

`app/tests/*.e2e.ts`, run by Playwright against the production build served by `vite preview`,
and `website/tests/*.e2e.ts`, against the website's production build served by
`wrangler pages dev`, which emulates Cloudflare Pages (`_headers`, `_redirects`, the nearest
`404.html`). Every test watches its page through its suite's `tests/page-health.ts` and fails on
any content security policy violation, uncaught exception or console error. Each page is checked
with axe in the light and the dark theme.

## CI

`.github/workflows/ci.yml`, on every pull request and every push to `main`:

1. **`just lint`**, a check that formatting was committed (`git diff --exit-code`), **`just
check`** and **`just test`**, with JDK 21 for the Android steps (the runner has the Android
   SDK).
2. **Deploy**, after a push to `main` passes: `just deploy` (the website) with the
   `CLOUDFLARE_API_TOKEN` secret and the `CLOUDFLARE_ACCOUNT_ID` variable, in the `production`
   environment, one deploy at a time, and only while the run's commit is still the tip of `main`
   (read from GitHub's API with the job's token): a run that finishes late ends without
   deploying, so an older commit never replaces a newer one's deploy.

`just full` (the end-to-end suites, the budgets, the packages) joins CI in M11; until then it
runs locally, and in Daily maintenance.

On `main`, CI also runs when Daily maintenance dispatches it after pushing there (pushes made with
a workflow's token start no workflow); a dispatched run deploys like a push. Every action is
pinned to a commit SHA, and checkouts don't keep the job's token. The shared setup (pnpm, Node,
`just`, the dependencies, and when asked Playwright's Chromium, JDK 21, and for the desktop app's
smoke test and packages Electron's downloads cached and its sandbox allowed) is the composite
action `.github/actions/setup`.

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
  the bundled one still serves them with it, then `just full-without-audit` runs and the change
  is committed as `BUILD: refresh crush.wasm`.
- **Every Monday**: `scripts/maintenance/update-dependencies.ts` removes the age exceptions whose
  version has turned 7 days old, updates every dependency but the pinned ones (`horizon-*`,
  `@bbc/tv-lrud-spatial`) to its latest version, and lets through the versions fixing an
  advisory (grouped under a comment naming the advisories). Once `just full-without-audit` passes,
  the changes are committed as `BUILD: update dependencies` and, when the new tools formatted
  anything, `STYLE: format with the updated tools`. If it fails with major updates, the update is
  retried with minor and patch updates only; if that fails too, nothing changes.

Each job runs on its own and a failing one fails the run, so GitHub emails the owner. The jobs
that run the workspace's code have no write access: they hand their commits as patches to a push
job (`.github/actions/push-to-main`), which runs only when they succeeded and the run wasn't
cancelled, applies them on the commit the run started from, refuses anything but the tree that
passed `just full`, and pushes; a push is refused when `main` moved meanwhile. It then dispatches
CI on `main`, which deploys the website. `workflow_dispatch` runs the daily or the weekly part by
hand. Once the owner has published the first release, the daily part ships an unshipped
`crush.wasm` refresh as a hotfix and the weekly part releases `main` when it holds only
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

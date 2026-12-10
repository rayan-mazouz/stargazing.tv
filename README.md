# stargazing.tv

A movie, series and anime streaming app, free, with no account and no sign-in. One SvelteKit
code base, bundled into desktop apps for Windows, macOS and Linux (Electron) and an Android app
for phones, tablets and Android TV; a small website at `stargazing.tv` offers the downloads.
`AGENTS.md` is the complete specification and the rules every contributor (human or agent)
follows.

Milestone M1 (the foundation) is in place; milestone M2 brings the website at `stargazing.tv`,
the Android and desktop shells, telescope and Daily maintenance.

## Repository

| Path                      | What it holds                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                    | The SvelteKit app and, in `app/android/`, the Android app ([README](app/README.md))                                                   |
| `desktop/`                | The desktop app: Electron around the app ([README](desktop/README.md))                                                                |
| `website/`                | The static website at `stargazing.tv` (see [website/README.md](website/README.md))                                                    |
| `backend/`                | The backend Worker at `api.stargazing.tv`: watch-together rooms ([README](backend/README.md))                                         |
| `packages/room-protocol/` | Rooms' codes, routes and socket messages, shared by the app, the backend and the website ([README](packages/room-protocol/README.md)) |
| `packages/telescope/`     | Streams, subtitles and skip times by TMDB id ([README](packages/telescope/README.md))                                                 |
| `packages/bridge/`        | The IPC contract between the app and the desktop shell ([README](packages/bridge/README.md))                                          |
| `scripts/`                | Repository scripts: convention checks, the website's deploy, Daily maintenance's dependency update                                    |
| `docs/architecture/`      | One page per area: how it works and why ([index](docs/architecture/README.md))                                                        |
| `docs/dependencies.md`    | Every dependency, and why it was chosen                                                                                               |
| `.github/`                | CI (lint, check and test on every pull request and push, the production deploy) and Daily maintenance                                 |
| `justfile`                | Every recurring command                                                                                                               |

## Prerequisites

- Node 26.13 or later (the exact version is in `.node-version`), and pnpm 12.21 (pinned through
  `packageManager` in `package.json`; `corepack` or `pnpm self-update` provides it).
- [`just`](https://just.systems) 1.40 or later.
- For the Android app: the Android SDK (`$ANDROID_HOME`, or `~/Android/Sdk`) with platform 37 and
  JDK 21. Without the SDK, `just lint` and `just test` skip the Android steps and say so.
- For `just full`: `openssl`, with which the Lighthouse budgets make a throwaway certificate to
  serve the app over HTTP/2; on Linux, Docker too, which runs electron-builder's image for the
  desktop packages, and FUSE's `fusermount3` (the `fuse3` package), with which the packaged
  AppImage's smoke test mounts it.
  ffmpeg only to remake the end-to-end suites' committed stream media (`just test-media`).
- Linux, macOS or Windows (WSL). Chromium for the tests comes from Playwright (below); Electron
  downloads its own binary the first time it runs.

## Install

```sh
pnpm install
pnpm --dir app exec playwright install chromium
```

## Everyday commands

`just` alone lists them.

| Command        | What it does                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `just dev`     | The app in the desktop shell (Electron) on Vite's dev server, with the backend in `wrangler dev`, locally            |
| `just lint`    | Formats with Prettier, then ESLint, the project's convention checks, `pnpm audit` and Android lint                   |
| `just check`   | `svelte-check` over the app and the website, `tsc` over the desktop shell, the backend, packages and scripts         |
| `just test`    | The unit tests (Vitest; the backend's in the Workers runtime) and the Android app's unit tests (JVM)                 |
| `just full`    | All of the above, the production builds, the end-to-end suites, the budgets, the desktop and Android packages        |
| `just android` | Builds the Android app (debug), installs and starts it on the connected device or emulator                           |
| `just deploy`  | Deploys the backend Worker, then builds and deploys the website, to production (CI runs it on every merge to `main`) |

The website's development server, at <http://localhost:5174>, is the private recipe
`just website`.

Run `just lint`, `just check` and `just test` before every commit, and `just full` before a
milestone is merged (see `AGENTS.md`, Workflow).

## Environments

| Environment  | Website                 | Configuration                                    | Used by                                                                             |
| ------------ | ----------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `local`      | <http://localhost:5174> | `app/.env`, `website/.env`                       | `just dev`, `just website`, the unit tests, the app's end-to-end build              |
| `production` | <https://stargazing.tv> | `app/.env.production`, `website/.env.production` | the production builds (and the budgets and packages, made from them), `just deploy` |

There is no staging environment. Every value in these files is public: it ends up in the app's
JavaScript or the website's pages. See [Configuration and environments](docs/architecture/configuration.md).

## Setting up Cloudflare and CI from scratch

Everything runs on one Cloudflare account, on the free plan. The deploy creates what it needs
(the backend's Worker, its route, its DNS record and its rate limiting rule, the R2 bucket of the builds, its domain
`download.stargazing.tv`, the cache rule of its update feeds and the CORS policy that lets the
website's download page read it, the Pages project, the website's custom domain and its DNS
record) on its first run; these are the only steps done by
hand, the dashboard-only settings among them.

1. **Account and domain.** Create a Cloudflare account and add the `stargazing.tv` zone to it
   (Websites → Add a domain, free plan), then set the registrar's name servers to the two
   Cloudflare gives. Wait until the zone shows as active.
2. **HTTPS only** (dashboard-only setting: the CI token has no permission over the zone's
   settings). In the dashboard, select the zone `stargazing.tv` → SSL/TLS → Edge Certificates →
   Always Use HTTPS: On. Every hostname of the zone then redirects `http:` to `https:`; the
   website's `Strict-Transport-Security` header keeps browsers there.
3. **Bot Fight Mode off** (dashboard-only setting). In the dashboard, select the zone
   `stargazing.tv` → Security → Bots → Bot Fight Mode: Off, and keep it off. It answers 403 to
   clients it takes for bots: GitHub's runners (the deploys and releases) and every non-browser
   client of the bucket, such as electron-updater and the Android app's feed fetch, so installed
   apps would stop updating. The free plan can't limit it to one hostname.
4. **R2** (dashboard-only setting). In the dashboard, select the account → R2 Object Storage →
   Purchase R2 Plan (its free plan), add the payment method Cloudflare asks for and accept
   its terms. R2 has no hard stop: past its free allowances (10 GB of storage, 1 million Class A
   and 10 million Class B operations a month; egress is always free) it bills that payment method.
   The bucket, its domain and the cache rule that keeps the update feeds' reads low are then the
   deploy's.
5. **R2 usage notifications** (dashboard-only setting). In the dashboard, select the account →
   Notifications → Add → Usage Based Billing → Select, then create three notifications, each sent
   to the owner's email: product R2 Storage with a threshold of 8 GB, R2 Class A Operations with
   800,000, and R2 Class B Operations with 8,000,000 (80 % of each monthly allowance). One that
   fires means R2 is close to billing: find out why before the month ends.
6. **Cloudflare API token.** In the dashboard, My Profile → API Tokens → Create Token → Create
   Custom Token, named `stargazing CI`, with only the permissions the deploys use:
   - Account › Cloudflare Pages › Edit: the website's Pages project, its deploys and its custom
     domain.
   - Account › Workers R2 Storage › Edit: the bucket `stargazing-downloads` that holds the
     builds, its custom domain and its CORS policy; the release recipe uploads to it, lists it
     and deletes older releases from it, and the Invite code workflow writes its pointers.
   - Zone › Cache Purge: each release purges its feeds, its manifest and its files from the edge
     cache, and the Invite code workflow its pointers.
   - Account › Workers Scripts › Edit: the backend Worker and its Durable Objects; the deploy
     also reads the Workers' custom domains with it, to check none holds `api.stargazing.tv`.
   - Zone › Workers Routes › Edit: the backend Worker's route, `api.stargazing.tv/v0/*`.
   - Zone › DNS › Edit: the website's, the bucket's and the backend's DNS records (the backend's
     is the proxied placeholder `AAAA 100::` its route needs; the deploy only ever writes that
     one record at `api.stargazing.tv`).
   - Zone › Cache Rules › Edit: the rule that caches the download domain's `.json` and `.yml`
     files at the edge (`scripts/download-cache-rule.ts`); the deploy only ever writes that one
     rule.
   - Zone › Zone WAF › Edit: the rate limiting rule that blocks an address flooding the backend
     (`scripts/backend-rate-limit-rule.ts`); the deploy only ever writes that one rule. A token made
     before this rule existed needs it added (My Profile → API Tokens → `stargazing CI` → Edit);
     the deploy stops and names it otherwise.

   Account resources: the account. Zone resources: the zone `stargazing.tv` only. No IP
   filtering, since CI runners change addresses. The backend's first deploy creates the Worker,
   its Durable Objects, its route `api.stargazing.tv/v0/*` and the route's DNS record.

7. **CI secrets.** In this repository's settings, store the Cloudflare token as the Actions
   secret `CLOUDFLARE_API_TOKEN`, and the Cloudflare account id (dashboard home page, right
   column) as the Actions variable `CLOUDFLARE_ACCOUNT_ID`. With the GitHub CLI, without the
   token ever being printed (the project's owner may hand the token to an agent, which stores it
   the same way):
   ```sh
   gh secret set CLOUDFLARE_API_TOKEN      # paste the token when asked
   gh variable set CLOUDFLARE_ACCOUNT_ID --body <account id>
   ```
   The token is never written in the repository, a file, or a log.
8. **First deploy.** Merge to `main`. CI runs `just lint`, `just check` and `just test`, then
   `just deploy`, which deploys the backend Worker (`backend/wrangler.jsonc`, environment
   `production`: the Worker, its Durable Objects and its route `api.stargazing.tv/v0/*`), adds the
   route's DNS record (if `api.stargazing.tv` already has another record, the deploy stops and
   names it, as for the website below) and the zone's rate limiting rule for the backend,
   creates the R2 bucket `stargazing-downloads`, attaches `download.stargazing.tv` to it and
   waits until the domain is active, adds the zone's cache rule for the bucket's feeds, lets the
   website's origin read the bucket (its CORS policy), builds the website (which reads nothing
   from the bucket), creates the Pages project `stargazing`, uploads
   `website/build`, attaches `stargazing.tv` and adds its proxied CNAME record. If a record
   already exists at `stargazing.tv` (a registrar's parking page, for
   example), the deploy stops and names it: delete it in the dashboard (DNS → Records), then run
   the workflow again.

9. **Releases.** Create the Android release key and the Windows and macOS certificates in
   `signing/`, with their passwords, and the app path and the invite code as secrets, as
   [Releases and updates](docs/architecture/releases.md#keys-and-certificates) describes; run the
   **Invite code** workflow, which points the code at the downloads (until a release exists, the
   download page says the first release is coming to whoever types it); then publish the first
   release by pushing a tag `v<version>` on `main`
   (`git tag v0.1.0 origin/main && git push origin v0.1.0`). Every later release the owner starts
   is a tag on `main` the same way, and once it is published, check by hand on a phone or a TV that
   the previous APK updates itself to it (automatic releases test the desktop updates only). Neither
   a release nor a new invite code needs a website deploy.

Nothing else is changed in the dashboard by hand.

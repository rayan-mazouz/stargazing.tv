# stargazing.tv

A movie and TV streaming app (series and anime included), free, with no account and no sign-in.
One SvelteKit code base, built as a static website that installs as a progressive web app, and
as an Android app for phones, tablets and Android TV. `AGENTS.md` is the complete specification
and the rules every contributor (human or agent) follows.

## Repository

| Path                   | What it holds                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `app/`                 | The SvelteKit app (see [app/README.md](app/README.md))                               |
| `scripts/`             | Repository scripts: convention checks, the website's deploy                          |
| `docs/architecture/`   | One page per area: how it works and why ([index](docs/architecture/README.md))       |
| `docs/dependencies.md` | Every dependency, and why it was chosen                                              |
| `.github/`             | CI: `just full` on every pull request and push, the production deploy, a daily audit |
| `justfile`             | Every recurring command                                                              |

The backend Worker (`backend/`) and the room protocol package (`packages/room-protocol/`) come
with watch together (milestone M8 of the roadmap in `AGENTS.md`).

## Prerequisites

- Node 26.13 or later (the exact version is in `.node-version`), and pnpm 12.21 (pinned through
  `packageManager` in `package.json`; `corepack` or `pnpm self-update` provides it).
- [`just`](https://just.systems) 1.40 or later.
- Linux, macOS or Windows (WSL). Chromium for the tests comes from Playwright (below).

## Install

```sh
pnpm install
pnpm --dir app exec playwright install chromium
```

## Everyday commands

`just` alone lists them.

| Command       | What it does                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `just dev`    | The app's development server at <http://localhost:5173>, in the local environment                     |
| `just lint`   | Formats with Prettier, then ESLint, the project's convention checks and `pnpm audit`                  |
| `just check`  | `svelte-check` over the app, `tsc` over the repository's scripts                                      |
| `just test`   | Unit tests (Node) and component tests (Chromium)                                                      |
| `just full`   | All of the above, the production build, the end-to-end suite and the performance budgets (CI runs it) |
| `just deploy` | Builds and deploys the website to production (CI runs it on every merge to `main`)                    |

Run `just lint`, `just check` and `just test` before every commit, and `just full` before a
milestone is merged (see `AGENTS.md`, Workflow).

## Environments

| Environment  | Website                 | Configuration         | Used by                             |
| ------------ | ----------------------- | --------------------- | ----------------------------------- |
| `local`      | <http://localhost:5173> | `app/.env`            | `just dev`, every test              |
| `production` | <https://stargazing.tv> | `app/.env.production` | the production build, `just deploy` |

There is no staging environment. Every value in these files is public: it ends up in the app's
JavaScript. See [Configuration and environments](docs/architecture/configuration.md).

## Setting up Cloudflare and CI from scratch

Everything runs on one Cloudflare account, on the free plan. The deploy creates what it needs
(the Pages project, the custom domain and its DNS record) on its first run; these are the only
steps done by hand.

1. **Account and domain.** Create a Cloudflare account and add the `stargazing.tv` zone to it
   (Websites → Add a domain, free plan), then set the registrar's name servers to the two
   Cloudflare gives. Wait until the zone shows as active.
2. **API token.** In the dashboard, My Profile → API Tokens → Create Token → Create Custom
   Token, with only the permissions the deploys use:
   - Account › Cloudflare Pages › Edit: the Pages project, its deploys and its custom domain.
   - Zone › DNS › Edit, for the zone `stargazing.tv` only: the website's DNS record (it also lets
     the deploy look the zone up).
   - From milestone M8 on, for the backend Worker: Account › Workers Scripts › Edit, and
     Zone › Workers Routes › Edit for the zone `stargazing.tv` only. Nothing deploys a Worker
     before then, so add them to the token at that point.
3. **CI secrets.** In the GitHub repository's settings, store the token as the Actions secret
   `CLOUDFLARE_API_TOKEN` and the account id (dashboard home page, right column) as the Actions
   variable `CLOUDFLARE_ACCOUNT_ID`. With the GitHub CLI, without the token ever being printed:
   ```sh
   gh secret set CLOUDFLARE_API_TOKEN      # paste the token when asked
   gh variable set CLOUDFLARE_ACCOUNT_ID --body <account id>
   ```
   The token is never written in the repository, a file, or a log.
4. **First deploy.** Merge to `main`. CI runs `just full`, then `just deploy`, which creates the
   Pages project `stargazing`, uploads the build, attaches `stargazing.tv` and adds its proxied
   CNAME record. If a record already exists at `stargazing.tv` (a registrar's parking page, for
   example), the deploy stops and names it: delete it in the dashboard (DNS → Records), then run
   the workflow again.

Nothing else is changed in the dashboard by hand.

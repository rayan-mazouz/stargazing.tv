# stargazing.tv

A movie and TV streaming app (series and anime included), free, with no account and no sign-in.
One SvelteKit code base, built as a static website that installs as a progressive web app, and
as an Android app for phones, tablets and Android TV. `AGENTS.md` is the complete specification
and the rules every contributor (human or agent) follows.

## Repository

| Path                   | What it holds                                                                  |
| ---------------------- | ------------------------------------------------------------------------------ |
| `app/`                 | The SvelteKit app (see [app/README.md](app/README.md))                         |
| `scripts/`             | Repository scripts: convention checks                                          |
| `docs/architecture/`   | One page per area: how it works and why ([index](docs/architecture/README.md)) |
| `docs/dependencies.md` | Every dependency, and why it was chosen                                        |
| `justfile`             | Every recurring command                                                        |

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

| Command      | What it does                                                                             |
| ------------ | ---------------------------------------------------------------------------------------- |
| `just dev`   | The app's development server at <http://localhost:5173>, in the local environment        |
| `just lint`  | Formats with Prettier, then ESLint, the project's convention checks and `pnpm audit`     |
| `just check` | `svelte-check` over the app, `tsc` over the repository's scripts                         |
| `just test`  | Unit tests (Node) and component tests (Chromium)                                         |
| `just full`  | All of the above, the production build, the end-to-end suite and the performance budgets |

Run `just lint`, `just check` and `just test` before every commit, and `just full` before a
milestone is merged (see `AGENTS.md`, Workflow).

## Environments

| Environment  | Website                 | Configuration         | Used by                |
| ------------ | ----------------------- | --------------------- | ---------------------- |
| `local`      | <http://localhost:5173> | `app/.env`            | `just dev`, every test |
| `production` | <https://stargazing.tv> | `app/.env.production` | `vite build`           |

There is no staging environment. Every value in these files is public: it ends up in the app's
JavaScript. See [Configuration and environments](docs/architecture/configuration.md).

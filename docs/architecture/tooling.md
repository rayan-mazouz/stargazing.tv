# Tooling and CI

## Workspace

A pnpm workspace (`pnpm-workspace.yaml`): `app/`, and later `backend/` and `packages/*`. pnpm is
pinned through `packageManager`, Node through `.node-version`, and `engineStrict` refuses other
versions. Dependencies are saved at exact versions (`savePrefix: ''`); the lockfile is the
source of truth, and CI installs with `--frozen-lockfile`. Only `esbuild` and `workerd` may run
install scripts.

## TypeScript

`tsconfig.base.json` holds the strict options `AGENTS.md` requires. `app/tsconfig.json` extends
SvelteKit's generated `$app/tsconfig` and the base; the root `tsconfig.json` covers the
repository's scripts and configuration files, which Node runs directly (type stripping, hence
`erasableSyntaxOnly` and `.ts` extensions in imports).

## The `just` recipes

Some files the code imports are generated and ignored by git: SvelteKit's types and the
`$app/tsconfig` the app's `tsconfig.json` extends (`svelte-kit sync`), and Paraglide's compiled
messages (`app/scripts/generate-messages.ts`, with the options in `app/i18n.config.ts` that the
Vite plugin uses too). The private recipe `just generate` writes both, and `lint`, `check` and
`test` run it first, so a fresh checkout passes them without a build.

`just lint` formats with Prettier, then runs ESLint with `--max-warnings 0`
(`typescript-eslint`'s `strictTypeChecked` and `stylisticTypeChecked`, `eslint-plugin-svelte`,
and the restrictions listed in [Security](security.md)), the convention checks below and
`pnpm audit`. `just check` runs `svelte-check` (which also covers the app's TypeScript) and `tsc`
over the scripts. `just test` runs Vitest's two projects: `unit` (`*.test.ts`, in Node) and
`component` (`*.svelte.test.ts`, in Chromium through Playwright). `just full` adds the production
build, the end-to-end suite and the budgets ([Performance](performance.md)).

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

`app/tests/*.e2e.ts`, run by Playwright against the production build served by `vite preview`.
Every test watches its page through `tests/page-health.ts` and fails on any content security
policy violation, uncaught exception or console error. Each page is checked with axe in the light
and the dark theme.

## CI

`.github/workflows/ci.yml`, on every pull request and every push to `main`:

1. **`just full`**, then a check that formatting was committed (`git diff --exit-code`).
2. **Deploy**, after a push to `main` passes: `just deploy` with the `CLOUDFLARE_API_TOKEN`
   secret and the `CLOUDFLARE_ACCOUNT_ID` variable, in the `production` environment, one deploy
   at a time.

`.github/workflows/audit.yml` runs `pnpm audit` every day. Every action is pinned to a commit
SHA, and checkouts don't keep the job's token. The shared setup (pnpm, Node, `just`, the
dependencies and Playwright's Chromium, cached by version) is the composite action
`.github/actions/setup`.

## Deploy

`scripts/deploy-website.ts` (`just deploy`) makes sure the Pages project `stargazing` exists,
uploads `app/build` with `wrangler pages deploy` to the production branch, attaches the custom
domain (the host of `PUBLIC_WEBSITE_ORIGIN` in `app/.env.production`) and its proxied CNAME
record. Each step checks what exists first, so running it again changes nothing. It never
deletes or replaces a DNS record it didn't create: a conflicting record stops the deploy with
its name. `scripts/cloudflare-api.ts` validates every Cloudflare API response by schema.

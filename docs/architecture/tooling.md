# Tooling

## Workspace

A pnpm workspace (`pnpm-workspace.yaml`): `app/`, and later `backend/` and `packages/*`. pnpm is
pinned through `packageManager`, Node through `.node-version`, and `engineStrict` refuses other
versions. Dependencies are saved at exact versions (`savePrefix: ''`); the lockfile is the
source of truth, installed with `--frozen-lockfile`. Only `esbuild` and `workerd` may run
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

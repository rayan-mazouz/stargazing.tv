# Every recurring command of the project. `just` alone lists the everyday recipes; the others
# are private building blocks. See README.md.

set shell := ["bash", "-euo", "pipefail", "-c"]

# The release manifest the website lists outside deploys: the end-to-end suite's fixture
release_fixture := justfile_directory() / "website/tests/fixtures/release.json"

# List the everyday recipes
list:
    @just --list --unsorted

# Run the app's development server (local environment)
dev:
    pnpm --dir app exec vite dev

# Format, then lint everything: ESLint (with the Svelte rules), the project's conventions, pnpm audit
lint: generate format eslint conventions audit

# Type-check everything: svelte-check over the app and the website, tsc over the packages and scripts
check: generate
    pnpm --dir app exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm --dir website exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm exec tsc --project packages/room-protocol/tsconfig.json
    pnpm exec tsc --project packages/telescope/tsconfig.json
    pnpm exec tsc --project tsconfig.json

# Run the unit and component tests of the app, the website and the packages
test: generate
    pnpm --dir app exec vitest run
    pnpm --dir website exec vitest run
    pnpm exec vitest run

# Everything CI runs: lint, check, test, the production builds, end-to-end tests and the budgets
full: lint check test build e2e budgets

# `just full` without `pnpm audit`, which Daily maintenance runs in a job of its own
[private]
full-without-audit: generate format eslint conventions check test build e2e budgets

# Build the website with the latest release and deploy it to production (CI runs it on every merge to main)
deploy: generate
    node scripts/deploy-website.ts

# Run the website's development server (local environment), with the tests' release
[private]
website:
    RELEASE_MANIFEST="{{release_fixture}}" pnpm --dir website exec vite dev

# Generate what the code imports but git ignores: SvelteKit's types and tsconfig, Paraglide's messages
[private]
generate:
    pnpm --dir app exec svelte-kit sync
    node app/scripts/generate-messages.ts
    pnpm --dir website exec svelte-kit sync
    node website/scripts/generate-messages.ts

[private]
format:
    pnpm exec prettier --write --log-level warn .

[private]
eslint:
    pnpm exec eslint --max-warnings 0 .

[private]
conventions:
    node scripts/check-file-headers.ts
    node scripts/check-colour-literals.ts
    node scripts/check-suppressions.ts

[private]
audit:
    pnpm audit --audit-level low

# The production builds; the website's lists the tests' release (only `just deploy` reads GitHub's)
[private]
build:
    pnpm --dir app exec vite build
    RELEASE_MANIFEST="{{release_fixture}}" pnpm --dir website exec vite build

[private]
e2e:
    pnpm --dir app exec playwright test
    pnpm --dir website exec playwright test

[private]
budgets:
    node app/scripts/check-bundle-budget.ts
    node app/scripts/check-lighthouse.ts

# Regenerate the artwork from horizon-design's tokens (the output is committed)
[private]
artwork:
    node app/scripts/generate-artwork.ts

# The live check of telescope's providers and services (Daily maintenance runs it)
[private]
check-providers:
    node packages/telescope/scripts/check-providers.ts

# Refresh telescope's bundled crush.wasm from the stream API; with `--check`, only compare
[private]
update-crush-wasm *arguments:
    node packages/telescope/scripts/update-crush-wasm.ts {{ arguments }}

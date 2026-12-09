# Every recurring command of the project. `just` alone lists the everyday recipes; the others
# are private building blocks. See README.md.

set shell := ["bash", "-euo", "pipefail", "-c"]

# The release manifest the website lists outside deploys: the end-to-end suite's fixture
release_fixture := justfile_directory() / "website/tests/fixtures/release.json"
# The Android SDK: $ANDROID_HOME, or Android Studio's default folder on Linux
android_home := env('ANDROID_HOME', home_directory() / 'Android' / 'Sdk')
# electron-builder's build image (Wine and rpm), pinned by digest
builder_image := "electronuserland/builder:wine@sha256:f3a8d451994c881d0972e7b1846ee4d4fdc15eb41fc6b1f350b38cbf99ca90fe"

# List the everyday recipes
list:
    @just --list --unsorted

# Run the app in Electron against Vite's dev server (local environment)
dev:
    node desktop/scripts/dev.ts

# Format, then lint everything: ESLint (with the Svelte rules), the project's conventions, pnpm audit, Android lint
lint: generate format eslint conventions audit android-lint

# Type-check everything: svelte-check over the app and the website, tsc over the desktop shell, the packages and scripts
check: generate
    pnpm --dir app exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm --dir website exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm exec tsc --project desktop/tsconfig.json
    pnpm exec tsc --project desktop/tests/tsconfig.json
    pnpm exec tsc --project packages/bridge/tsconfig.json
    pnpm exec tsc --project packages/room-protocol/tsconfig.json
    pnpm exec tsc --project packages/releases/tsconfig.json
    pnpm exec tsc --project packages/stream-proxy/tsconfig.json
    pnpm exec tsc --project packages/telescope/tsconfig.json
    pnpm exec tsc --project tsconfig.json

# Run the unit tests of the app, the website, the desktop shell, the packages and the scripts, and the Android app's
test: generate && android-test
    pnpm --dir app exec vitest run
    pnpm --dir website exec vitest run
    pnpm exec vitest run

# Everything before a merge: lint, check, test, the production builds, end-to-end tests, the budgets and the packages
full: lint check test build e2e budgets e2e-desktop package-desktop android-apk

# Build the Android app (debug) and install and start it on the connected device or emulator
android: build (android-gradle "sync" "installDebug")
    "{{android_home}}/platform-tools/adb" shell am start -n tv.stargazing.app/.MainActivity

# `just full` without `pnpm audit`, which Daily maintenance runs in a job of its own
[private]
full-without-audit: generate format eslint conventions android-lint check test build e2e budgets e2e-desktop package-desktop android-apk

# Build the website with the latest release and deploy it to production (CI runs it on every merge to main)
deploy: generate
    node scripts/deploy-website.ts

# Publish release <version> from its packages in <folder> to the download bucket (CI runs it from a version tag)
release version folder:
    node scripts/release/release.ts publish {{version}} {{folder}}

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

# Typed linting of the whole workspace needs more than Node's default heap (about 2 GiB on CI).
[private]
eslint:
    NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 .

[private]
conventions:
    node scripts/check-file-headers.ts
    node scripts/check-colour-literals.ts
    node scripts/check-suppressions.ts

[private]
audit:
    pnpm audit --audit-level low

# The production builds; the website's lists the tests' release (only `just deploy` reads the bucket's)
[private]
build:
    pnpm --dir app exec vite build
    RELEASE_MANIFEST="{{release_fixture}}" pnpm --dir website exec vite build

[private]
e2e:
    pnpm --dir app exec playwright test
    pnpm --dir website exec playwright test

# The desktop app, unpackaged, in desktop/dist: the shell's bundles and the app's build
[private]
build-desktop: build
    node desktop/scripts/build.ts

# The desktop smoke test, on a virtual display when there is no real one
[private]
e2e-desktop: build-desktop
    if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then cd desktop && pnpm exec playwright test; else cd desktop && xvfb-run --auto-servernum pnpm exec playwright test; fi

# The desktop packages this machine can make, in desktop/release; `--signed` (the release) signs
# them with the self-signed certificates, and needs the app built with DOWNLOAD_APP_PATH (see
# docs/architecture/releases.md). On Linux, the Linux
# and Windows packages, in electron-builder's image (Wine for Windows, rpm), as the current user
# with a home of its own (Wine refuses a prefix it doesn't own), which keeps Electron's downloads
# and Wine's prefix between runs; XZ_OPT lets xz use every core. The Windows certificate's
# variables are passed through by name, so their values never appear in the command.
[private]
[linux]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    mkdir -p "$HOME/.cache/stargazing-packaging"
    docker run --rm --user "$(id -u):$(id -g)" \
        --env HOME=/home/builder --env XZ_OPT=-T0 \
        --env WIN_CSC_LINK --env WIN_CSC_KEY_PASSWORD \
        --volume "$HOME/.cache/stargazing-packaging:/home/builder" \
        --volume "$PWD:$PWD" --workdir "$PWD" \
        {{ builder_image }} node desktop/scripts/package.ts {{flags}} linux windows

[private]
[macos]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    node desktop/scripts/package.ts {{flags}} mac

[private]
[windows]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    node desktop/scripts/package.ts {{flags}} windows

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
# Android lint over the app module, debug and release (skipped, saying so, without an Android SDK, except in CI)
[private]
android-lint: (android-gradle-if-sdk "update" ":app:lintDebug" ":app:lintRelease")

# The Android app's unit tests, on the JVM (skipped, saying so, without an Android SDK, except in CI)
[private]
android-test: (android-gradle-if-sdk "update" ":app:testDebugUnitTest")

# The release APK, unsigned: app/android/app/build/outputs/apk/release/
[private]
android-apk: build (android-gradle-if-sdk "sync" ":app:assembleRelease")

# The release's APK: signed with the release key, which the four STARGAZING_ANDROID_* variables
# name, with the app path its updates come from (DOWNLOAD_APP_PATH; see
# docs/architecture/releases.md), checked with apksigner
[private]
android-signed-apk: build
    #!/usr/bin/env bash
    set -euo pipefail
    for variable in STARGAZING_ANDROID_KEYSTORE STARGAZING_ANDROID_KEYSTORE_PASSWORD STARGAZING_ANDROID_KEY_ALIAS STARGAZING_ANDROID_KEY_PASSWORD DOWNLOAD_APP_PATH; do
        if [[ -z "${!variable:-}" ]]; then echo "$variable is not set: the release's APK needs it (see docs/architecture/releases.md)" >&2; exit 1; fi
    done
    just android-gradle sync :app:assembleRelease
    build_tools="$(ls -d "{{android_home}}"/build-tools/* | sort -V | tail -n 1)"
    "$build_tools/apksigner" verify app/android/app/build/outputs/apk/release/app-release.apk

# Refuse release <version> unless it is greater than the published one
[private]
release-check version:
    node scripts/release/release.ts check {{version}}

# Make <version> every build's version (app/package.json), before building a release
[private]
release-version version:
    node scripts/release/release.ts set-version {{version}}

# Delete every release's files but the published one's, once the website lists it
[private]
release-delete-older:
    node scripts/release/release.ts delete-older

# Lay out release <version>, whose packages are in <folder>, in <target> as the bucket will hold it
[private]
release-stage version folder target:
    node scripts/release/release.ts stage {{version}} {{folder}} {{target}}

# Point the invite code (INVITE_CODE) at the downloads, and retire every other code
[private]
invite-code:
    node scripts/release/invite-code.ts

# The Android app's instrumented tests, on the connected device or emulator
[private]
android-device-test: build (android-gradle "sync" ":app:connectedDebugAndroidTest")

# Runs Gradle tasks in the Android project, after `cap update` (Capacitor's generated Gradle files)
# or `cap sync` (those, and the web build copied into the project). Capacitor refuses to run
# without a web build, so a checkout that has none builds the app first.
[private]
android-gradle capacitor *tasks:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ ! -f app/build/index.html ]]; then pnpm --dir app exec vite build; fi
    mkdir -p app/android/app/src/main/assets
    pnpm --dir app exec cap {{capacitor}} android
    cd app/android && ANDROID_HOME="{{android_home}}" ./gradlew --console=plain {{tasks}}

[private]
android-gradle-if-sdk capacitor *tasks:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ ! -d "{{android_home}}" ]]; then
        # CI always has the SDK: a missing one there is an error, never a silent skip.
        if [[ -n "${CI:-}" ]]; then echo "Android SDK not found at {{android_home}}" >&2; exit 1; fi
        echo "Android SDK not found at {{android_home}} (set ANDROID_HOME): skipping {{tasks}}"
        exit 0
    fi
    just android-gradle {{capacitor}} {{tasks}}

# Record the catalog's test fixtures from TMDB's live API (the output is committed)
[private]
record-fixtures:
    node app/scripts/record-tmdb-fixtures.ts

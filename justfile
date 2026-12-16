# Every recurring command of the project. `just` alone lists the everyday recipes; the others
# are private building blocks. See README.md.

set shell := ["bash", "-euo", "pipefail", "-c"]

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

# Type-check everything: svelte-check over the app and the website, tsc over the desktop shell, the backend, the packages and scripts
check: generate
    pnpm --dir app exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm --dir website exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
    pnpm exec tsc --project desktop/tsconfig.json
    pnpm exec tsc --project desktop/tests/tsconfig.json
    pnpm exec tsc --project backend/tsconfig.json
    pnpm exec tsc --project packages/bridge/tsconfig.json
    pnpm exec tsc --project packages/room-protocol/tsconfig.json
    pnpm exec tsc --project packages/releases/tsconfig.json
    pnpm exec tsc --project packages/stream-proxy/tsconfig.json
    pnpm exec tsc --project packages/telescope/tsconfig.json
    pnpm exec tsc --project tsconfig.json

# Run the unit tests of the app, the website, the desktop shell, the packages and the scripts, the backend's (in the Workers runtime), and the Android app's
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

# Deploy the backend Worker, then build and deploy the website, to production (CI runs it on every merge to main)
deploy: generate
    node scripts/deploy-backend.ts
    node scripts/deploy-website.ts

# Publish release <version> from its packages in <folder> to the download bucket (CI runs it from a version tag)
release version folder:
    node scripts/release/release.ts publish {{quote(version)}} {{quote(folder)}}

# Run the website's development server (local environment)
[private]
website:
    pnpm --dir website exec vite dev

# Generate what the code imports but git ignores: SvelteKit's types and tsconfig, Paraglide's messages, the backend's Workers types
[private]
generate:
    cd backend && WRANGLER_SEND_METRICS=false pnpm exec wrangler types --strict-vars=false --env-interface Env worker-configuration.d.ts > /dev/null
    pnpm --dir app exec svelte-kit sync
    node app/scripts/generate-messages.ts
    pnpm --dir website exec svelte-kit sync
    node website/scripts/generate-messages.ts

[private]
format:
    pnpm exec prettier --write --log-level warn .

# Typed linting of the whole workspace needs more than Node's default heap: about 4 GiB at its
# peak (3 GiB runs out), which the CI runner's 8 GB hold, since nothing else runs meanwhile.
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

# The production builds of the app and the website
[private]
build:
    pnpm --dir app exec vite build
    pnpm --dir website exec vite build

# The app's end-to-end build, in app/build-e2e: a production build whose stream API exchange is
# in the clear, for the suites' fake stream API (docs/architecture/tooling.md). SvelteKit's
# post-build analysis reloads the Vite configuration in a worker of its own, in the mode
# `MODE` names (production otherwise), so `MODE` repeats the mode.
[private]
build-e2e:
    MODE=e2e pnpm --dir app exec vite build --mode e2e

[private]
e2e: build-e2e
    pnpm --dir app exec playwright test
    pnpm --dir website exec playwright test

# The desktop app, unpackaged, in desktop/dist: the shell's bundles and the app's build
[private]
build-desktop: build
    node desktop/scripts/build.ts

# The desktop suite's app, in desktop/dist-e2e: the shell with the app's end-to-end build
[private]
build-desktop-e2e: build-e2e
    node desktop/scripts/build.ts --end-to-end

# The desktop suite, on a virtual display when there is no real one
[private]
e2e-desktop: build-desktop-e2e
    if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then cd desktop && pnpm exec playwright test; else cd desktop && xvfb-run --auto-servernum pnpm exec playwright test; fi

# The desktop packages this machine can make, in desktop/release, then their executables'
# processors checked (scripts/check-packages.ts), and on Linux, the x64 Linux build started
# (desktop/tests/packaged), unpacked then as its AppImage (which needs FUSE's fusermount3). `--signed` (the release) signs them with the self-signed
# certificates, and needs the app built with DOWNLOAD_APP_PATH (see
# docs/architecture/releases.md). On Linux, the Linux and Windows packages, in
# electron-builder's image (Wine for Windows, rpm), as the current user with a home of its own
# (Wine refuses a prefix it doesn't own), which keeps Electron's downloads and Wine's prefix
# between runs; XZ_OPT lets xz use every core. Signed, the Windows certificate comes from
# signing/, which the mounted checkout holds. The image is public, so it is pulled without any
# Docker login (an empty configuration): Docker Hub refuses a pull whose stored login it rejects,
# as it does for GitHub's runners at times. The current context's daemon is kept by its address,
# since the empty configuration knows only the default one.
[private]
[linux]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    mkdir -p "$HOME/.cache/stargazing-packaging" "$HOME/.cache/stargazing-docker"
    DOCKER_HOST="${DOCKER_HOST:-$(docker context inspect --format '{{ "{{" }}.Endpoints.docker.Host{{ "}}" }}')}" \
    DOCKER_CONFIG="$HOME/.cache/stargazing-docker" docker run --rm --user "$(id -u):$(id -g)" \
        --env HOME=/home/builder --env XZ_OPT=-T0 \
        --volume "$HOME/.cache/stargazing-packaging:/home/builder" \
        --volume "$PWD:$PWD" --workdir "$PWD" \
        {{ builder_image }} node desktop/scripts/package.ts {{flags}} linux windows
    node desktop/scripts/check-packages.ts linux windows
    if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then cd desktop && pnpm exec playwright test --config playwright.packaged.config.ts; else cd desktop && xvfb-run --auto-servernum pnpm exec playwright test --config playwright.packaged.config.ts; fi
    appimage="$(ls "$PWD"/desktop/release/*-linux-x86_64.AppImage)"; if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then cd desktop && STARGAZING_EXECUTABLE="$appimage" pnpm exec playwright test --config playwright.packaged.config.ts; else cd desktop && STARGAZING_EXECUTABLE="$appimage" xvfb-run --auto-servernum pnpm exec playwright test --config playwright.packaged.config.ts; fi

# The macOS release job's signing keychain, holding the certificate from signing/, trusted for
# code signing, named to the job's next steps as CSC_KEYCHAIN
[private]
[macos]
release-keychain:
    node scripts/release/macos-keychain.ts

[private]
[macos]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    node desktop/scripts/package.ts {{flags}} mac
    node desktop/scripts/check-packages.ts mac

[private]
[windows]
package-desktop *flags: build-desktop
    rm -rf desktop/release
    node desktop/scripts/package.ts {{flags}} windows
    node desktop/scripts/check-packages.ts windows

# The Windows installer in desktop/release installed, its app started (`tests/packaged/`), then
# uninstalled; CI runs it on a Windows runner on pushes to main
[private]
[windows]
windows-smoke:
    node desktop/scripts/windows-smoke.ts

# An APK on an emulated phone and Android TV, each started from its launcher
# (app/scripts/android-smoke.ts): the signed APK given, or the unsigned one of `just android-apk`
# signed for the test; CI runs it on pushes to main and in every release
[private]
android-smoke *apk:
    node app/scripts/android-smoke.ts {{apk}}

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

# Regenerate telescope's bundled anime mapping (TMDB to MyAnimeList, for Vega) from its two lists
[private]
update-anime-mapping *arguments:
    node packages/telescope/scripts/update-anime-mapping.ts {{ arguments }}

# Android lint over the app module, debug and release (skipped, saying so, without an Android SDK, except in CI)
[private]
android-lint: (android-gradle-if-sdk "update" ":app:lintDebug" ":app:lintRelease")

# The Android app's unit tests, on the JVM (skipped, saying so, without an Android SDK, except in CI)
[private]
android-test: (android-gradle-if-sdk "update" ":app:testDebugUnitTest")

# The release APK, unsigned: app/android/app/build/outputs/apk/release/
[private]
android-apk: build (android-gradle-if-sdk "sync" ":app:assembleRelease")

# The release's APK: signed with the release key from signing/, with the app path its updates
# come from (DOWNLOAD_APP_PATH; see docs/architecture/releases.md), checked with apksigner
[private]
android-signed-apk: build
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ -z "${DOWNLOAD_APP_PATH:-}" ]]; then echo "DOWNLOAD_APP_PATH is not set: the release's APK needs it (see docs/architecture/releases.md)" >&2; exit 1; fi
    node scripts/release/signing.ts android just android-gradle sync :app:assembleRelease
    build_tools="$(ls -d "{{android_home}}"/build-tools/* | sort -V | tail -n 1)"
    "$build_tools/apksigner" verify app/android/app/build/outputs/apk/release/app-release.apk

# Check signing/ holds every key, certificate and password a release signs with
[private]
release-signing-check:
    node scripts/release/signing.ts check

# Refuse release <version> unless it is greater than every version the bucket names
[private]
release-check version:
    node scripts/release/release.ts check {{quote(version)}}

# Make <version> every build's version (app/package.json), before building a release
[private]
release-version version:
    node scripts/release/release.ts set-version {{quote(version)}}

# Delete every release's files but <version>'s and <kept>'s (the versions `just release` gave as
# `kept`, comma-separated, empty before the first release), if the bucket still publishes <version>
[private]
release-delete-older version kept:
    node scripts/release/release.ts delete-older {{quote(version)}} {{quote(kept)}}

# Lay out release <version>, whose packages are in <folder>, in <target> as the bucket will hold it
[private]
release-stage version folder target:
    node scripts/release/release.ts stage {{quote(version)}} {{quote(folder)}} {{quote(target)}}

# Point the invite code (INVITE_CODE) at the downloads, and retire every other code
[private]
invite-code:
    node scripts/release/invite-code.ts

# The Android app's instrumented tests, on the connected device or emulator
[private]
android-device-test: build (android-gradle "sync" ":app:connectedDebugAndroidTest")

# Runs Gradle tasks in the Android project, after `cap update` (Capacitor's generated Gradle files)
# or `cap sync` (those, and the web build copied into the project). Capacitor refuses to run
# without a web build, so a checkout that has none builds the app first. In CI, without a Gradle
# daemon: one left running would hold its memory through the rest of `just full`, which the
# runner doesn't have to spare.
[private]
android-gradle capacitor *tasks:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ ! -f app/build/index.html ]]; then pnpm --dir app exec vite build; fi
    mkdir -p app/android/app/src/main/assets
    pnpm --dir app exec cap {{capacitor}} android
    cd app/android && ANDROID_HOME="{{android_home}}" ./gradlew --console=plain ${CI:+--no-daemon} {{tasks}}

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

# Make the end-to-end suites' fake stream media with ffmpeg (the output is committed)
[private]
test-media:
    node app/scripts/generate-test-media.ts

# Record the catalog's test fixtures from TMDB's live API (the output is committed)
[private]
record-fixtures:
    node app/scripts/record-tmdb-fixtures.ts

# Make search understanding's embedding model from Model2Vec's potion-base-4M (the output is committed)
[private]
generate-search-model:
    node app/scripts/generate-search-model.ts

# Make search understanding's TMDB keyword list from TMDB's live API (the output is committed)
[private]
generate-search-keywords:
    node app/scripts/generate-search-keywords.ts

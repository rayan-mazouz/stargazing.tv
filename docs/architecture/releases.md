# Releases and updates

How a release is made and published, how the installed apps update themselves, and how Daily
maintenance releases on its own. The rules are in `AGENTS.md` (Distribution and updates, Daily
maintenance); this page is how they are built.

## Versions

One source: `app/package.json`'s `version`, `0.0.0` on `main` (the development version, which no
release has). A release stamps its version there before building (`just release-version`, never
committed), and every build reads it: the app (SvelteKit's `version`, shown in Settings and About),
the desktop bundle (`desktop/scripts/bundle.ts`, into the `package.json` electron-builder packages)
and the Android build (`app/android/app/build.gradle`: `versionName`, and
`versionCode = major × 1,000,000 + minor × 1,000 + patch`). Each part is at most 999, so codes
order as versions do (`packages/releases/src/version.ts`).

A version is released once: the release refuses one not greater than every version the bucket
names, in `release.json` or in any feed (`packages/releases/src/published-release.ts`). A release
that failed after uploading its feeds but before its manifest has already reached the apps
through those feeds, so its version is used: running it again under the same version would ship
two different builds as one. The owner releases by pushing a tag `v<version>` on a commit of
`main`; Daily maintenance releases the day's next version (`nextReleaseVersion`), and the release
workflow tags it as soon as it is published.

A release's version reads as its date: `year.month.dayOfRelease`, the release of that day in the
last part's last digit — `26.12.130` is the first release of 13 December 2026, `26.12.131` the
second, `26.12.139` the tenth. The release refuses a version whose month isn't 1 to 12, or whose
last part isn't the day with its release digit (10 to 319). A day has ten releases; past them,
the release waits for the next day (`nextReleaseVersion` returns nothing and the plan fails).

## Resetting every installation's data

A release can make every installation start afresh: with the flag `DATA_RESET.enabled` on
(`app/src/lib/shell/data-reset.ts`), each installation's first start on that version drops its
library database (watch progress, watchlist, settings, device and backup settings) and its
`localStorage` (the theme), and shows the welcome screen; the downloads list is kept. Each
installation resets once per version, marked in `localStorage` with the version. Turn the flag on
in the commit the tag goes on, and off again in a commit right after the tag is pushed, so no
later release (Daily maintenance's included) resets again.

## The bucket: unlisted downloads

The R2 bucket `stargazing-downloads`, served at `https://download.stargazing.tv`, holds the
latest release and the one it replaced, under the **app path**: a long random folder name (`DOWNLOAD_APP_PATH`, a CI
secret, never printed or committed; `packages/releases/src/app-path.ts`). Nothing at a guessable
address lists the downloads:

```
/{app path}/
  release.json                  the release manifest (the website's download page)
  latest.yml                    electron-updater: the Windows installer
  latest-mac.yml                electron-updater: both macOS zips
  latest-linux.yml              electron-updater: the x64 .deb, .rpm and AppImage
  latest-linux-arm64.yml        electron-updater: the arm64 .deb, .rpm and AppImage
  android.json                  the Android feed
  {version}/                    a release's twelve packages, named from its version but the AppImages (this one's and the one it replaced)
/invite/{SHA-256 of the normalized invite code}.json   the invite pointer: names the app path
```

- **Installed apps** have the app path built in by the release's build (desktop: `download.json`
  in the bundle; Android: `BuildConfig.DOWNLOAD_APP_PATH`). A build without it (development, the
  tests, `just full`) has no updates.
- **The website's download page** finds it, in the visitor's browser, through the invite pointer
  of the code the visitor types: `invite/{hex SHA-256 of the code, upper case, without spaces or
dashes}.json`, holding `{ "format": "stargazing-invite", "version": 0, "appPath": "…" }`
  (`packages/releases/src/invite-pointer.ts`; see
  [the website](website.md#the-download-page-unlisted-behind-an-invite-code)). The current code
  is a CI secret, `INVITE_CODE`; `just invite-code` (workflow **Invite code**, run by hand after
  changing the secret) writes its pointer, deletes every other one and purges them from the edge
  cache, so an earlier code stops working at once. The website's build reads nothing from the
  bucket, so neither a new code nor a release needs a deploy.
- **Caching**: a Cache Rule (`scripts/download-cache-rule.ts`, kept in place by `just deploy`)
  matches every `.json` and `.yml` file of the download domain, by extension so the rule never
  names the app path: Cloudflare's edge keeps them for 2 hours (the shortest Edge TTL the free
  plan allows) and the apps for 5 minutes; each release purges its feeds, and `just invite-code`
  its pointers, so a change is seen at once. Cloudflare's cache key includes the query string,
  and electron-updater's generic provider adds a random `noCache` query to every feed request,
  which would make every check read R2: the desktop app uses our own provider instead
  (`desktop/src/main/feed-provider.ts`), the generic one without that query. Packages are stored
  `immutable`, documents `no-cache` (the rule overrides it at the edge). The release recipe,
  Daily maintenance and the download page read `release.json` (and the page, the pointer) with
  a query string of their own, so they never get a cached copy.

## Formats

- **The release manifest** (`release.json`, `packages/releases/src/release-manifest.ts`): see
  [the website](website.md#the-release-manifest).
- **The Android feed** (`android.json`, `packages/releases/src/android-feed.ts`), version 0:
  `{ format: "stargazing-android-update", version: 0, versionCode, versionName, url, size, sha256 }`,
  every field required and no other. `url` must be exactly
  `{download origin}/{app path}/{versionName}/{file}.apk`, `versionCode` the one derived from
  `versionName`, `size` at most 512 MiB. The Kotlin reader is held to the same rules by the
  shared cases of `packages/releases/android-feed-cases.json`.
- **electron-updater's feeds** (`packages/releases/src/desktop-feeds.ts`): written by the
  recipe, as JSON (which is YAML), each naming only the latest release with every file's SHA-512,
  at `{version}/{file}` relative to the feed. No block maps: differential downloads are off, since
  the previous release's are never there. A Linux feed lists its architecture's `.deb`, `.rpm`
  and AppImage: electron-updater takes the file whose extension matches the updater it runs
  (below).

## The release recipe

`.github/workflows/release.yml`, from a tag `v<version>` (the owner) or called by Daily
maintenance (with the update test). Every step is a `just` recipe:

| Job               | Runner         | What it does                                                                                                                                                      |
| ----------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check the version | Linux          | The version is `major.minor.patch`, the commit a full hash; a tag must be on `main`; every secret must be set; `just release-signing-check`; `just release-check` |
| Linux and Windows | Linux          | `just release-version`, `just package-desktop --signed` (Windows signed with osslsigncode in Wine's image, the certificate from `signing/`)                       |
| macOS             | macOS          | `just release-keychain` (a keychain of its own holding the certificate from `signing/`, trusted for code signing); `just package-desktop --signed`                |
| Android           | Linux          | `just android-signed-apk`: release key from `signing/`, checked with `apksigner`                                                                                  |
| Smoke tests       | Windows, Linux | Every release: `just windows-smoke` (the installer installed, its app started, uninstalled) and `just android-smoke` (the signed APK on an emulated phone and TV) |
| Update test       | Linux, Windows | Automatic releases only (below)                                                                                                                                   |
| Publish           | Linux          | `just release <version> <folder>`, then `just release-delete-older <version> <kept>`, one at a time (`release-publish`)                                           |
| Tag               | Linux          | Tags the commit `v<version>` once `release.json` names it (git only, the one job with write access)                                                               |

`just release` (`scripts/release/release.ts publish`) checks the version again, measures every
package (size, SHA-256, SHA-512), writes the manifest and the feeds (`release-files.ts`), then
uploads in the order that keeps the bucket consistent: the new version's files, then the feeds
and `release.json` last (no document ever names a file that isn't there yet). Once `release.json` is uploaded the release is published: the script says so in the
step's output (`published=<version>`), which the workflow passes on as its own `published`
output, and the Tag job tags it even if a later step fails, so Daily maintenance always finds
what was shipped. It then purges the documents and the version's files from the edge cache (a
failed release may have left other files under the same keys). The download page lists the new
release from then on, with no deploy.

`release-delete-older <version> <kept>`, a step of the same job (so in the `release-publish`
group: no other release runs meanwhile), deletes every version folder but `<version>` and the
versions in `<kept>` (`scripts/release/kept-releases.ts`). `kept` is what the publish step read
before uploading anything and gave in its output (`kept=<versions>`, passed on through `env:`):
the release it replaced (the version `release.json` named then, which the download page listed
until now) and every version a feed named then (a release that failed after its feeds reached
the apps has apps downloading its files). They stay until the next release: a download page
opened before the release, or an update already under way, may still fetch their files. Which
folders to keep is never guessed from the folders the bucket holds (a failed release can leave a
higher one below this release). The releases before them, and anything a failed release left,
are deleted. If `release.json` no longer names `<version>` (a later release replaced it), it
deletes nothing: that release cleans up after itself. A failure before `release.json` is
uploaded leaves the published release as it was; the release then runs again under the same
version only if no feed reached the apps with it.

The workflow pastes no value from an input or another job into a script: each reaches its step
through `env:`, the version is checked as `major.minor.patch` and the commit as a full hash
before any use, and the `just` recipes quote their arguments.

Uploads, listings and deletions use Cloudflare's API directly (`scripts/release/bucket.ts`), not
`wrangler r2 object`, whose log would print the keys, and so the app path. That API's Upload
Object endpoint takes at most 300 MB in one request and has no multipart upload, so a file larger
than one part (64 MiB: every package but the smallest) goes through R2's S3-compatible API and its
multipart upload instead (`scripts/release/multipart-upload.ts`): parts of one size sent one
after the other, read from the file as they go, then the upload completed with their ETags; any
failure aborts it, so R2 keeps no stray parts. Its requests are signed (AWS Signature Version 4)
by `aws4fetch`, with credentials derived from the same token as Cloudflare documents (the access
key id is the token's id, read from Cloudflare's verify endpoint; the secret the SHA-256 of its
value, in hex), so there is no new secret; neither is ever printed.

No release script prints the app path: none logs an address holding it, and an error a script
doesn't catch (a network failure quoting its address, a refusal from Cloudflare) is printed with
the app path masked, its stack left out (`scripts/release/masked-errors.ts`). GitHub also masks
the secret's exact value in the logs of the jobs it is given to.

## Keys and certificates

The Android release key, the Windows and macOS certificates and their passwords are committed in
`signing/` of this private repository, by the owner's decision: anyone with read access to the
repository can sign builds as stargazing.tv. The release reads them from the checkout
(`signing/README.md`) and masks every password in its logs (`::add-mask::`) before any tool
gets it; none is ever printed. Losing the Android key means every Android user must uninstall
and reinstall; losing the macOS certificate breaks macOS updates (Squirrel.Mac requires every
version signed with the same certificate). The passwords are in `signing/passwords.json`
(`packages/releases/src/signing.ts`: format `stargazing-signing`, version 0, the keystore's and
key's passwords and alias, and each certificate's file and password).

**Android release key** (a keystore with one key; its SHA-256 fingerprint is in
`assetlinks.json`):

```sh
keytool -genkeypair -v -keystore signing/stargazing-release.keystore -alias stargazing \
  -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=stargazing.tv"
keytool -list -v -keystore signing/stargazing-release.keystore -alias stargazing   # SHA-256 fingerprint
```

**Windows code signing certificate** (self-signed; Windows doesn't trust it, so updates are
checked by checksum, `verifyUpdateCodeSignature: false`):

```sh
openssl req -x509 -newkey rsa:4096 -sha256 -days 36500 -nodes -keyout windows.key -out windows.crt \
  -subj "/CN=stargazing.tv" -addext "extendedKeyUsage=codeSigning" -addext "keyUsage=critical,digitalSignature"
openssl pkcs12 -export -inkey windows.key -in windows.crt -out signing/windows.p12 -passout pass:<password>
```

**macOS code signing certificate** (self-signed, common name `stargazing.tv`, which
`desktop/electron-builder.config.ts` names; exported with the legacy algorithms macOS's
`security import` reads):

```sh
openssl req -x509 -newkey rsa:4096 -sha256 -days 36500 -nodes -keyout macos.key -out macos.crt \
  -subj "/CN=stargazing.tv" -addext "extendedKeyUsage=critical,codeSigning" \
  -addext "keyUsage=critical,digitalSignature" -addext "basicConstraints=critical,CA:FALSE"
openssl pkcs12 -export -legacy -inkey macos.key -in macos.crt -out signing/macos.p12 -passout pass:<password>
```

The `.p12` files hold each certificate and its key, so `.key` and `.crt` files aren't kept.
Each password goes into `signing/passwords.json`.

**The app path and the invite code**:

```sh
gh secret set DOWNLOAD_APP_PATH --body "$(openssl rand -hex 32)"   # once: installed apps keep it
gh secret set INVITE_CODE                   # 8 to 64 letters and digits; then run the Invite code workflow
```

The app path is set once: installed apps look for updates there, so changing it strands every
installed app on its version. The invite code can change at any time.

**The Cloudflare API token** (`CLOUDFLARE_API_TOKEN`, see the README's setup) needs, for
releases, Account › Workers R2 Storage › Edit (uploads, listings, deletions) and Zone › Cache
Purge on `stargazing.tv` (the feeds' purge), besides what the deploy needs.

The release workflow's first job checks these secrets are set, naming those missing, and that
`signing/` holds every key, certificate and password (`just release-signing-check`), before
anything is built; `package.ts --signed` and `just android-signed-apk` check their own.

## Updates in the apps

The app decides when (`app/src/lib/updates/`): a check at start and every 6 hours while open,
each interval counted from the end of the previous check (`update-schedule.ts`). With "Install
updates automatically" on (default; a setting of the library, so it is backed up), a newer
release is downloaded in the background and installed; off, the update banner only announces it
and the user starts it. On Android, whose installation stops the app, a downloaded release waits
until installing interrupts nothing: the root layout says so (`install-gate.ts`: never while a
watch-together room is open or being created or joined, whose participant the installation
would drop; in front, only while no video is open, the player idle or failed; a paused video
allows it only once the app is in the background), and the state looks again every 15 seconds
(`INSTALL_RETRY_MS`), in front or in the background, then installs. Android's confirmation, where it asks for one, comes at that same
moment. The banner (under the header, a live region) shows a release waiting for the user, a
download the user started, "Restart now" (desktop), a release waiting for the player to close and
any room to be left, an installation in progress or waiting for Android's confirmation (Android),
or a failure with "Try again". Settings show the version, the setting, "Check for updates" and
where the update stands. Outside the shells, or in a build without the app path,
there are no updates and Settings say so.

The shells do each step, and every answer is validated where it enters the app
(`app/src/lib/platform/desktop-bridge.ts`, `android-updates.ts`):

- **Desktop** (`desktop/src/main/updates.ts`, `updater-engine.ts`): electron-updater with our
  feed provider at `{origin}/{app path}` (`feed-provider.ts`: the generic provider without its
  `noCache` query, so the edge cache answers; its messages are logged with the app path masked),
  `autoDownload` off, installed when the app quits
  (`autoInstallOnAppQuit`) or with "Restart now" (`quitAndInstall`, silent, then relaunched). The
  feed is judged before anything is downloaded: its version must be greater than the running one,
  and every file it names in that version's folder under the app path, or the whole feed is
  refused. electron-updater checks the download's SHA-512. On Linux it picks its updater from the
  package the app runs from (`resources/package-type`, which only the `.deb` and `.rpm` hold): the
  `.deb` and `.rpm` updates install through the system's administrator prompt; an AppImage
  (`APPIMAGE` set by its runtime; without it, the updater stays inactive) is replaced in its
  folder by the new release's under the same name, with no prompt, which needs that folder to be
  writable. The AppImages' names have no version (`stargazing-linux-x86_64.AppImage`), so the
  updater keeps the file's name and the user's shortcuts to it keep working (a name with a
  version would be replaced by the new release's file name). "Restart now" starts the new AppImage once the
  app has exited (`app.relaunch`), since electron-updater would start it while the app, which may
  hold its close up to 10 s, still runs, and the new one would give way to it.
  IPC: `packages/bridge/src/updates.ts`.
- **Android** (`app/android/.../updates/`): the plugin reads `android.json` natively (no
  redirects, at most 64 KiB; a 404 means nothing is released), judges it (`AndroidFeed.kt`),
  downloads the APK into the app's cache through a partial file, keeping it only at exactly the
  feed's size and SHA-256 (`ApkFile.kt`), checks it again, and hands it to `PackageInstaller`
  with `USER_ACTION_NOT_REQUIRED` on Android 12 and later, which installs silently when this app
  installed the running version, and asks the user otherwise. `InstallStatusReceiver` (not
  exported) hands Android's confirmation to the plugin, which shows it from the activity once the
  activity is resumed (at once if it is, otherwise when the app is next in front: since Android 10
  a receiver or an app in the background may not start an activity, and Android would drop it
  silently), and tells the page it waits (`updateConfirmationWaiting`); a failed or declined
  installation is reported too (`updateInstallFailed`). A step that fails unexpectedly (a storage
  error while checking the APK again, an installer refusing the session) resolves as failed and
  never crashes the app. Android refuses an APK not signed with the installed app's key.

## Daily maintenance's releases

In `.github/workflows/maintenance.yml`, once a release is published (before the owner's first,
the plan says `notStarted` and nothing is released). `scripts/maintenance/plan-release.ts` lists
the commits of `main` no release has shipped (`git cherry v<published> origin/main`, which also
recognizes a refresh a hotfix already shipped) and `release-plan.ts` decides:

- **Every day, the hotfix**: unshipped `BUILD: refresh crush.wasm` and
  `BUILD: refresh the anime mapping` commits are cherry-picked onto
  the published release's tag, tested (`just check-providers`, the live check, and
  `just full-without-audit`), pushed as `hotfix/<version>` exactly as tested, and released (the
  release workflow tags `v<version>`); the branch is then deleted whatever the release's outcome,
  so no run leaves one behind. A refresh that reached `main` but failed to ship is shipped by the
  next day's run. A refresh applies only when the published release holds its file as the refresh
  found it (`planHotfix` compares the blobs, refresh after refresh): one whose file a milestone
  not released yet brought or changed waits for the next release of `main`, and the others ship
  without it. The run then fails, after its plan, naming the refresh left out, so the owner hears
  of it, every day until a release of `main` ships it.
- **Every week, main**: released when every unshipped commit is maintenance's own or a `FIX:`
  inside `packages/telescope/`; otherwise the run notes what waits for the owner. The commit
  passes `just full-without-audit` first, then is released (and tagged by the release workflow).

Versions only increase: each is the highest version the bucket names plus a patch, and the recipe
refuses anything not greater. A release is tagged as soon as `release.json` names it, so the next
plan always finds the published release's tag; a release that failed before that is retried
(under a new version if its feeds reached the apps). Should the Tag job itself fail, the next plan
stops and says so: run that job again.
The website is deployed only by CI, from the tip of `main`; a release doesn't deploy it.

## The update test

Before every automatic release, on fresh x64 runners (`scripts/release/update-test.ts`): the new
release is laid out as the bucket will hold it (`just release-stage`) and served over HTTPS from
the runner itself, at `download.stargazing.tv` (pointed at the runner by its hosts file, with a
certificate from a throwaway authority the runner trusts: NSS's database on Linux, the machine's
Root store on Windows). The published builds are downloaded from the real bucket (on Linux, the
`.deb` and the AppImage, tested one after the other; on Windows, the installer); each is
installed (the AppImage: made executable in a folder of its own), then started: it checks at
start, finds the new release, downloads and verifies it; the test quits it as a user does
(SIGTERM, `taskkill`), which installs the update, and waits for the installed version
(`dpkg-query`, the AppImage's bytes against the new release's, the executable's product version)
to be the new one. The release builds are
tested unchanged: nothing in them knows about the test.

**Android's update isn't tested automatically** (the owner's decision): automatic releases test
the desktop updates, on x64 Linux and Windows, only. Automating it would need an emulator in CI
with the same hosts entry and a system-trusted certificate (a `-writable-system` image), and,
since an APK installed by `adb` isn't installed by the app, a tap on Android's confirmation. The
owner checks it by hand on each release they start, once it is published: on a phone or a TV
running the previous release, start the app, let it update (accepting Android's confirmation if
it asks), and check Settings shows the new version.

The update test runs only for automatic releases: a release the owner starts skips it (the owner
checks the apps by hand). A release the owner starts with a tag first checks that a CI run on
`main` passed on that very commit (its push's), so it ships a tree that passed `just full`;
until one has, the release stops, to be re-run once it has. Maintenance's pushes start no CI
run: to release one of its commits by hand, start CI on `main` first (`gh workflow run ci.yml
--ref main`). Maintenance's release jobs grant it `actions: read` for that check. Every release, the owner's included, smoke-tests its own packages
first ([Tooling](tooling.md#end-to-end-tests)): the x64 Linux build as it is packaged and as its
AppImage, the Windows installer and the APK in jobs of their own; publishing waits for them.

## Not yet

- **The first release** is the owner's: set every secret above, run the Invite code workflow,
  then push the tag.

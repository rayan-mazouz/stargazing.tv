# @stargazing/releases

The formats and rules of a release, shared by the release recipe (`scripts/release/`), Daily
maintenance (`scripts/maintenance/`), the website, the desktop shell and the app. See
[Releases and updates](../../docs/architecture/releases.md).

| File                       | What it holds                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/version.ts`           | Versions (`major.minor.patch`, each part ≤ 999), their order, Android's version code, next patch |
| `src/app-path.ts`          | The app path: the secret folder of the bucket every release file is in                           |
| `src/invite-pointer.ts`    | Invite pointers: the code's normalization, the pointer's key and format                          |
| `src/release-manifest.ts`  | The release manifest, `release.json`: format, version 0, validation                              |
| `src/published-release.ts` | Reading the published release's manifest (404: none yet)                                         |
| `src/android-feed.ts`      | The Android feed, `android.json`: writing and validation                                         |
| `src/desktop-feeds.ts`     | electron-updater's feeds                                                                         |
| `android-feed-cases.json`  | Feeds and what the app must make of each: the Android plugin's Kotlin is held to them too        |

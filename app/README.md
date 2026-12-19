# app

The stargazing.tv app: SvelteKit 3 as a single-page app (`adapter-static`, rendered in the
browser only), styled with Tailwind 4 and `horizon-design`, with its text in Paraglide's message
catalog. The build is bundled into the desktop and Android apps; it is never served from the
network (the website at `stargazing.tv` is a separate project, `website/`).

## Layout

| Path                                               | What it holds                                                                                                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes/`                                      | SvelteKit routes, thin: they compose the modules below                                                                                                            |
| `src/lib/configuration/`                           | The public configuration's validation, and the content security policy built from it                                                                              |
| `src/lib/catalog/`                                 | The TMDB client and its rules ([docs](../docs/architecture/catalog.md))                                                                                           |
| `src/lib/result.ts`                                | The `Result` type every module with expected failures returns                                                                                                     |
| `src/lib/clock.ts`                                 | The one source of the current time, injected so tests can fix it                                                                                                  |
| `src/lib/shell/`                                   | The frame, the error page, the services and per-navigation signal, the stylesheet, the screen border                                                              |
| `src/lib/platform/`                                | The app's side of the shells: Android's Back, invite links, the trailer clean-up, downloads' files, the backup folder                                             |
| `src/lib/library/`                                 | On-device data in IndexedDB: settings, watch progress, the watchlist; `backup/`: backups ([docs](../docs/architecture/backups.md))                                |
| `src/lib/downloads/`                               | Downloads: the engine in its worker, the list and its queue ([docs](../docs/architecture/downloads.md))                                                           |
| `src/lib/effects/`                                 | Visual effects: full or reduced, and the frame-rate watch                                                                                                         |
| `src/lib/colour-themes/`                           | Colour themes: the palettes over `horizon-design`'s colours, their contrast check, the setting ([docs](../docs/architecture/shell.md))                            |
| `src/lib/input/`                                   | Actions from every input, controllers, spatial navigation ([docs](../docs/architecture/input.md))                                                                 |
| `src/lib/title/`                                   | Title cards, rows, grids, previews, the title page, seasons and episodes                                                                                          |
| `src/lib/search/`                                  | Search: the query's understanding on the device (rules, concepts, the embedding model) and the interleaved results ([docs](../docs/architecture/search.md))       |
| `src/lib/recommendations/`                         | The home page's recommendations, made on the device from the library ([docs](../docs/architecture/recommendations.md))                                            |
| `src/lib/home/`, `browse/`, `person/`, `settings/` | Each page's own parts                                                                                                                                             |
| `src/lib/trailers/`                                | The trailer dialog and its YouTube player                                                                                                                         |
| `src/lib/backend/`                                 | The typed client of the backend's routes (creating rooms, socket addresses)                                                                                       |
| `src/lib/together/`                                | Watch together: the room socket, the clock, playback sync, the room's interface ([docs](../docs/architecture/watch-together.md))                                  |
| `src/lib/i18n/`                                    | The app's languages and the one in use, and dates, runtimes and numbers formatted with `Intl`                                                                     |
| `src/params.ts`                                    | The route parameter matchers                                                                                                                                      |
| `src/lib/i18n/messages/`                           | Paraglide's compiled messages (generated at build time, not committed)                                                                                            |
| `src/env.ts`                                       | The environment variables SvelteKit exposes through `$app/env/public`                                                                                             |
| `src/app.html`                                     | The page template                                                                                                                                                 |
| `messages/en.json`, `messages/fr.json`             | The message catalogs: every string of the interface, in English and in French                                                                                     |
| `project.inlang/`                                  | Paraglide's project settings (its plugin is loaded from `node_modules`, never a CDN)                                                                              |
| `static/`                                          | Files served as they are: the pre-paint theme script, and the search's model and keyword list (`search/`)                                                         |
| `scripts/`                                         | The artwork generators, the messages' compiler, the budget checks, the TMDB recorder, search's model and keyword generators, the test media, the APK's smoke test |
| `android/`                                         | The Android app's native project (see `docs/architecture/android.md`)                                                                                             |
| `capacitor.config.ts`                              | Capacitor's configuration of the Android app                                                                                                                      |
| `tests/`                                           | The end-to-end suite (Playwright) and its fakes of TMDB, telescope's services and the stream hosts                                                                |
| `.env`, `.env.production`                          | The public configuration of each environment                                                                                                                      |
| `i18n.config.ts`                                   | Paraglide's compiler options, shared by the build and `just generate`                                                                                             |

Modules are imported through the `#lib/*` alias (`package.json`, `imports`).

## Running and testing

From the repository's root: `just dev` runs the app in the desktop shell on Vite's dev server
(<http://localhost:5173>); `just test` runs the unit tests (`*.test.ts`, in Node); `just full`
also builds for production and for the end-to-end suite, runs it (`tests/*.e2e.ts`, against fakes
of every outside service; see [Tooling](../docs/architecture/tooling.md#end-to-end-tests)) and
the budgets.

## Writing text

Every string of the interface is a message in `messages/en.json`, with its French version in
`messages/fr.json` (the same keys and parameters, which a unit test checks), used as
`m.message_name()` from `#lib/i18n/messages/messages.js`. Keys are full words in snake case.
The interface ships in English and French, by the "App language" setting, and dates, runtimes
and numbers are formatted with `Intl` in that language (see
[the shell](../docs/architecture/shell.md#text)).

## Artwork

The icon, rendered from `horizon-design`'s font and colour tokens by
`scripts/generate-artwork.ts` (`just artwork`), is the website's favicon
(`website/static/favicon.png`): the app, inside its shells, has no browser tab. The same script
renders the Android launcher icon, TV banner and colours (`scripts/android-artwork.ts`) and the
desktop app's icons (`scripts/desktop-icons.ts`). The output is committed.

## The Android app

`just android` builds the app, copies it into `android/` (`cap sync`) and installs a debug APK on
the connected device or emulator. The native project, the stream proxy and the Back button are
described in `docs/architecture/android.md`.

## TMDB fixtures

The catalog's tests read real TMDB responses recorded in `src/lib/catalog/fixtures/recorded/`
and never call TMDB. `scripts/record-tmdb-fixtures.ts` (`just record-fixtures`) records them
again from the live API with the key in `.env`; the output is committed, and the tests' expected
values are updated by hand with it. See [the catalog](../docs/architecture/catalog.md).

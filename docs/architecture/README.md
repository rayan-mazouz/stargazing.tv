# Architecture

One page per area of the project: how it works, the decisions taken, and why. Each page changes
in the same commit as the code it describes.

| Page                                               | Area                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------- |
| [Configuration and environments](configuration.md) | The public configuration, the environments, build-time validation         |
| [The catalog: TMDB](catalog.md)                    | The TMDB client: requests, cache, schemas, the rules, lists               |
| [Search](search.md)                                | How a query is read on the device, the results interleaved, the model     |
| [Security](security.md)                            | The content security policies, response headers, conventions enforced     |
| [The app shell](shell.md)                          | The frame, error pages, themes, text and artwork                          |
| [Input, focus and the TV layout](input.md)         | Actions, controllers, spatial navigation, the screen border               |
| [Performance](performance.md)                      | The budgets, how they are measured, the browser target                    |
| [Tooling and CI](tooling.md)                       | Lint, type checks, tests, convention checks, CI and the deploy            |
| [The website](website.md)                          | The static website: pages, languages, the release manifest, invites       |
| [The Android app](android.md)                      | Capacitor, the stream proxy, navigation, Back, the WebView check          |
| [The desktop app](desktop.md)                      | Electron, the `app` scheme, the stream proxy, security, deep links        |
| [The stream proxy's rules](stream-proxy.md)        | The rules both proxies share, and how each is held to them                |
| [Streams and the player](player.md)                | Stream lookup and choice, the playback engine, the player and its page    |
| [The library](library.md)                          | Watch progress, the watchlist, continue watching, storage, the merge      |
| [Recommendations](recommendations.md)              | The home page's recommendations: sources, tastes, scoring, what TMDB sees |
| [Downloads](downloads.md)                          | The engine in its worker, muxing, resuming, the shells' writers           |
| [Backups](backups.md)                              | Backup files, the folder on each shell, rotation, schedule, restore       |
| [Releases and updates](releases.md)                | Versions, the bucket, the release recipe, signing, updates, maintenance   |
| [The backend](backend.md)                          | The Worker, the Room Durable Object, limits, the free plan's budget       |
| [Watch together](watch-together.md)                | The room protocol, joining, the clock, playback sync, local pauses        |

The overall picture (the app in its desktop and Android shells, TMDB, telescope and the stream
proxy, the player, the website and the backend Worker) is in `AGENTS.md`, Architecture.

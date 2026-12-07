# Architecture

One page per area of the project: how it works, the decisions taken, and why. Each page changes
in the same commit as the code it describes.

| Page                                               | Area                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| [Configuration and environments](configuration.md) | The public configuration, the environments, build-time validation   |
| [Security](security.md)                            | The content security policy, response headers, conventions enforced |
| [The app shell](shell.md)                          | The frame, error pages, themes, text and artwork                    |
| [Performance](performance.md)                      | The budgets, how they are measured, the browser target              |
| [Tooling and CI](tooling.md)                       | Lint, type checks, tests, convention checks, CI and the deploy      |

The overall picture (the app in its desktop and Android shells, TMDB, telescope and the stream
proxy, the player, the website, the backend Worker and TURN) is in `AGENTS.md`, Architecture.
Pages for the shells, the website, the catalog, streams, the player, the library, backups,
input, distribution, the backend and watch together come with the milestones that build them.

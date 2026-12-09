# Configuration and environments

## What is configured

The origins of our own services and TMDB's API key are fixed at build time, per environment.
They are public: every value ends up in the app's JavaScript, so none is ever a secret.

| Variable                | Production                         | Local                              | Used for                                   |
| ----------------------- | ---------------------------------- | ---------------------------------- | ------------------------------------------ |
| `PUBLIC_WEBSITE_ORIGIN` | `https://stargazing.tv`            | `http://localhost:5174`            | Invite links                               |
| `PUBLIC_BACKEND_ORIGIN` | `https://api.stargazing.tv`        | `http://localhost:8787`            | Watch-together rooms (the backend Worker)  |
| `PUBLIC_TMDB_API_KEY`   | `40548fec846a240b4f0b71fdaa210a20` | `40548fec846a240b4f0b71fdaa210a20` | Every request of the [catalog](catalog.md) |

TMDB's API key is public by the owner's decision: it identifies the app to TMDB, not a user, and
an app that calls TMDB directly can't hide it. It is the same key in both environments (tests
never call TMDB). Its schema accepts a version 3 API key only (32 lower-case hexadecimal
characters), never a read access token.

TMDB's origins (`https://api.themoviedb.org` and `https://image.tmdb.org`) aren't configurable:
they are constants in `app/src/lib/catalog/tmdb-origins.ts`.

## Where the values live

- `app/.env` holds the local values. Vite loads it in every mode, so `just dev`, the unit tests
  and the end-to-end suite all use the local environment.
- `app/.env.production` overrides them for production builds (`vite build`, mode `production`).

There is no staging environment: production deploys from CI on every merge to `main`, after
`just full` passes.

## Validation, once, in one place

`app/src/lib/configuration/public-configuration.ts` holds the schemas: TMDB's API key, and an
origin, which is a bare origin (scheme, host, optional port; no path, not even a trailing slash),
over HTTPS, or over plain HTTP on `localhost` or `127.0.0.1` for the local environment. The host
must be a dotted name or `localhost`, the shapes a content security policy can name.

The same schemas validate every variable in `app/src/env.ts`; `PublicConfiguration` holds only
the values the content security policy is built from (today, the backend's origin).
`PUBLIC_WEBSITE_ORIGIN` is for invite links (watch together, M10); the deploy reads the
website's own configuration (below). `PUBLIC_DOWNLOAD_ORIGIN` is the only origin an update may come from
(`downloadOriginSchema`: HTTPS in every environment). The page never calls it, so the content
security policy doesn't name it: the shells fetch updates natively, and each keeps its own copy of
the origin, which their tests hold to the production value here. The app path under it, a secret,
is built into the release's shells only ([Releases and updates](releases.md)).

The schema is used twice:

1. `app/src/env.ts` declares the variables to SvelteKit (`defineEnvVars`), public and static, so
   they are inlined at build time and read from `$app/env/public`. SvelteKit validates each with
   the schema and refuses to build or start with a bad one.
2. `app/vite.config.ts` reads the same variables with Vite's `loadEnv` and
   `parsePublicConfiguration`, and builds the content security policy from them (see
   [Security](security.md)). The origins the app talks to and the origins the policy allows
   therefore come from the same values and can't drift.

The local website origin is the website's development server (`just website`), so invite links
made by a local app open the local website.

## The website's configuration

The website (`website/`) has its own, in `website/.env` and `website/.env.production`, validated
the same way by `website/src/env.ts` (schemas in
`website/src/lib/configuration/website-configuration.ts`):

| Variable                 | Production                       | Local                   | Used for                                                                                                                                                           |
| ------------------------ | -------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PUBLIC_WEBSITE_ORIGIN`  | `https://stargazing.tv`          | `http://localhost:5174` | Canonical and alternate-language links, the deploy's custom domain                                                                                                 |
| `PUBLIC_DOWNLOAD_ORIGIN` | `https://download.stargazing.tv` | the same                | The R2 bucket of the latest release: the invite pointers and the manifest the download page reads, download links, the policy's `connect-src`, the bucket's domain |

The download origin must be a bare `https:` origin in every environment, with a dotted host (the
content security policy names it). The app path under it and the invite code are not
configuration: the download page finds the app path from the code the visitor types (see
[The website](website.md#the-download-page-unlisted-behind-an-invite-code)), so the website's build
needs neither.

## Decisions

- **SvelteKit 3's explicit environment variables** (`src/env.ts`, `$app/env/public`) instead of
  the deprecated `$env/static/public`: they are validated by schema, documented in the code, and
  static ones are inlined like before.
- **Plain HTTP only on loopback**, so a production build can never point at an insecure origin.

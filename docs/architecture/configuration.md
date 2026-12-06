# Configuration and environments

## What is configured

The app talks to a few origins, fixed at build time. They are public: every value ends up in the
app's JavaScript, so none is ever a secret.

| Variable                  | Production                   | Local                   | Used for                                  |
| ------------------------- | ---------------------------- | ----------------------- | ----------------------------------------- |
| `PUBLIC_WEBSITE_ORIGIN`   | `https://stargazing.tv`      | `http://localhost:5173` | Invite links, the Android update feed     |
| `PUBLIC_STREAMX_API_BASE` | `https://api.streamx.qzz.io` | the same                | Every title, person and image             |
| `PUBLIC_BACKEND_ORIGIN`   | `https://api.stargazing.tv`  | `http://localhost:8787` | Watch-together rooms (the backend Worker) |

The player's origin, `https://cinesrc.st`, isn't configurable: it is a constant in
`app/src/lib/player/origin.ts`.

## Where the values live

- `app/.env` holds the local values. Vite loads it in every mode, so `just dev`, the unit tests
  and the end-to-end suite all use the local environment.
- `app/.env.production` overrides them for production builds (`vite build`, mode `production`).

There is no staging environment: production deploys from CI on every merge to `main`, after
`just full` passes.

## Validation, once, in one place

`app/src/lib/configuration/public-configuration.ts` holds the schema of an origin: a bare origin
(scheme, host, optional port; no path, not even a trailing slash), over HTTPS, or over plain HTTP
on `localhost` or `127.0.0.1` for the local environment. The host must be a dotted name or
`localhost`, the shapes a content security policy can name.

The same schema is used twice:

1. `app/src/env.ts` declares the variables to SvelteKit (`defineEnvVars`), public and static, so
   they are inlined at build time and read from `$app/env/public`. SvelteKit validates each with
   the schema and refuses to build or start with a bad one.
2. `app/vite.config.ts` reads the same variables with Vite's `loadEnv` and
   `parsePublicConfiguration`, and builds the content security policy from them (see
   [Security](security.md)). The origins the app talks to and the origins the policy allows
   therefore come from the same values and can't drift.

## Decisions

- **SvelteKit 3's explicit environment variables** (`src/env.ts`, `$app/env/public`) instead of
  the deprecated `$env/static/public`: they are validated by schema, documented in the code, and
  static ones are inlined like before.
- **Plain HTTP only on loopback**, so a production build can never point at an insecure origin.

# Security

This page covers the parts in place so far: the content security policy, the response headers,
and the conventions the tooling enforces. The rules themselves are in `AGENTS.md`, Security.

## Content security policy

Every page carries a policy as a `<meta http-equiv="content-security-policy">` tag, written by
SvelteKit from the `csp` option of its Vite plugin, in hash mode: SvelteKit adds the SHA-256 of
each inline script it generates (the one that starts the app) to `script-src`. The directives
come from `contentSecurityPolicyDirectives` in
`app/src/lib/configuration/content-security-policy.ts`, built from the public configuration and
the player's origin. In production:

| Directive                               | Value                                                                                                                   | Why                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `default-src`                           | `'none'`                                                                                                                | Everything not listed is refused                                    |
| `script-src`                            | `'self'` and SvelteKit's hashes                                                                                         | Our bundles only; never `'unsafe-inline'` or `'unsafe-eval'`        |
| `style-src`                             | `'self'`                                                                                                                | Our stylesheet only                                                 |
| `style-src-attr`                        | `'unsafe-hashes'` and one hash                                                                                          | See below                                                           |
| `connect-src`                           | `'self'`, `https://stargazing.tv`, `https://api.streamx.qzz.io`, `https://api.stargazing.tv`, `wss://api.stargazing.tv` | The website (update feed), streamx-api, the backend and its sockets |
| `img-src`                               | `'self'`, `https://api.streamx.qzz.io`                                                                                  | Our assets and the API's artwork                                    |
| `font-src`                              | `'self'`                                                                                                                | `horizon-design`'s fonts, bundled with the app                      |
| `frame-src`                             | `https://cinesrc.st`                                                                                                    | The player iframe, nothing else                                     |
| `worker-src`, `manifest-src`            | `'self'`                                                                                                                | The service worker and the web manifest                             |
| `object-src`, `base-uri`, `form-action` | `'none'`                                                                                                                | No plugins, no `<base>`, no form submissions                        |
| `upgrade-insecure-requests`             |                                                                                                                         | Any `http:` request is upgraded                                     |

**The one inline style attribute.** Styles Svelte applies at run time go through the CSSOM
(`element.style.cssText`), which a policy doesn't restrict. A `style` attribute written in a
component's markup, though, is parsed with the HTML and blocked without `'unsafe-inline'`. The
app has exactly one: SvelteKit's route announcer (`#svelte-announcer`), the live region that
reads each new page's title to screen readers, hidden visually by its style attribute.
`style-src-attr 'unsafe-hashes' 'sha256-…'` allows that exact attribute and nothing else
(`ROUTE_ANNOUNCER_STYLE_HASH`). Our own components never use a `style` attribute: values reach
CSS through `style:--name={value}`, which Svelte applies through the CSSOM.

**The pre-paint theme script** (`app/static/theme.js`) is a file, loaded with
`<script src>`, so `script-src 'self'` covers it with no hash or exception.

**Order in `<head>`.** A policy in a `<meta>` tag applies only to what comes after it, so
`app/src/app.html` puts `%sveltekit.head%` (where SvelteKit writes the policy, first) before
any resource: the favicon and the theme script come after it. The end-to-end suite checks the
policy comes before every script, link and style in `<head>`.

**Tests.** `content-security-policy.test.ts` checks the directives for both environments.
`tests/content-security-policy.e2e.ts` reads the built `index.html` and checks the policy is
there, once, and exactly as above. Every end-to-end test fails on any policy violation the
browser reports (`tests/page-health.ts`), so a SvelteKit update that changes the announcer's
style, or any new inline script or style, is caught.

## Response headers

Cloudflare Pages adds the headers in `app/static/_headers` to every response:

- `Content-Security-Policy: frame-ancestors 'none'`: no site may frame the app (this directive is
  ignored in a `<meta>` policy, so it is sent as a header; the two policies apply together).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Cross-Origin-Opener-Policy: same-origin`.
- `Permissions-Policy`: every powerful feature denied (camera, microphone, geolocation, payment,
  USB, serial, HID, Bluetooth, sensors, …). Only what the player needs to play video (autoplay,
  encrypted media, fullscreen, picture-in-picture) is allowed, to our page and the player's
  origin only, and the screen wake lock to our page.
- `Cache-Control: public, max-age=31536000, immutable` for `/_app/immutable/*`, the build's
  content-hashed files.

`app/src/lib/configuration/response-headers.test.ts` checks them.

## Conventions the tooling enforces

`just lint` refuses: type assertions other than `as const` and non-null assertions; `enum` and
`namespace`; `eval`, `new Function` and string-to-code calls; writing `innerHTML`, `outerHTML` or
`insertAdjacentHTML`; `{@html}`; `KeyboardEvent.keyCode`, `which` and `charCode`;
`Math.random`; `console` outside a logging module; the deprecated `$app/stores`,
`$app/environment` and `$env/*` modules; hardcoded colours
(`scripts/check-colour-literals.ts`); and ESLint suppressions without a rule and a reason
(`scripts/check-suppressions.ts`). `pnpm audit` runs in `just lint`, in CI and every day.

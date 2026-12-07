# The app shell

## Single-page app

The root layout (`app/src/routes/+layout.ts`) turns server rendering and prerendering off:
SvelteKit renders everything in the browser, and `adapter-static` writes one `index.html`
(the fallback), which the shells serve for every path that isn't a file. `load`
functions run in the browser only.

## Frame

`app/src/lib/shell/AppFrame.svelte` wraps every page:

- A "Skip to content" link (`horizon-design`'s `SkipNav`), first in the tab order, that moves
  focus to `<main id="content">`.
- The header: the wordmark, linking home, and the main navigation, whose current
  entry carries `aria-current="page"`. Links use `horizon-design`'s button styles (ghost, large),
  which carry its focus ring on `:focus-visible` only. Each target is at least 48 px tall.
- `<meta name="theme-color">`, kept in step with the theme in effect.

Errors render `app/src/lib/shell/ErrorPage.svelte`: "Page not found" for a 404 (an unknown path;
later, an invalid id), a generic message otherwise, both with a way back home. SvelteKit's own
error message is never shown.

## Themes

`horizon-design` provides a dark and a light theme, and a theme controller (`theme`) that stores
the user's choice (`system`, `dark` or `light`) under `horizon-theme` in `localStorage` and applies
the theme in effect as `data-theme` on `<html>`, following the OS while the choice is `system`.

- **Before the first paint**, `app/static/theme.js` (a classic script in `<head>`) reads the same
  key and sets `data-theme`, so the page never flashes the other theme. It is a file, not an
  inline script, so the content security policy needs no exception.
- **Once the app runs**, the root layout starts the controller (`theme.initialize()`, attached to
  the layout's root element so its listeners are removed with it).
- The choice in Settings comes with the settings page (milestone M3). Colours always come from
  `horizon-design`'s tokens; a colour needed outside CSS (here, `theme-color`) is read from
  `horizon-design/tokens`.

## Text

Every string of the interface is a message in `app/messages/en.json`, compiled by Paraglide into
`#lib/i18n/messages/messages.js` (by its Vite plugin, and by `just generate` before lint and
type checks) and called as `m.name()`. The interface ships in
English only (the base locale; the `baseLocale` strategy), but no component holds a literal, so
languages can be added. Paraglide's message-format plugin is a pinned dev dependency loaded from
`node_modules` (`project.inlang/settings.json`), never fetched from a CDN at build time.

## Brand

**The wordmark** (`app/src/lib/shell/Wordmark.svelte`) is the name set in `horizon-design`'s
typeface, bold, with ".tv" filled with a galaxy: layered gradients of the theme's primary, accent
and info colours, clipped to the letters. It is text (its accessible name is the name) and its
colours are the theme's variables, so it follows the theme. The header shows it, linking home.

**The icon** is "tv" in white, in the same typeface and weight, on a rounded tile of the same
galaxy, from the dark theme's tokens. `app/scripts/generate-artwork.ts` renders it with
Chromium (through Playwright), so the letters are the font's own and the colours the tokens'.
The output, the website's `website/static/favicon.png` (64 × 64), is committed and regenerated
with `just artwork`. The app, inside its shells, has no browser tab and needs no favicon. The
same script renders the Android launcher icon, TV banner and window colours
(`app/scripts/android-artwork.ts`, see [The Android app](android.md)).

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
- The header, a translucent `glass` surface that stays at the top: a Back button on a title's or a
  person's page and on the search page (back to the latest page of the history that is neither
  this one nor a player's page, as every Back goes, see `history-back.ts`, shown as it was left,
  its search, filters and sort included; home when there is none), the wordmark (branding only: not
  a link, not focusable, not selectable), the main navigation (Home, All, Movies, Series, Anime,
  Library), whose current entry carries `aria-current="page"`, and Watch together, Downloads and
  Settings. Below the `md` breakpoint
  the navigation moves to `horizon-design`'s `BottomNavigation`. Links use `horizon-design`'s button
  styles, which carry its focus ring on `:focus-visible` only. Each target is at least 48 px tall.
- The header shows what its width has room for, measured in rem (a `ResizeObserver`), not by
  breakpoints: the TV layout raises the root font size, so a TV's header is always 48 rem wide
  whatever its CSS width, which media queries can't see. The navigation's links show their names
  only on a wide header (otherwise their icons, each with a tooltip), and the wordmark only where
  it fits.
- The welcome screen (`WelcomeScreen.svelte`), over the app on the first start until the user
  starts (the device setting `welcomed`), in three steps so each one's button stays in sight on a
  phone: the app's language (see [Text](#text)), light, dark or the system's theme and a colour
  theme, applied live, and the screen
  border's setup; then the audio language, the preferred subtitle language, the anime audio and
  the anime subtitles; then the content settings (specials, sexually suggestive and adult
  titles); Back goes to the step before (from the first, it goes on as anywhere else). Each
  step's first choice takes the focus only after a key or controller press: Chromium draws the
  focus ring of an element focused before any input, which a mouse or touch user never asked
  for. The settings it shares with the settings page are components of their own in
  `app/src/lib/settings/`. It shows only while the settings are saved, so it never comes
  back at every start.
- The search field (`SearchField.svelte`) sits at the top of the browse pages (All, Movies, Series,
  Anime) and of the search page, rendered by the root layout so it stays the same field between
  them. It searches among the page's own titles (Movies, Series, Anime; from All, movies, series and
  people), a scope the search page keeps in its URL (`/search?query=…&in=movies`): TMDB's multi
  search, filtered to the scope (anime by TMDB's Animation genre, since search results carry no
  keywords). It searches as the user types: after a short pause it opens the search page as a new
  history entry, then replaces it as the query changes, keeping the focus and the text in the
  field; Back returns to the page the search started from. The field shows the search page's
  query, and is empty on a browse page.
- The Anime page's genre filter lists its own genres (`anime-genres.ts`): TMDB's genres are the
  same broad ones for every title, so each anime genre is a TMDB keyword (isekai, shounen,
  mecha…), compiled from the keywords of TMDB's 1,000 most popular anime, ANDed with the
  "anime" keyword in discover.
- Every list of cards wraps onto as many lines as it needs (`card-grid.ts`): a section of titles
  (home, a title's recommendations and collection) shows its list's first page, the library's
  lists and the browse and search grids load more as the user reaches their end, and a cast shows
  its first two lines until "Show all"; nothing scrolls sideways.
- The frame keeps within the screen border, and the TV layout scales it on a screen with no
  pointing device ([Input, focus and the TV layout](input.md)).
- The storage notice (`StorageNotice.svelte`), in a live region, while settings aren't saved, and
  the failing-backups banner (`BackupFailingBanner.svelte`, see [Backups](backups.md)).
- `<meta name="theme-color">`, kept in step with the colour theme and the theme in effect.

Errors render `app/src/lib/shell/ErrorPage.svelte`: "Page not found" for a 404 (an unknown path,
a parameter the matchers in `app/src/params.ts` refuse, or a title the catalog's rules hide), the
catalog's message for its failure (with "Try again" where `canRetry` allows, which loads the same
address again), a generic message otherwise, each with a way back home. SvelteKit's own error
message is never shown: `load` functions throw through `pageValue`
(`app/src/lib/shell/page-errors.ts`), which carries the catalog error to the page.

## Services and loading

The root layout's `load` (`app/src/routes/+layout.ts`) creates the app's services once
(`app-services.ts`): the settings, read from IndexedDB first so the content filters apply from
the first request; the library; the backups (their scheduler, which also looks for an earlier
install's backup to offer); the catalog client; and a `NavigationSignal`. It depends on nothing, so it never
runs again: the app never calls `invalidateAll`. Pages' `load` functions read the services with
`await parent()` and pass the catalog `{ fetch, signal }` (`load-context.ts`).

SvelteKit 3 gives `load` no `AbortSignal`, so the root layout starts a new `NavigationSignal`
before each navigation (`beforeNavigate`), aborting the previous navigation's requests: a page
the user already left, or a search query they typed on from, stops loading at once and its
results are `aborted`. Lists that load more pages as the user scrolls (`PagedList`) have their own
signal, aborted when their element goes away; a page they were loading loads again once the list
is shown again.

## Going back

Going back to a page of lists (home, browse, search) shows it as the user left it: every page
each list had loaded, and the page scrolled where it was
(`list-place.svelte.ts`). SvelteKit's `snapshot` keeps, in the history entry, the page's scroll
position and the id its lists are kept under: lists hold cursors, which can't be serialized, so
each page keeps them in a `KeptPlaces` of its own (its `<script module>`), the last 20 places at
most. SvelteKit hands the snapshot back after it restored the scroll position over the first page
alone, so the page scrolls again once the lists are back. Lists kept under other content filters
than the current ones aren't restored: the page loads afresh. After a reload nothing is kept, and
the page starts over.

## Visual effects

`app/src/lib/effects/` decides whether effects are full or reduced (AGENTS.md, Visual effects)
and sets `data-effects` on `<html>`. The stylesheet's `glass` utility (a translucent surface with
a backdrop blur, over artwork and in the header) becomes opaque without blur under reduced
effects, and the `effects-reduced:` variant turns the cards' hover growth and the preview's
entrance off. "Automatic" starts full, or reduced when the system asks for less transparency
(`prefers-reduced-transparency`) or this device was found too slow before; while something
animates (a transition, an animation, a scroll) the frame watch (`frame-watch.ts`) measures one
second with the Long Animation Frames API (frame intervals from `requestAnimationFrame` where it
is missing), and `FrameDropDetector` switches to reduced once 3 of the last 5 windows spent a
quarter of their time in frames over 50 ms. The verdict is a device setting: it lasts, and is never
backed up.

Pages change with no transition: one frame is the next page. A crossfade between two whole-page
images reads as the view scrolling or morphing, which is why there is none. While the app is
idle, the main
navigation's destinations are prefetched
(`destination-prefetch.ts`, SvelteKit's `preloadData`): their code and their first page load in
the background 4 s after the app starts (later than the first page's own requests, its backdrop
above all: see [Performance](performance.md)), and again when it returns to the front after the
prefetched lists can have expired (they live 15 minutes; the prefetch leaves a margin below
that). Touch has no hover, so SvelteKit's own prefetching never covers a phone's taps, and a
destination's load would otherwise run with nothing showing the tap's effect — the better part
of a second on a phone's network. A failed prefetch (the network is down) is the navigation's
ordinary load.

## Title previews

Resting the mouse on a card (0.7 s) opens its preview (`app/src/lib/title/title-preview.svelte.ts`):
one at a time, drawn by `TitlePreviewLayer.svelte` in a fixed layer, so the rows' horizontal
scrolling never clips it (`preview-placement.ts`): beside the card (or above or below it), never
over the card; without room, the preview doesn't show. It loads the title's details (cached for
its page). It is a convenience over what the title page shows, so it is hidden from assistive
technology and out of the Tab order, and closes on Escape, scroll, resize, navigation, and a
moment after the pointer leaves (so it can reach the preview).

A keyboard, remote or controller never opens it by resting: the arrows move on along a row without
a preview in the way. Holding `select` on a card (0.5 s, the input module's held `select`,
`HOLD_SELECT`) opens it as a modal dialog, its actions focused (Play first), the focus kept in it
until Back, which returns it to the card; with no room beside the card, it shows in the middle. A
short press opens the title page, as the press is let go. While a card has such focus, a hint under it ("Hold OK for more") says so, placed from the card's box as rows and the page scroll. On a touch, the press is owned by `title-preview` and belongs to the card the finger rests on: held still 0.5 s, a card opens the same modal, which
takes the focus itself rather than one of its actions; a press that slides hands itself to the
card the finger settles on, and a preview already open follows the finger at once; the gesture a
row scroll takes over (`pointercancel`) no longer opens one, so a drag along a row shows nothing.
A tap anywhere outside closes the preview as the finger lifts, and only it: the click of that tap is swallowed so
nothing under the finger opens either; until the finger lifts, the preview counts as closing, so it doesn't follow that finger, and a press held on its own card keeps it. A mouse's press closes it as it goes down, its click going on to what it points at. The click that would follow the lifted finger is swallowed
the same way, so the title page doesn't open too. The
card keeps the browser's own long press out of the way (`data-title-card`: no selection, no
drag of the poster, no menu of the link), since on Android the gesture it takes over can outlive
the finger and leave the page taking no taps. `horizon-design`'s `HoverCard` (and `HoverCardGroup`)
isn't used: it doesn't drop a preview that has no room beside the card, and has no held press.

## Themes

`horizon-design` provides a dark and a light theme, and a theme controller (`theme`) that stores
the user's choice (`system`, `dark` or `light`) under `horizon-theme` in `localStorage` and applies
the theme in effect as `data-theme` on `<html>`, following the OS while the choice is `system`.

- **Before the first paint**, `app/static/theme.js` (a classic script in `<head>`) reads the same
  key and sets `data-theme`, so the page never flashes the other theme. It is a file, not an
  inline script, so the content security policy needs no exception.
- **Once the app runs**, the root layout starts the controller (`theme.initialize()`, attached to
  the layout's root element so its listeners are removed with it).
- The choice is made in Settings with `horizon-design`'s `ThemeSwitch`, which calls the
  controller: the theme lives in the controller's storage (where the pre-paint script reads it),
  not in the library's settings.

### Colour themes

The "Colour theme" setting (Settings > Appearance, `app/src/lib/colour-themes/`) lays a palette
over `horizon-design`'s colours, in pairs of a theme and a companion of a nearby hue: Cobalt (the
kit's own colours, the default) and Dusk, Ocean and Lagoon, Sunset and Dune, Forest and Sage,
Orchid and Sakura, Fog and Graphite. A palette replaces only the colour tokens of the page, its surfaces, its text and its
primary colour (`background` to `faint`, the `primary` family, `scrim`), each for the dark and the
light theme, so the light/dark/system switch works on top of it; spacing, radii, type, motion and
the status colours stay the kit's.

- `colour-themes.css` holds the palettes, as rules on `[data-colour-theme='…'][data-theme='…']`,
  which outrank the kit's `[data-theme='…']`. It is the one stylesheet that writes colours, and
  only as `oklch()` values of custom properties: the colour check
  (`scripts/check-colour-literals.ts`) allows exactly those lines of that file. Every palette is
  Cobalt's ladder (the kit's lightness and chroma for each token) on hues of the theme's name, so
  its contrast and depth stay Cobalt's, at an intensity that fits its name: Ocean at Cobalt's full
  intensity, Forest a little under it, Sunset and Orchid calmer, the softer companions at about
  three quarters of it, Sage and Fog greyer, Sakura blossom pink on plum-tinted surfaces (a lighter
  accent in the dark theme, a blushing page in the light one, whose primary colour is the dark theme's pale blossom
  pink, with the same dark text on it), Graphite without hue. A primary colour too dark or too light for the contrast rules moves along the
  ladder until it holds, and every chroma is cut to what sRGB shows. In the light theme, the page
  carries a little of the theme's hue (Graphite's stays neutral grey), so each theme is
  recognisable in light mode too.
- `colour-palettes.ts` reads the palettes from the stylesheet itself (imported as text), so it is
  their one source. Their unit test checks every palette, dark and light: every replaced token
  present and inside sRGB, text (`fg`, `fg-2`, `muted`, `faint`) at 4.5:1 on every surface, text on
  the primary colour and the primary colour as text at 4.5:1, and the focus ring (the primary
  colour) at 3:1 on every surface, hover and active fills included. One exception, by the owner's
  decision: Sakura's pale light-theme pink is held to 1.5:1 only, so everything drawn in it on a light page
  (pink text, the focus ring, progress bars, selected states, the screen-border frame) may be
  almost invisible.
- The setting belongs to the library (it is backed up). The root layout applies it as
  `data-colour-theme` on `<html>` and keeps a copy under `stargazing-colour-theme` in
  `localStorage`, which `theme.js` applies before the first paint, so the next start never
  flashes the default colours before the library database is read.
- Colours needed outside CSS follow it: `theme-color` and the desktop window's background (sent
  through the bridge's `setWindowBackground`, after which the window no longer follows the
  system's theme) are the page background of the colour theme and theme in effect, converted
  from OKLCH (`oklch.ts`), or `horizon-design/tokens`' value for Cobalt.
- The setting lays its options out two to a row, a theme beside its companion (each label sized
  from the container's width, `cqw`), each swatch beside its name, or above it where the row is
  too narrow for both (under 21rem, as on a phone), so the list stays six rows long and the
  welcome screen's "Start watching" stays in sight.
- The settings' swatches preview each theme by setting `data-colour-theme` and `data-theme` on
  the swatch itself, which draws the theme's own tokens.

## Settings

`app/src/lib/library/settings-state.svelte.ts` holds the settings (content filters, visual
effects, the player's) and the device settings (what the frame watch found, the screen border,
the player's volume and mute), read from the library's IndexedDB
database (`library-database.ts`, through `idb`) when the app starts and saved on every change.
Each is one record in a format with a name and a version (`stored-record.ts`); a record of
another version, or one that fails its schema, is replaced by the defaults at once, without a
notice (the backup settings likewise, with a new device id); one storage failed to read isn't
overwritten, and the storage notice offers to read it again. Without storage (no IndexedDB, a blocked or
corrupted profile, an open blocked by another connection for 3 s, or still pending after 15 s,
during which the app shows its start-up loading state: a slow device can recover its database
after a power cut) the settings live in memory and the notice says so. A database that opens after
that is closed, and the notice (and the Downloads page's) then offers to reload the app, which
gets storage back (`open-database.ts`, `storage-recovery.svelte.ts`); a failed write (a full
disk) shows the notice until the next write succeeds. The watch progress and the watchlist
follow the same rules in their own state class (see [the library](library.md)), with their own
notice.

## Text

Every string of the interface is a message of the catalogs in `app/messages/` (`en.json`, the
base locale, and `fr.json`), compiled by Paraglide into `#lib/i18n/messages/messages.js` (by its
Vite plugin, and by `just generate` before lint and type checks) and called as `m.name()`; no
component holds a literal. A unit test (`message-catalogs.test.ts`) holds every catalog to the
English one: the same messages, each with the same parameters and variants. Paraglide's
message-format plugin is a pinned dev dependency loaded from `node_modules`
(`project.inlang/settings.json`), never fetched from a CDN at build time.

The interface ships in English and French, chosen by the "App language" setting (Settings >
Appearance, and first on the welcome screen), a setting of the library like any other, so it is
backed up and restored. A new installation starts in the first of the device's languages
(`navigator.languages`) the app has, otherwise English, and stores it with the other settings
(`i18n/language.ts`). Paraglide's compiler keeps its `baseLocale` strategy (no cookie, no URL
prefix, no storage of its own): once the settings are read, `followLanguage`
(`i18n/app-language.ts`) points Paraglide's `getLocale` at the setting, a reactive field of the
settings state. Every message call reads it, so a change of language redraws the interface at
once, without a reload; text computed outside a template or a `$derived` (an announcement, a
status line) keeps the language it was made in until it is made again. The root layout keeps
`<html lang>` the app's language. Dates, runtimes, numbers, lists and language names
(`i18n/format.ts`) are formatted in the app's language, in the device's region when the device
speaks that language (`fr-CA` dates for a Canadian device in French). The catalog's data stays
in English (`language=en-US`, see [the catalog](catalog.md)), and the few native strings of the
Android app (`res/values-fr/`) follow the device's language, as they show before the app.

## Brand

**The wordmark** (`app/src/lib/shell/Wordmark.svelte`) is the name set in `horizon-design`'s
typeface, bold, with ".tv" filled with a galaxy: layered gradients of the theme's primary, accent
and info colours, clipped to the letters. It is text (its accessible name is the name) and its
colours are the theme's variables, so it follows the theme. The header shows it as plain branding,
not a link: Home is in the navigation.

**The icon** is "tv" in white, in the same typeface and weight, on a rounded tile of the same
galaxy, from the dark theme's tokens. `app/scripts/generate-artwork.ts` renders it with
Chromium (through Playwright), so the letters are the font's own and the colours the tokens'.
The output, the website's `website/static/favicon.png` (64 × 64), is committed and regenerated
with `just artwork`. The app, inside its shells, has no browser tab and needs no favicon. The
same script renders the Android launcher icon, TV banner and window colours
(`app/scripts/android-artwork.ts`, see [The Android app](android.md)).

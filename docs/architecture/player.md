# Streams and the player

How a movie or episode goes from its TMDB ids to frames on screen. The rules themselves are in
`AGENTS.md` (Streams, Player); this page records how they are built and why.

```
PlayerState (player-state.svelte.ts)          the one interface: state, commands, events
  ├─ player-services.ts                       loaded on demand: telescope and hls.js
  │    ├─ streams/stream-lookup.ts            every provider at once, early start, fallback
  │    │    ├─ streams/decoding.ts            which variants this device decodes
  │    │    └─ streams/stream-choice.ts       the early-start rule (pure)
  │    ├─ streams/fetch-skip-times.ts, fetch-subtitle-list.ts   alongside, never blocking
  │    └─ player/playback-engine.ts           hls.js, through player/proxy-loader.ts
  └─ the root layout's <video>                attached once, outlives the player's page
```

## The streams module

`app/src/lib/streams/` is the only code that imports telescope, and turns its results into the
app's types (`PlayableStream`, `ProviderState`, `SkipSegments`, `SubtitleSource`). Every request
to a stream host goes through the stream proxy (`fetchThroughStreamProxy`, a same-origin
`/stream?url=…` in both shells). Only the modules the player loads on demand import telescope's
functions (`stream-lookup.ts`, `segments.ts`, `thumbnails.ts`, `fetch-skip-times.ts`,
`fetch-subtitle-list.ts`); the rest import its types only, so the root layout, which holds the
player state class, never bundles telescope.

- **Probing.** Nebula's and Polaris's playlists declare no `CODECS`, and Nebula's `RESOLUTION`
  is a label (its "1080p" measures from 1920×802 to 2592×1080). telescope probes the best
  variant during the lookup (`probedVariantUrl`: never probed again, even when its media
  couldn't be read). A provider's stream is checked and ranked at once with its variants
  already described (codecs declared, or probed by telescope), and is playable as soon as one of
  them decodes: probing never holds back a stream known to play. `stream-lookup.ts` probes every
  other variant whose codecs are unknown (`probeVariant`, through the proxy, in parallel) in the
  background, so each is checked, ranked and named as its media really is, and adds each once
  checked (the engine's `setVariants`: the quality menu follows); the probes stop with the
  lookup. While none of the described variants decodes, the start waits on those probes for
  `PROBE_DEADLINE_MS` (3 s) at most, so the lookup still ends soon after its slowest provider. A
  variant whose media can't be read, or isn't read by then, is checked as its playlist describes
  it, with H.264 High and AAC-LC assumed (what both serve) as a last resort.
- **Decoding.** Each variant is checked with `MediaSource.isTypeSupported` (every codec, in
  fragmented MP4, which hls.js feeds MSE), then `navigator.mediaCapabilities` for the video at
  its real size, frame rate, bitrate and dynamic range. A variant decodes or doesn't; whether it
  decodes smoothly is left out on purpose (the owner's decision): software decoding counts, the
  stream starts at the best variant that decodes, and the player never lowers it on its own. A
  stream keeps every variant that decodes (the quality menu).
  A frame rate neither the playlist nor the media gives (a stream without a fixed rate) is
  checked at 60 fps, the highest the providers serve, which covers any lower.
- **Ranking and naming.** Variants and streams rank by nominal height (telescope's
  `nominalHeight`: the height of a 16:9 picture of the same width or height, 1080 for
  1920×802, 1458 for 2592×1080), then bandwidth, re-sorted after probing. The quality menu
  names each by the usual resolution nearest its nominal height (`qualityHeight`: 1458 is
  "1440p", a 1916×800 "1080p"), with its bitrate when two share a name.
- **Early start** (`decideStream`). The best playable stream so far starts once no pending
  provider could beat it. Vega (either version: `isPreferredProvider`) beats every other
  provider whenever it has a stream, whatever quality the others offer (the owner's decision),
  so another provider's stream waits for Vega while it is pending; between Vega's versions, the
  one in the "Anime audio" setting's language (the original by default) beats the other whatever
  their quality, as picking Vega in the provider menu does (`versionToPlay`), so the other waits
  for it while it is pending; then a stream in the audio language (below) beats one that isn't,
  and only a provider known to play it (a French-dubbed one) or of unknown language holds a
  stream in another back; then a tier-one provider beats a tier-two one (Rigel, Capella and the
  French-dubbed providers, slow to answer), which never holds a tier-one stream back, nor any
  stream for its quality; otherwise, by quality (`qualityHeight`, the snapped height the menu
  names it by): a provider whose site claims 4K could offer 2160p, any other 1080p (a wider
  1080p, such as Nebula's 2592×1080, doesn't hold a 1920×1080 back, and a letterboxed 1916×800
  is a 1080p too), and a stream of unknown size (Polaris, when its media can't be read) can be
  beaten by anyone. A provider whose last two lookups failed (`ProviderHistory`, kept for the
  session) doesn't hold the start back. A language picked in the audio menu ranks before all of
  it, for that title (its next episodes; another title forgets it), and holds the start for the
  provider whose track played it too.
- **Audio language.** The "Audio language" setting (English by default) is read as each video
  opens and given to its lookup: each stream starts on its track in that language when it has
  one (a separate rendition, `startRendition`, or a muxed track, `startMuxedAudio`; English
  otherwise), and says whether the audio it starts on is in it (`inAudioLanguage`, audio naming
  no language counting as English), which ranks streams and picks automatic subtitles. Downloads
  store the setting with each download and look up with it the same way.
- **Vega's versions** (`provider-versions.ts`). Vega's English dub is a provider of its own
  underneath (telescope's `versionOf`), since its cut differs from the original's by a few
  seconds, but the provider menu shows Vega once, as the version to play, and the audio menu
  offers its versions that play here (Japanese, English); picking one switches the stream from
  where playback stands and saves the "Anime audio" setting. Notices name the version ("Now
  playing from Vega (English)"). In a room, picking a version is a provider change: the room's
  language is everyone's, so the two cuts never play side by side.
- **Fallback.** When a stream fails to play, the player asks the same lookup for the best stream
  of the providers not yet failed, under the same rule.
- **Why nothing plays**, once every provider answered: `playbackFailed` (streams existed, all
  failed), `unsupported` (none decodes here), `notAired` (only placeholders: telescope's
  `unreleased`, never played), `unavailable` (providers failed), `notFound`.
- Skip times and the subtitle list are fetched in parallel with the lookup; their failure leaves
  the player without them. When TheIntroDB has no part of an episode, the player uses those the
  playing stream's provider gives for its cut (Vega's intro and outro), for that stream only. The
  subtitle service's files are kept only on its own origin, which the content security policy
  allows.
- An episode's lookup also carries its place among the series' numbered seasons (`episodePlace`:
  its place in its season, and across the seasons, from the series' season list), by which
  telescope's Vega finds anime: anime lists count by place, while TMDB keeps some series'
  numbers across seasons (One Piece's season 15 runs from episode 581), and number some long
  series across seasons.
- MegaPlay serves its recent episodes as one file for both of Vega's versions, with a Japanese
  and an English track: the original version starts on the Japanese one (`startRendition`), the
  dub on the English, whatever the audio language says.

## The playback engine

hls.js 1.7 (full build: Light's audio is a separate rendition), on Media Source Extensions:

- **Requests**: hls.js works with the hosts' real URLs, so relative URLs in playlists resolve as
  they should; `proxyLoaderClass` wraps its `FetchLoader` to send each request to the stream
  proxy and puts the real URL back before hls.js reads the answer. Segments of a stream wrapped
  in PNG images (Polaris) are unwrapped there, before the demuxer.
- **Worker**: `hls.worker.js`, emitted as a file of the build and passed as `workerPath`, so it is
  served by `'self'` (no `blob:` worker).
- **Quality**: `autoStartLoad` off; once the manifest is parsed, the start variant's level is set
  as a manual level (`loadLevel`), then loading starts. A manual choice uses `currentLevel` (an
  immediate switch at the same position). Variants are matched with hls.js's levels by URL, then
  by a declared bandwidth only one level has (never by size: a level's is the playlist's label,
  a variant's the probed one). A manual level isn't enough on its own: after a load error, hls.js
  turns adaptive switching back on unless `preserveManualLevelOnError` is set, and even then
  moves to another level by itself. So the engine sets it, and takes any `LEVEL_SWITCHING` to a
  level other than the chosen one (compared by playlist URL) as the stream failing: the player
  moves to the next provider rather than play a lower variant, or one this device may not
  decode. A level hls.js removes (`LEVELS_UPDATED`) re-matches the menu's levels.
- **Off**: hls.js's subtitle, caption, metadata-cue and DRM handling (subtitles are our overlay).
- **Errors**: a media error, hls.js's fatal one or the `<video>` element's own `error` (which
  hls.js only logs), is recovered once (`recoverMediaError`) and reported as `recovered`; a
  second one, or any other fatal error, reports `failed`, and the player moves to the next
  provider at the same position. Recovering reloads the element: it is paused without a `pause`
  event, back at its default speed and at 0. So the player sets the speed again (and as
  `defaultPlaybackRate`, which a reload keeps), the position it stood at, and plays again unless
  the user had paused.
- `destroy` releases hls.js's listeners, the media source and the worker.

## The player state class

`PlayerState` is created once, in the root layout, and attached to the layout's `<video>` (a
Svelte attachment), so picture-in-picture survives leaving the player's page; detaching it closes
the player. Its state is read-only from outside (getters over `$state`), and it changes only
through its commands. telescope and hls.js load with `player-services.ts` the first time
something is opened.

**Replacing the source.** Moving to another provider tears the engine down, and recovering from a
media error rebuilds the media source; both reload the `<video>`: back to 0, with a `timeupdate`.
Until the new source can play (`playing` or `canplay`), and while no engine is attached, the
element's positions are ignored: the player's position stays where playback is headed, so a
fallback starts where the last one stood, and neither the seek bar nor automatic skipping sees
the 0.

**Pauses.** `PauseTracker` counts the pauses the player itself asks for. A `pause` event nobody
asked for is the system's (audio focus, headphones, the picture-in-picture window closed): it
sets `pausedBySystem` and emits `pausedBySystem`. The end of the video, and the source being
replaced (until the new one can play), are no pauses.

**Picture-in-picture.** One interface for both shells (`#lib/platform/picture-in-picture.ts`),
connected to the `<video>` with the player's services: on desktop, the standard
Picture-in-Picture API pops the element out (`document-picture-in-picture.ts`; Chromium draws the
window's buttons from the Media Session, and pauses the video itself when its window closes); on
Android, the whole activity goes into the system's window through our plugin
(`android-picture-in-picture.ts`, see [The Android app](android.md#picture-in-picture)), and
`appInPictureInPicture` tells the page to show the picture alone. The player tells the window
whether the video plays (Android enters it as the user leaves the app only then) and, from
`PlayerScreen`, the names of its buttons, the seek step and, while there is a next episode, the
next-episode button; it takes the buttons' presses as the user's commands (`play`, `pause`,
`seekBy`: a room's requests in a room; the next episode as the player's next-episode button, for
the room in a room), and pauses as the system would when the app stops in the window (Android's
`stopped`: the window closed, during a lookup too: the stream it finds starts paused), so in a
room the pause stays the participant's own, never a request. The button shows where the shell has a window
(`pictureInPictureAvailable`, known once the first video opened).

**Events**: `opened`, `timeUpdated`, `playing` (the video really plays, not only seeks),
`subtitlesListed`, `streamStarted` (with `first`, `fallback` or `chosen`), `paused`,
`pausedBySystem`, `ended`, `closing`, `failed`, `leftPictureInPicture`. The screen
wake lock is held while the video plays.

## The player's page and its interface

```
root layout ── PlayerState, NowPlaying (now-playing.svelte.ts)   light: in the first bundle
  └─ PlayerHost.svelte          the <video>, attached once for the app's life
       └─ PlayerView.svelte      loaded on demand, mounted while an item is open
            └─ PlayerScreen      the interface's state: controls, subtitles, next episode, …
/watch/movie/[id], /watch/series/[id]/[season]/[episode]   load a WatchItem (watch-item.ts)
```

- **Opening and closing.** The player's routes only load a `WatchItem` (the TMDB ids, the runtime,
  names and artwork, the season's episodes and the next one, from the next season after a
  season's last). After each navigation the root layout hands `page.data.watch` to `NowPlaying`,
  which opens it (unless the player holds it already) or, on any other page, closes the player
  unless it plays in picture-in-picture. Leaving picture-in-picture from another page leads back
  to the player's page. A video opens 5 s before where its saved progress stopped (the library's
  `savedPosition`), and the page offers "Start over". `/watch/series/[id]` redirects to the
  episode the library goes on with (see [the library](library.md)), otherwise to the first aired
  episode.
- **The view outlives its page.** `PlayerView` (and its `PlayerScreen`) stays mounted, out of
  sight, while `NowPlaying` holds an item (or switches to a room's), so what belongs to the video
  (the subtitles and their offset, the parts skipped, the next-episode card) is still there when
  picture-in-picture leads back to the player's page. A new video (`opened`) resets it.
- **Another episode** (the next one, or one of the episode list): on the player's page it
  replaces the page in the history. In picture-in-picture while another page shows, that page
  stays: `NowPlaying` loads the episode's watch item itself (`load-watch-item.ts`, which the
  player's routes use too) and opens it, so leaving picture-in-picture leads to the new
  episode's page.
- **A watch-together room's movie or episode** (`NowPlaying.switchTo`, see
  [Watch together](watch-together.md)) replaces the one open wherever the player shows: the one
  open stops at once, and the room's loads in place through the same loader, in the same
  `<video>` element (Chromium keeps the picture-in-picture window on the element while its source
  changes, as it does for the next episode; Android's activity stays in its window, which nothing
  the player does on a change of source ends, keeping its shape until the new picture's size is
  known). On the player's page, the page follows once it
  loaded, replacing the page in the history; its own load finds the item cached and the player
  already on it, so the player opens once. A newer switch begun before that page arrives keeps
  loading when it does (the page is the earlier one's), and its own page follows. While it
  loads, the player says so; one that can't load says why, with "Try again", and the player
  never goes back to the one before. Closing
  the picture-in-picture window during a switch pauses too, though no video plays to pause: in a
  playing room, the room's movie or episode then opens paused, with "Catch up". The element
  says only that picture-in-picture ended, so "Back to tab" during a switch pauses the same way,
  as does expanding Android's window: one rule for both shells.
- **Layout.** The player's page is a fullscreen one: `PlayerHost` covers the app's whole window
  there (`NowPlaying.coversWindow`), the app's frame hiding around it (`NowPlaying.immersive`),
  and is out of sight, alive, elsewhere. There is no cinema mode. On Android the screen is held
  sideways while the player's page shows (`Shell.setOrientation`, `screenorientation/`), which is
  how a phone fills its screen — the Android WebView has no Fullscreen API, so the player's
  fullscreen control exists nowhere there. Where the platform has a fullscreen of its own (the
  document's, desktop), the control and `F` take the document fullscreen, laid out like the
  player's page: `horizon-design`'s sheets, dialogs and tooltips are placed at the end of
  `<body>`, outside the player, and then show in fullscreen too. A trailer's fullscreen (its
  frame's) isn't the player's. With the app's whole window in picture-in-picture (Android), it
  fills that
  window over everything, the app's frame hidden, and the view shows only the
  picture, its subtitles (never raised for the controls) and the state of the lookup: the
  window has its own buttons, and the rest (controls, skip button, next-episode card) stays
  mounted, hidden, with its state. Wherever the player covers the window, the controls offer
  a zoom that fills the window,
  cropping the sides of a picture wider than it (`NowPlaying.fill`, `object-fit: cover`)
  instead of showing it whole with black bars; the choice stays until the user changes it or the
  player closes. Until the
  first frame, the `<video>` is invisible under the loading screen: a phone's WebView draws its
  own placeholder picture (a play symbol) in a video that has none, which would show through. It is always in the dark theme (`data-theme="dark"`), so the
  picture's surroundings are dark in both themes. Inside that scope, arbitrary CSS uses the raw
  theme variables (`var(--sunken)`): Tailwind's `--color-*` aliases resolve at the root, in the
  page's theme.
- **The navigation bar** hides while the player shows and the window isn't the picture-in-picture
  one (`NowPlaying.hidesSystemBars`, an effect of `PlayerHost`):
  Android's immersive mode through our plugin (`Shell.setImmersive`,
  `systembars/SystemBars.kt`), the bar coming back with a swipe from the screen's edge; outside
  the Android app the call does nothing. The status bar never shows anywhere (the app is
  fullscreen; the activity hides it).
- **Attachments run once.** Detaching the `<video>` closes the player, and tearing down the view's
  attachment stops its timers and requests, so both attachments read nothing reactive
  (`untrack`): a setting saved while playing must never run them again.
- **Controls** hide 3 s after the last input while the video plays (`ControlsVisibility`); a
  paused or loading video, an open panel or a seek preview keeps them. Hidden, they are `inert`,
  and focus on one of them moves to the picture as they hide (an inert element's focus would fall
  to the page's body), so keyboard, remote and controller never lose it.
  The panels (episodes, subtitles, playback settings) are `horizon-design` sheets.
- **Input.** The view registers a handler for every action of the input module while it shows
  (`PlayerScreen.action`; see [Input](input.md)): play and pause and seeking wherever the player
  plays, and on its page, from the picture (or nothing focused), as on a TV's player: left and
  right seek by the seek step and show the controls, the focus staying on the picture, up, down and
  `select` bring the
  controls with the focus on play. On a control, the arrows move focus; the volume is one of the
  controls (a slider moving by 5 % per arrow once `select` starts adjusting it, as the seek bar;
  see [Input](input.md)), and the arrows never change it directly (`M` mutes). The mute button and the slider show at every width, so keyboard, remote and controller
  always reach them, a narrow window wrapping the controls onto two rows. Only where the main
  pointer is touch (`pointer: coarse`) do they make room on narrow screens (mute below 640 px,
  the slider below 768 px): a phone or tablet has its own volume keys. The rule reads the
  pointer, never the device. Up from the seek bar takes the focus to the picture (the controls still
  showing), and up from the picture reaches the bar above it: Start over when it shows, else the way
  back, left and right moving between them. `back` on a control first takes the focus to the picture (the controls
  hiding), as down from the bar below does; then it leaves the document's fullscreen (where the
  platform has one), then goes
  back (closing the player). The keys no action uses reach the player's shortcuts
  (`#lib/input/player-shortcuts.ts`); Space plays and pauses from the picture, since on a control
  it presses the control. The one exception is the skip button while it holds the focus it took
  by itself as it showed, for a remote, keyboard or controller user on the picture
  (`data-focus-taken`, cleared as that focus goes): Space still plays and pauses, and left and
  right still seek, as from the picture; `select` skips. A skip button the user moved to is a
  control like any other. Ending a control's adjusting counts as input: the controls stay.
- **Seek bar.** Our own `slider`: the buffered range, the intro, recap and credits, and a preview
  with the provider's sprite (or the time alone). Hovering previews; a drag or the arrows move the
  preview, releasing or `select` seeks, `back` cancels, so a remote previews before it seeks.
- **Next episode** (`NextEpisodeCard`): from the credits (or 30 s before the end), a 10 s
  countdown when "Autoplay next episode" is on; any input stops it, the card stays.
- **Subtitles** (`SubtitleTrack`): one choice per language, its files ranked first by origin
  (`groupByLanguage`: the provider's captions, those for the hearing impaired after the others,
  then the service's files in its order). A choice reads the language's files
  (`MAXIMUM_SUBTITLE_READS`), merges those whose cues are exactly the same, the rest keeping
  their rank (`subtitle-merge.ts`); the first shows. A gear beside each
  language opens its files to pick one (`selectFile`), the others following when the picked one
  can't be read. Downloads keep the simpler rule: the first of the ranked files that can be read,
  three tried at most (`MAXIMUM_SUBTITLE_TRIES`). For an anime (a video Vega has a playable
  stream of), the "Anime subtitles" setting's language is picked automatically (English by
  default, the owner's decision), or none. For any other video, the preferred language is, unless
  the user chose for the video; without one, the audio language is (English by default), when the
  stream's audio isn't in it (`automaticSubtitleLanguage`, the owner's rule: a provider's audio
  counts as English unless the provider or the track it starts on names another language). The automatic pick
  follows the stream that plays: a fallback to a dub in the audio language turns it off; the timing offset is the video's only; the style is a setting, edited in the
  settings page and in the player's panel (`SubtitleStyleSettings`).
- **Audio tracks** are named by language, numbered within one: the providers' own names claim
  channel layouts their streams don't have. The audio language's track plays by default when the
  stream has it, else English's (telescope's `groupRendition`; downloads use the same start; the
  engine starts hls.js on that track), whatever the playlist marks as default.
- **Menus across providers.** The audio menu (`audio-menu.ts`) adds each language only another
  playable provider plays, from the best of them for it, with the quality it starts on when that
  isn't the one playing ("French (720p)"); the quality menu (`quality-menu.ts`) adds each quality
  (height and HDR) only another provider offers, from one playing the language playing when one
  does, with the language it would play in when it differs ("1080p (English)",
  `playing-language.ts`), and the provider menu names the language a provider would play in when
  it differs too ("Light (English)"). Picking another provider's language or quality switches to
  that provider at the position playing; a quality picked so starts the new stream on it
  (`switchToQuality`, also once a room switches). The audio menu lists its languages in the order of their names, each with one entry
  whichever provider plays it, so a language picked stays in its place, focused, as its provider
  takes over.
- **Media Session**: the title and episode, the poster, and handlers that call the player's
  commands; reconnected for each video, with the picture-in-picture window's buttons named again
  (Android's WebView has no Media Session of the system's).

## Subtitles and thumbnails

- Files are read with a 4 MiB cap (`MAX_SUBTITLE_FILE_BYTES`), decoded as UTF-16 (by its mark),
  UTF-8 or else Windows-1252 (older SRT files), and parsed by our SRT and WebVTT readers into
  cues of plain text: tags, ASS overrides and cue settings are dropped, entities decoded, and the
  subtitle sites' advertising and credits removed (`subtitle-ads.ts`). A file with no cue left is
  `invalid`. A provider's captions are fetched through the proxy, the service's
  directly, a local file through the same parser.
- `SubtitleTimeline` finds the cues showing at a moment by binary search, bounded by the longest
  cue; the timing offset moves in steps of 0.1 s, rounded so repeated presses never drift.
- Seek previews use only the provider's sprites (telescope's thumbnail index, through the proxy);
  `seek-preview.ts` holds the geometry. Decoding frames from the stream isn't built (`AGENTS.md`).

## Playing real streams in `just dev`

See [The desktop app](desktop.md): the unpackaged shell serves the same stream proxy at
`/stream` on the dev server's origin.

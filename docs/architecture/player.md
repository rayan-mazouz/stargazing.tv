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

- **Decoding.** Each variant is checked with `MediaSource.isTypeSupported` (every declared codec,
  in fragmented MP4, which hls.js feeds MSE), then `navigator.mediaCapabilities` for the video at
  its size, frame rate, bitrate and dynamic range. A variant decodes or doesn't; whether it
  decodes smoothly is left out on purpose (the owner's decision): software decoding counts, the
  stream starts at the best variant that decodes, and the player never lowers it on its own. A
  stream keeps every variant that decodes (the quality menu).
  Playlists without `CODECS` (Nebula, Polaris) are assumed H.264 High and AAC-LC.
- **Early start** (`decideStream`). The best playable stream so far starts once no pending
  provider could beat it: a provider whose site claims 4K could offer 2160p, any other 1080p, and
  a stream of unknown resolution (Polaris) can be beaten by anyone. A provider whose last two
  lookups failed (`ProviderHistory`, kept for the session) doesn't hold the start back.
- **Fallback.** When a stream fails to play, the player asks the same lookup for the best stream
  of the providers not yet failed, under the same rule.
- **Why nothing plays**, once every provider answered: `playbackFailed` (streams existed, all
  failed), `unsupported` (none decodes here), `notAired` (only placeholders: telescope's
  `unreleased`, never played), `unavailable` (providers failed), `notFound`.
- Skip times and the subtitle list are fetched in parallel with the lookup; their failure leaves
  the player without them. The subtitle service's files are kept only on its own origin, which
  the content security policy allows.

## The playback engine

hls.js 1.7 (full build: Light's audio is a separate rendition), on Media Source Extensions:

- **Requests**: hls.js works with the hosts' real URLs, so relative URLs in playlists resolve as
  they should; `proxyLoaderClass` wraps its `FetchLoader` to send each request to the stream
  proxy and puts the real URL back before hls.js reads the answer. Segments of a stream wrapped
  in PNG images (Polaris) are unwrapped there, before the demuxer.
- **Worker**: `hls.worker.js`, emitted as a file of the build and passed as `workerPath`, so it is
  served by `'self'` (no `blob:` worker).
- **Quality**: `autoStartLoad` off; once the manifest is parsed, the start variant's level is set
  as a manual level (`loadLevel`), which turns adaptive switching off for good, then loading
  starts. A manual choice uses `currentLevel` (an immediate switch at the same position).
  Variants are matched with hls.js's levels by URL, then by resolution and bandwidth.
- **Off**: hls.js's subtitle, caption, metadata-cue and DRM handling (subtitles are our overlay).
- **Errors**: a fatal media error is recovered once (`recoverMediaError`); any other fatal error
  reports `failed`, and the player moves to the next provider at the same position.
- `destroy` releases hls.js's listeners, the media source and the worker.

## The player state class

`PlayerState` is created once, in the root layout, and attached to the layout's `<video>` (a
Svelte attachment), so picture-in-picture survives leaving the player's page; detaching it closes
the player. Its state is read-only from outside (getters over `$state`), and it changes only
through its commands. telescope and hls.js load with `player-services.ts` the first time
something is opened.

**Pauses.** `PauseTracker` counts the pauses the player itself asks for. A `pause` event nobody
asked for is the system's (audio focus, headphones, the picture-in-picture window closed): it
sets `pausedBySystem` and emits `pausedBySystem`. The end of the video, and the source being
replaced (until the new one can play), are no pauses.

**Events**: `streamStarted` (with `first`, `fallback` or `chosen`), `pausedBySystem`, `ended`,
`failed`. The screen wake lock is held while the video plays.

## Subtitles and thumbnails

- Files are read with a 4 MiB cap (`MAX_SUBTITLE_FILE_BYTES`), decoded as UTF-16 (by its mark),
  UTF-8 or else Windows-1252 (older SRT files), and parsed by our SRT and WebVTT readers into
  cues of plain text: tags, ASS overrides and cue settings are dropped, entities decoded. A file
  with no cue is `invalid`. A provider's captions are fetched through the proxy, the service's
  directly, a local file through the same parser.
- `SubtitleTimeline` finds the cues showing at a moment by binary search, bounded by the longest
  cue; the timing offset moves in steps of 0.1 s, rounded so repeated presses never drift.
- Seek previews use only the provider's sprites (telescope's thumbnail index, through the proxy);
  `seek-preview.ts` holds the geometry. Decoding frames from the stream isn't built (`AGENTS.md`).

## Playing real streams in `just dev`

See [The desktop app](desktop.md): the unpackaged shell serves the same stream proxy at
`/stream` on the dev server's origin.

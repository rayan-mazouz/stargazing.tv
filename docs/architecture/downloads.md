# Downloads

A movie or an episode saved to a file, to watch outside the app (AGENTS.md, Downloads). One
engine, written once in the app and run in a worker of its own, makes the file for both shells;
the shells only write it.

```
page                                   downloads worker                      shell
 DownloadsState ── start/stop ────────▶ DownloadRun (engine)
  (list, queue of 2,   ◀── progress ───  lookup → segment lists →
   IndexedDB)          ◀── file ops ───  fetch (stream proxy) → unwrap →
       │                ── answers ───▶  decrypt → mux → write(offset, chunk)
       └── open / write / finish / discard ─────────────────────────────▶ desktop: IPC, main process
                                                                          Android: Shell plugin
```

The code is in `app/src/lib/downloads/`; the streams module (`app/src/lib/streams/`) still owns
every call to telescope, and the platform module (`app/src/lib/platform/download-files.ts`) every
call to a shell.

## The engine

`download-engine.ts` (`DownloadRun`), in `download-worker.ts`:

1. **The stream**: the player's lookup (`lookUpStreams`: verified providers, no placeholders, the
   early-start rule, the device's decoding checks), and its best variant. In a worker without
   Media Source Extensions, the checks fall back to `navigator.mediaCapabilities`
   (`workerMediaSupport`). A provider whose playlists can't be read is left out and the next one
   is tried, as the player does after a stream fails.
2. **Its segments**: telescope's `getSegmentList` reads every segment of the variant's media
   playlist and of its separate audio (the group's default track, `PlayableVariant.audioPlaylistUrl`):
   URL, byte range, duration, the init segment, and for AES-128 the key's URL and each segment's
   IV (the declared one, or the media sequence number's, RFC 8216 5.2).
3. **The file**, piece by piece in `downloadOrder`: the init segment, then the segments; with
   separate audio, both tracks' segments interleaved by start time. Each piece is fetched through
   the stream proxy (`media-fetch.ts`: a `Range` for byte ranges, an 80 MiB cap, 30 s without a
   byte abandons it, network failures, `429` and `5xx` tried twice more), passed through
   `unwrapSegment` (Polaris's PNG wrapping; anything else comes back as it is), decrypted with Web
   Crypto when encrypted, then written at its offset. After each piece, the page saves the
   **resume point**: provider, quality (size and bandwidth: a URL may change), each track's
   segment count, pieces written, the file's length, fragments numbered.
4. **The subtitles**: when a preferred subtitle language is set (the "Anime subtitles" one when
   the stream downloaded is Vega's), its first file (the provider's
   captions first, then the subtitle service's; up to three tried) is converted to SRT
   (`subtitle-text.ts`) and saved beside the file when it is finished. Their failure never fails
   the download.

**Containers**: MPEG-TS segments make a `.ts` file, the segments one after the other. Fragmented
MP4 makes an `.mp4`: the init segment, then the fragments as served. **Separate audio** (Light's,
Nebula's on a few titles) is muxed by `fragmented-mp4.ts`: one init segment (the video's `ftyp`,
a `moov` with the video's `mvhd`, both `trak`s as tracks 1 and 2, the audio's movie-timescale
durations rescaled, an `mvex` with both `trex`), then each segment's `moof`/`mdat` pairs, each
`moof` renumbered in file order and moved to its track. A `moof`'s data offsets count from
itself (`default-base-is-moof`, which HLS requires), so a pair moves whole; a fragment with an
absolute data offset is refused. Boxes outside the pairs (`styp`, `sidx`, `prft`, `emsg`) describe
the segment files and are left out.

**Resuming**: the order depends only on the segment lists, so a run given a resume point looks
up the same provider, finds the same quality, checks the segment counts, and goes on with the
next piece at the saved offset. Anything else (the provider gone, another layout) starts over
from the best stream, and a run that starts over saves its own empty point before its first
write, so a pause never resumes an earlier point onto the new bytes. Every write cuts the file at
its offset first, so bytes written after the last saved point are replaced; a file shorter than
the offset (`shorter`) starts over too.

## Writing through the shells

`DownloadFiles` (`platform/download-files.ts`): `choose(baseName)`, `open(target, extension,
file)`, `write(file, offset, chunk)` (cut at `offset`, then write), `finish(file, subtitles)`,
`discard(file)`, `forget(target)`, and `exists({ target, file, name })`, which only looks
whether a finished file is still there. The app builds the base name from the title (`file-names.ts`: "Inception (2010)",
"Breaking Bad - S01E02 - Cat's in the Bag"), within the rules both shells check again
(`packages/bridge/src/download-names.ts`, `DownloadNames.kt`); the extension comes from the
container, from a fixed list.

- **Desktop** (`desktop/src/main/download-files.ts`, channels `downloads:*`): choosing opens the
  save dialog in the Downloads folder, at once on the Download press (the container isn't known
  yet: the shell adds the extension, replacing one typed in the dialog). The main process keeps
  the folder and name under a random target id, in `download-targets.json` (format
  `stargazing-download-targets`, version 0, at most 200) in the app's data folder, so a download
  resumes after a restart; the page only ever names the target. Chunks go to a partial file of
  the target's own (`<name>.<extension>.partial`, numbered when taken); finishing gives it the
  first free name of "Name", "Name (2)", … (never replacing a file), with the subtitles beside it
  as `<name>.<language>.srt`; the target then keeps that name until the app forgets the download,
  and `downloads:check` looks for it there. Chunks cross IPC as bytes (Electron copies a
  `Uint8Array` as it is), 4 MiB at most.
- **Android** (`ShellPlugin.kt`, `downloads/`): see [The Android app](android.md). Into
  `Download/stargazing.tv/`, a pending `MediaStore` item on Android 10 and later, a `.partial` file
  with the storage permission (asked when a download starts) on Android 9 and earlier. A finished
  one is found again by its row id (Android 10 and later) or its name (Android 9 and earlier),
  with `checkDownload`. Chunks
  cross as base64 text, 1 MiB of bytes per call, encoded in the worker: a Capacitor plugin call
  carries JSON, with no binary path.

## The list and the queue

`downloads-state.svelte.ts` (`DownloadsState`, provided by the root layout): the list, in the
order downloads were added, at most 100 (finished ones are removed by hand). Two run at once
(`download-queue.ts`); a paused or failed one goes back in the queue and resumes from its point.
Each download is a record of the downloads database (`stargazing-downloads`, its own IndexedDB
database: downloads belong to this device and never go into a backup), format
`stargazing.download`, version 0 (`stored-download.ts`), validated on reading; records that can't
be read are counted, and the Downloads page offers to forget them (their files aren't touched). A
running download is stored as waiting, so one cut by closing the app starts again on the next
start. The worker starts with the first running download and ends with the last
(`download-worker-client.ts`), so nothing of the engine (telescope included) is loaded otherwise.

Cancelling (after a confirmation) or removing an unfinished download stops its run and deletes its
partial file (or, when it never opened one, has the shell forget its target); removing a finished
one has the shell forget its target and leaves its file.

**Files deleted outside the app**: a finished download keeps its target, its `file` and the name
it took (`savedName`). When the Downloads page opens, and when the app comes back to the front
(`visibilitychange`, from the root layout), `checkFinished` asks the shell about each finished
download (`exists`) and removes from the list and the database those whose file is gone, as if
removed by hand: the subtitles beside it, if any, are left as they are. Downloads that aren't
finished are never checked, and one the shell can't tell about (a failure of any kind: no
permission, an unknown target, a folder that can't be read) stays. Two checks asked at once
share one. A live region (`DownloadAnnouncer.svelte`,
in the root layout) announces each download that finishes or fails, whatever the page.

## Testing

Unit tests: the segment lists (telescope), AES-128 on a NIST-based vector, the muxer on Nebula's
real init segments and hand-built fragments, the order and resume rule, the engine's resume
points, file names, SRT, the
queue, media fetching (fake timers), the state class with a fake shell, runner and store (the
check of finished downloads included), the bridge's schemas and the desktop writer over a
temporary folder (its check included); the Android folder writer's rules and its check in JVM
tests. The MediaStore writer, and its check, have no JVM tests (they need a device). End to end, the desktop suite downloads an episode of PNG-wrapped segments from the
fake stream host and checks the file holds every segment unwrapped, in order
(`desktop/tests/streams.e2e.ts`).

## Decisions

- **One engine in the app** (the owner's decision): the shells only write, so the stream rules,
  the muxer and the resume logic exist once.
- **Save dialog at the press, extension later**: asking only once the stream is chosen would
  open a dialog seconds later, or long after for a queued download.
- **Resume by layout, not by URL**: Polaris's URLs carry a token that expires within the hour,
  and hosts change; the segment counts and quality identify the same file.
- **Subtitles at finish**: the shell picks one free name for the video and its subtitles together.

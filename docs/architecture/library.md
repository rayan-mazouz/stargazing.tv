# The library

The library is what the app keeps on the device: the watch progress, the watchlist and the
settings. It lives in IndexedDB, owned by `app/src/lib/library/`, and never leaves the device
except into the backups the user makes (see [Backups](backups.md)). The settings are described with
[the app shell](shell.md#settings); this page covers the rest.

```
LibraryDatabase (library-database.ts, idb)   stores: settings, progress, watchlist
  ├─ SettingsState    (settings-state.svelte.ts)
  └─ LibraryState     (library-state.svelte.ts)   progress + watchlist, continue watching, history
       ├─ ProgressRecorder (progress-recorder.ts)  the player's events → progress
       ├─ NowPlaying       resumes from savedPosition
       └─ LibraryLists     (library-lists.svelte.ts) ids → titles, through the catalog
```

## Storage

- One database, opened once by `createAppServices` before the first page, and shared by both
  state classes. Both read everything when the app starts: the lists are bounded, so reading
  them whole is fast, and every page can show progress at once.
- Each entry is one record, under its own key (`movie:<id>`, `episode:<series>:<season>:<episode>`,
  `tv:<id>`), in an envelope with a format name and a version (`stargazing.progress` and
  `stargazing.watchlist-entry`, version 0; see `stored-record.ts`). A record that fails its schema,
  is of another version, or sits under another key than its own makes the stored library
  unreadable: nothing is written over it until the user clears the library, and the storage
  notice says so, naming both versions when they differ. A failed read offers to try again.
- A change writes its entries (and deletes those it drops) in one transaction, so it is stored
  whole or not at all. The transaction starts in the same task as the change, without waiting for
  earlier writes (IndexedDB runs them in the order they start), and is committed explicitly
  (`IDBTransaction.commit()`) as soon as its requests are issued: the interface shows a change at
  once, and quitting the app or loading another page right after it must not lose it. The
  settings are saved the same way. A failed write (a full disk) shows the notice, and its keys
  stay unsaved: the next write stores them again, as memory holds them then (a failed clear is
  likewise done again by the next write). Without IndexedDB
  the library lives in memory, and the notice says so.
- Bounds: at most 3000 progress entries (the oldest changed are dropped first) and 1000
  watchlist titles (the oldest added first), so storage and backups can't grow without limit.
- Times are ISO 8601 strings in UTC, always in `toISOString`'s form (`timestamp.ts`), so they
  compare as strings.

## Watch progress

One entry per movie and per episode: the position and duration in seconds, whether it is watched,
when it changed, when playback last saved it, and whether the user removed its title from
"continue watching".

- **Saving** (`progress-recorder.ts`): from the player's events, at most every 10 s while it plays
  (`timeUpdated`), and at once on `paused`, `ended` and `closing` (emitted by `PlayerState.close`
  before it resets), and when the page is hidden. A video that hasn't really played since it
  opened (the player's `playing` event, not a `timeUpdated` from the seek to where it resumes) is
  never saved (opening and closing it can't move its progress), nor is a position under 10 s that
  isn't watched (leaving a video at once keeps the progress it had).
- **Watched**: on `ended`, past 90 % of the duration, or once the credits (the last outro
  TheIntroDB gives) start; the position then goes back to 0, so playing it again starts over. It
  stays watched until the user marks it unwatched, a rewatch included: stopped partway, a rewatch
  resumes and is in "continue watching" again, with its new position. Marking by hand covers one
  episode, a season (from the season's list) or a whole series (its seasons are loaded
  first, four at a time, until one fails or the page goes away); either way it sets the position back to 0 and keeps the entry, so a merge
  carries it.
- **Started**: past 10 s, watched or not. A started video resumes 5 s before its position, shows
  its progress bar, and is in "continue watching".

## Continue watching

`continue-watching.ts`, from the progress alone. Each title has a **place**: the entry playback
saved last; for a title never played, the watched or started entry changed last (among a series'
episodes changed at the same moment, as when a season is marked, the last one). Hand marks never
move a series' place back: marking other episodes, watched or unwatched, leaves it; marking the
place's episode watched moves it on to the next aired episode. From its place:

- a started movie resumes;
- a series resumes its place's episode when it is started, plays it when it was marked unwatched,
  or goes on with the aired episode after it once it is watched (the player's next-episode rule:
  the next one of the season, then the first of the next numbered season; after a special, only
  the next special), which the catalog finds; a series with no aired episode left drops out;
- "Remove from Continue watching" flags the place's entry, which only hides the row: Play and its
  Resume label still go on from the place. Playing the title again clears it.

At most 40 titles, the most recent first. `/watch/series/[id]` (the series' Play button) plays the
same episode. The history of watched titles lists every title with a watched entry, the most
recently watched first.

## Lists of titles

The library keeps ids only. `library-titles.ts` turns them into titles through the catalog (cached),
20 at a time, as catalog lists load; the catalog's rules apply, so a title hidden by the content
filters, or no longer shown, drops out. A list (`library-lists.svelte.ts`) is made again only when
the titles it holds change, not each time progress is saved, so a row on screen keeps its cards
while a video plays in picture-in-picture.

## Merging and restoring

`library-contents.ts` holds the merge rule a restore with "merge" applies: for each progress
entry, the one changed later wins, the larger position on a tie; the watchlist is the union of
both, each title keeping its earlier date; the settings come from the backup. The device settings
are never part of the library, so they are never merged nor restored. The bounds apply to the
result. A restore replaces both entry stores in one transaction (`LibraryState.replace`, through
`writeEntries`, emptying both stores first), replacing entries that couldn't be read, and saves the settings through
`SettingsState.update`. Both state classes tell their listeners about every change, which the
backups' scheduler follows.

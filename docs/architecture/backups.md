# Backups

A backup is one JSON file holding the whole library (watch progress, watchlist and settings), in
a folder the user picks; the app writes backups there by hand ("Back up now") or automatically,
keeps the last few of this device, and restores one by merging or replacing. The rules are in
`AGENTS.md` (Backups, Library, Formats); the code is `app/src/lib/library/backup/`, the shells'
side `desktop/src/main/backup-folder.ts` and `app/android/.../backups/`.

```
always loaded                                 loaded on demand
 BackupSettingsState (device id, automatic,    backup-run.ts ── shell-backup-folder.ts ── desktop IPC / Android plugin
   status)  ── settings store, key `backups`    └─ backup-writer.ts: serialize → write → read back → check (worker) → rotate
 Backups (scheduler, queue, restore offer)     backup-restore.ts, restore-flow, BackupSettings.svelte (the section)
 BackupFailingBanner                            restore-offer.ts, RestoreOfferDialog.svelte
```

## The file

- Name: `stargazing-backup-<UTC YYYY-MM-DDTHH-mm-ssZ>-<device id>.json`, its partial file the same
  followed by `.partial`. `packages/bridge/backup-names.json` holds the pattern and the shared
  cases; the app, the desktop shell and Android's tests all read it. Names sort by time; two
  backups of one session never share a second (the next one waits for the next second).
- Device id: 8 characters of lowercase Crockford base32, one random byte's low five bits each
  (`crypto.getRandomValues`), drawn once per installation. Lowercase only, so a case-insensitive
  file system can't make two ids one.
- Content: `{ format: "stargazing.backup", version: 0, madeAt, deviceId, library: { settings,
progress, watchlist } }`, indented (`JSON.stringify(…, null, 2)`, written a chunk of 200 entries at
  a time, yielding between chunks, so a full library never holds a frame). Reading validates
  everything (strict objects, every id, the library's bounds, one entry per video and per title)
  before anything uses it; another version is refused naming both. At most 8 MiB, checked before
  reading.

## Writing

`backup-writer.ts`, fail-fast: serialize, write atomically, read back, compare with what was
written, validate in full in the backup worker (`backup-worker.ts`, off the main thread; on the
main thread only if the worker can't start), then rotate. A backup failing any check is deleted
and never counts toward rotation. Nothing here changes the library.

`Backups` (`backups.svelte.ts`) writes one backup at a time: a request while one runs waits, and
the requests that wait share the next backup. It refuses to back up while the library, the
settings or the backup settings couldn't be read from the device: what is in memory then isn't
the user's library, and rotation would delete their good backups.

## Rotation

After each backup that checked out (`backup-rotation.ts`): list the folder, keep this device's
newest backups up to the count to keep (1 to 100, default 10), the one just written always among
them, and delete the others and this device's partial files. Only whole names matching the pattern
with this device's id are ever deleted. Best-effort: a failed deletion or listing is reported
("Older backups of this device couldn't be deleted") and retried after the next backup. A reinstall
draws a new id, so an earlier install's backups are never rotated; the settings list every backup
and delete one by hand after a confirmation.

## Automatic backups

Off by default; on once a usable folder is set. "Every day" means on a later calendar day than the
last backup, in the user's time zone; "every week" seven calendar days later. A backup is due
when automatic backups are on, the library changed since the last backup (`pendingChanges`,
stored only when it turns on), and the day has come. The scheduler runs it 3 minutes after the
last change (each change restarts the wait), at once when the app is hidden, and when the desktop
window closes: the main process holds the close, tells the page, and closes once the page answers
or after 10 s (`close-hold.ts`). After a failed automatic backup, the next waits 10 minutes. After
3 failures in a row, a banner under the header says backups are failing, why, and links to the
settings, where the fix is.

## Restore

The settings list the folder's backups of every device, newest first, 10 at a time; each one's
counts appear once read (in the worker). A file picked on the device works the same way (size cap
first). The chosen backup is read and validated in full, then shown (date, device, counts) with:

- **Merge** (`mergeLibraries`): for each video the later change wins, the larger position on a
  tie; the watchlist is the union, each title keeping its earlier date; settings from the backup.
  Refused while the saved library couldn't be read: merging into the empty library in memory
  would overwrite it.
- **Replace**: the library becomes the backup's. With a folder set up, the current library is
  backed up first; if that fails, the user may replace anyway.

Both replace the entries in one IndexedDB transaction (`writeEntries`, emptying both stores first) and save the settings
through `SettingsState`; the device settings (screen border, volume and mute, the visual-effects
watch) and the backup settings are never touched. Restoring needs the settings readable.

On Android without a folder picker, a launch with an empty library looks in
`Documents/stargazing.tv/` (when the app can see earlier installs' files) and offers the newest
backup once; the offer comes again after "All files access" is granted, if it wasn't answered.

## The backup folder on desktop

The main process keeps the picked folder's path in `backup-folder.json` (its data folder) and does
every operation (`backup-folder.ts`); the page sends file names over one IPC channel
(`backups:operation`, `@stargazing/bridge/backups`), validated with their sender like every
message, and only a backup's name passes. Listing returns only backup and partial names of regular
files; writing creates the partial file exclusively (a leftover or a link in its place is removed
first, so nothing is written through a link), flushes it, then renames it; reading refuses
anything but a regular file, opens with `O_NOFOLLOW` where the system has it, and stops past the
cap; deleting removes a file or a link, never a folder or what a link points to. A folder that
disappeared or became unwritable is reported (`folderMissing`, `permissionDenied`), never created
again. Unit tests run every operation over a temporary folder, links and folders named like
backups included.

## The backup folder on Android

`BackupFolders.kt` decides, by whether an activity resolves `ACTION_OPEN_DOCUMENT_TREE` (never a
device check). Android TV's framework stubs (`com.android.tv.frameworkpackagestubs`) resolve it to
an activity that only says it isn't supported, so theirs doesn't count:

| Device                                   | Folder                                                     | Atomic write                                                   |
| ---------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| With a folder picker                     | The picked tree, permission persisted (`TreeBackupFolder`) | `.partial` renamed, or final name if the provider can't rename |
| Without, Android 9 and older             | `Documents/stargazing.tv/` as files, storage permission    | `.partial` then atomic move                                    |
| Without, Android 10 and newer            | `Documents/stargazing.tv/` through MediaStore              | pending item, `IS_PENDING` 1 then 0                            |
| Without, Android 11+, "All files access" | the same folder as files (`FileBackupFolder`)              | `.partial` then atomic move                                    |

`CheckedBackupFolder` sits in front of each: only backup names reach the storage, so no path
outside the folder can be named, and "All files access" is used for that one folder. A document
or item the provider names otherwise than asked (an extension added, " (1)") is deleted and the
write fails. The plugin keeps the tree's URI and releases the previous one's permission. The
storage permission (Android 9 and older) is asked when the user allows it in the settings; "All
files access" is explained by the app first (once by itself, after the first backup or turning
automatic backups on, then from the settings), then asked on the system's screen.

Tests: JVM tests of the name rules against the shared file, the tree folder's rules over a folder
in memory, and the file folder and the name guard over a temporary folder (links included);
instrumented tests of MediaStore, the guard on the device, and the folder chosen. The plain-file
test of `Documents/stargazing.tv/` needs "All files access" granted before it runs (Android kills
the app's process when it changes):

```
cd app/android && ./gradlew :app:installDebug :app:installDebugAndroidTest
adb shell appops set --uid tv.stargazing.app MANAGE_EXTERNAL_STORAGE allow
adb shell am instrument -w -e class tv.stargazing.app.BackupFolderTest tv.stargazing.app.test/androidx.test.runner.AndroidJUnitRunner
```

## Decisions

- **The shell keeps the folder**, not the app's settings: the page never hands the shell a path
  or a URI, so a compromised page can't point it elsewhere.
- **A device-local record for backups** (`stargazing.backup-settings`): the device id, the
  automatic settings and the status live apart from the settings, so a restore never touches them.
- **Validation in a worker, serialization in chunks**: parsing a full library takes several frames
  on a slow device; posting it to a worker would cost as much on the main thread as stringifying.
- **Read back and compare**: a storage that alters what it stores (a sync tool, a full disk
  truncating) is caught at once, not at restore time.
- **No backup of a library that couldn't be read**, so rotation never pushes out the good ones.

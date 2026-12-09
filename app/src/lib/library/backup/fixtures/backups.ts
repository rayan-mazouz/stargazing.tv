/**
 * Values for the backup module's tests: device ids, a small library, backups of it and their
 * text, and a large library at the bounds.
 * @module
 */

import * as v from 'valibot';
import { at, episode, listed, movie, progress, title } from '../../fixtures/entries.ts';
import type { LibraryContents } from '../../library-contents.ts';
import { DEFAULT_SETTINGS } from '../../settings.ts';
import { MAXIMUM_PROGRESS_ENTRIES } from '../../watch-progress.ts';
import { MAXIMUM_WATCHLIST_ENTRIES } from '../../watchlist.ts';
import { backupOf, type Backup } from '../backup-format.ts';
import { deviceIdSchema, type DeviceId } from '../device-id.ts';

/** The device id `text`. */
export function deviceId(text: string): DeviceId {
	return v.parse(deviceIdSchema, text);
}

/** The device the tests run as. */
export const THIS_DEVICE = deviceId('0a1b2c3d');

/** Another device sharing the folder. */
export const OTHER_DEVICE = deviceId('zzzzzzzz');

/** A small library: two progress entries, one watchlist title, non-default settings. */
export const LIBRARY: LibraryContents = {
	settings: { ...DEFAULT_SETTINGS, showSpecials: false, seekStep: 30 },
	progress: [
		progress(movie(550), { position: 1200, changedAt: '2026-12-06T20:00:00.000Z' }),
		progress(episode(1399, 1, 2), { position: 3000, watched: true })
	],
	watchlist: [listed(title('tv', 1396), '2026-11-01T08:00:00.000Z')]
};

/** A backup of {@link LIBRARY} by `device`, made at `madeAt`. */
export function backupMade(madeAt: string, device: DeviceId = THIS_DEVICE): Backup {
	return backupOf(LIBRARY, device, at(madeAt));
}

/** The text of a backup of {@link LIBRARY}, as written. */
export function backupText(madeAt: string, device: DeviceId = THIS_DEVICE): string {
	return JSON.stringify(backupMade(madeAt, device), null, 2);
}

/** A library at its bounds: as many progress and watchlist entries as it keeps. */
export function fullLibrary(): LibraryContents {
	return {
		settings: DEFAULT_SETTINGS,
		progress: Array.from({ length: MAXIMUM_PROGRESS_ENTRIES }, (_, index) =>
			progress(episode(1 + (index % 50), 1 + Math.floor(index / 1000), index % 1000), {
				position: index,
				changedAt: new Date(Date.UTC(2026, 0, 1) + index * 60_000).toISOString()
			})
		),
		watchlist: Array.from({ length: MAXIMUM_WATCHLIST_ENTRIES }, (_, index) =>
			listed(title(index % 2 === 0 ? 'movie' : 'tv', 1 + index), '2026-11-01T08:00:00.000Z')
		)
	};
}

/**
 * The watchlist (AGENTS.md, Library): the titles the user keeps to watch later, each with the
 * moment it was added, and its stored format.
 * @module
 */

import * as v from 'valibot';
import { tmdbIdSchema, type TitleKey } from '#lib/catalog/ids.ts';
import type { RecordFormat } from './stored-record.ts';
import { timestampSchema, type Timestamp } from './timestamp.ts';

/** The most titles the watchlist keeps: past it, the oldest added are dropped. */
export const MAXIMUM_WATCHLIST_ENTRIES = 1000;

/** A title on the watchlist. */
export interface WatchlistEntry {
	readonly title: TitleKey;
	readonly addedAt: Timestamp;
}

/** Validates a watchlist entry: in its stored record, and in a backup. */
export const watchlistEntrySchema = v.object({
	title: v.object({ kind: v.picklist(['movie', 'tv']), id: tmdbIdSchema }),
	addedAt: timestampSchema
});

/** The stored format of a watchlist entry. */
export const WATCHLIST_FORMAT: RecordFormat<WatchlistEntry> = {
	name: 'stargazing.watchlist-entry',
	version: 0,
	schema: watchlistEntrySchema
};

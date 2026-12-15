/**
 * Whether a part of the library (the settings, or the watch progress and the watchlist) is being
 * saved, and why not when it isn't (AGENTS.md, Library): the storage notice says which. Stored data
 * storage failed to read is never overwritten: nothing is written until it is read again. Invalid
 * watch progress and watchlist wait for the user to clear them; invalid settings are reset as they
 * are read, so settings never are `unreadable` ({@link SettingsStorageStatus}).
 * @module
 */

import type { StorageError } from './library-database.ts';
import type { StoredDataError } from './stored-record.ts';

/** Whether changes are saved, and why not when they aren't. */
export type StorageStatus =
	| { readonly kind: 'saving' }
	/** No storage: changes last until the app closes. */
	| { readonly kind: 'unavailable' }
	/** The last write failed; the next change tries again. */
	| { readonly kind: 'failing'; readonly error: StorageError }
	/** Storage failed reading; nothing is saved until it is read again or reset. */
	| { readonly kind: 'unread' }
	/** The stored data is invalid; nothing is saved until the user resets it. */
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

/** Whether the settings (or the backup settings) are saved: never `unreadable`, see the module. */
export type SettingsStorageStatus = Exclude<StorageStatus, { readonly kind: 'unreadable' }>;

/** Whether stored data may be overwritten: only once it was read. */
export function mayWrite(status: StorageStatus): boolean {
	return status.kind !== 'unread' && status.kind !== 'unreadable';
}

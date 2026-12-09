/**
 * Whether storage came back after the app went on without it: a database that opened only after
 * the app stopped waiting (see `open-database.ts`) is closed, and the storage notices then offer to
 * reload the app, which opens it again (AGENTS.md, Library).
 * @module
 */

import { createContext } from 'svelte';

/** Whether reloading the app would get storage back. Shared by context. */
export class StorageRecovery {
	/** A database opened after the app went on without it: reloading gets storage back. */
	recoverable = $state(false);

	/** Records that a database opened after the app went on without it. */
	readonly markRecoverable = (): void => {
		this.recoverable = true;
	};
}

export const [getStorageRecovery, setStorageRecovery] = createContext<StorageRecovery>();

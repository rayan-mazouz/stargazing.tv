/**
 * The backup folder, as the backup module uses it (AGENTS.md, Backups): the folder the user
 * picked, kept by the shell, which reads and writes only inside it, by file name, and only the
 * names of backups. Each shell implements it (`desktop-backup-folder.ts`, `android-backup-folder.ts`);
 * tests use an in-memory folder. Every operation returns its failure as a value.
 * @module
 */

import type { Result } from '#lib/result.ts';

/** Why an operation on the backup folder failed. */
export type BackupFolderError =
	/** No backup folder is set up. */
	| { readonly kind: 'noFolder' }
	/** The folder no longer exists (deleted, renamed, or on a drive that is gone). */
	| { readonly kind: 'folderMissing' }
	/** The app may no longer read or write the folder (a permission withdrawn or refused). */
	| { readonly kind: 'permissionDenied' }
	/** The storage is full. */
	| { readonly kind: 'full' }
	/** The file isn't there. */
	| { readonly kind: 'notFound' }
	/** The file is larger than a backup can be. */
	| { readonly kind: 'tooLarge' }
	/** Any other failure of the storage. */
	| { readonly kind: 'failed' };

/** What the backup folder is, as the settings show it. */
export type FolderDescription =
	/** No folder picked yet. */
	| { readonly kind: 'none' }
	/**
	 * A folder the user picked: its path on desktop, its name on Android. `problem` says when it
	 * can't be used as it is.
	 */
	| {
			readonly kind: 'picked';
			readonly name: string;
			readonly problem?: 'folderMissing' | 'permissionDenied' | undefined;
	  }
	/**
	 * Android without a folder picker: the fixed `Documents/stargazing.tv/` folder.
	 * `writeAccess` says whether the storage permission (Android 9 and earlier) is still to be
	 * granted; `earlierInstalls` whether a reinstalled app sees the backups an earlier install made
	 * there (`askable`: once "All files access" is granted).
	 */
	| {
			readonly kind: 'documents';
			readonly writeAccess: 'granted' | 'needsPermission';
			readonly earlierInstalls: 'visible' | 'askable' | 'hidden';
	  };

/** The backup folder. */
export interface BackupFolder {
	/** The names of the backups and partial files in the folder, of every device, in no order. */
	readonly list: () => Promise<Result<readonly string[], BackupFolderError>>;
	/**
	 * Writes `text` as the backup `name`, atomically as the storage allows: the file holds all of
	 * it, or the backup isn't there.
	 */
	readonly write: (name: string, text: string) => Promise<Result<undefined, BackupFolderError>>;
	/** The text of the backup `name`, refused past `MAXIMUM_BACKUP_BYTES`. */
	readonly read: (name: string) => Promise<Result<string, BackupFolderError>>;
	/** Deletes the backup or partial file `name`. */
	readonly delete: (name: string) => Promise<Result<undefined, BackupFolderError>>;
}

/** The backup folder of the shell the app runs in, with what only the shell can do. */
export interface ShellBackupFolder extends BackupFolder {
	/** What the folder is. */
	readonly describe: () => Promise<Result<FolderDescription, BackupFolderError>>;
	/**
	 * Lets the user pick the folder with the system's picker; `undefined` when they cancel. Only
	 * where the description isn't `documents`.
	 */
	readonly pick: () => Promise<Result<FolderDescription | undefined, BackupFolderError>>;
	/**
	 * Asks for the access the `documents` folder lacks: the storage permission when
	 * `writeAccess` needs it, otherwise "All files access" (the system's settings screen). Settles
	 * once the user is back, with the folder's new description.
	 */
	readonly requestAccess: () => Promise<Result<FolderDescription, BackupFolderError>>;
}

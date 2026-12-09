/**
 * Looks for a backup an earlier install left (AGENTS.md, Backups): on Android without a folder
 * picker, backups live in `Documents/stargazing.tv/`, where a reinstalled app sees an earlier
 * install's files once it may (with "All files access", or the storage permission on Android 9 and
 * earlier). The newest backup found there, of any device, is offered for restore. Loaded on demand.
 * @module
 */

import { shellBackupFolder } from '#lib/platform/shell-backup-folder.ts';
import { listedBackups, type ListedBackup } from './backup-restore.ts';

/** The newest backup in `Documents/stargazing.tv/`, when this app can see earlier installs' files. */
export async function findEarlierBackup(): Promise<ListedBackup | undefined> {
	const folder = await shellBackupFolder();
	if (folder === undefined) return undefined;
	const described = await folder.describe();
	if (!described.ok || described.value.kind !== 'documents') return undefined;
	if (described.value.earlierInstalls !== 'visible') return undefined;
	const listed = await folder.list();
	return listed.ok ? listedBackups(listed.value)[0] : undefined;
}

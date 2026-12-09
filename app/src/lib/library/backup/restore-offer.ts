/**
 * Looks for a backup an earlier install left (AGENTS.md, Backups): on Android without a folder
 * picker, backups live in `Documents/stargazing.tv/`, where a reinstalled app sees an earlier
 * install's files once it may (with "All files access", or the storage permission on Android 9 and
 * earlier). The newest backup found there that this installation didn't make (an earlier install,
 * or another device, has another device id) is offered for restore. Loaded on demand.
 * @module
 */

import { shellBackupFolder } from '#lib/platform/shell-backup-folder.ts';
import { listedBackups, type ListedBackup } from './backup-restore.ts';
import type { DeviceId } from './device-id.ts';

/**
 * The newest backup in `Documents/stargazing.tv/` not made by `thisDevice`, when this app can see
 * earlier installs' files.
 */
export async function findEarlierBackup(thisDevice: DeviceId): Promise<ListedBackup | undefined> {
	const folder = await shellBackupFolder();
	if (folder === undefined) return undefined;
	const described = await folder.describe();
	if (!described.ok || described.value.kind !== 'documents') return undefined;
	if (described.value.earlierInstalls !== 'visible') return undefined;
	const listed = await folder.list();
	if (!listed.ok) return undefined;
	return listedBackups(listed.value).find((backup) => backup.deviceId !== thisDevice);
}

/**
 * The only permissions the app's page gets: fullscreen (the player) and the screen wake lock
 * (the screen stays on during playback). Picture-in-picture needs no permission. Everything else
 * (camera, microphone, location, notifications, devices, clipboard reading, …) is refused, both
 * when a page asks and when it checks, and device pickers never open.
 * @module
 */

import type { Session } from 'electron';

/** The permissions granted, by Electron's names. */
export const GRANTED_PERMISSIONS: ReadonlySet<string> = new Set(['fullscreen', 'screen-wake-lock']);

/** Whether `permission` (Electron's name for it) is granted. */
export function isPermissionGranted(permission: string): boolean {
	return GRANTED_PERMISSIONS.has(permission);
}

/** Applies the rules to every page of `session`. */
export function lockPermissions(session: Session): void {
	session.setPermissionRequestHandler((_contents, permission, callback) => {
		callback(isPermissionGranted(permission));
	});
	session.setPermissionCheckHandler((_contents, permission) => isPermissionGranted(permission));
	session.setDevicePermissionHandler(() => false);
	session.on('will-download', (event) => {
		// Downloads are made natively by the shell (milestone M7), never by the page.
		event.preventDefault();
	});
}

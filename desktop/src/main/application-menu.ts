/**
 * The application menu. macOS needs one for its standard shortcuts (copy and paste in text
 * fields, hide, quit) and shows it in the menu bar; Windows and Linux get none, so the window
 * has no menu bar and no reload or DevTools shortcuts.
 * @module
 */

import { Menu } from 'electron';

/** Sets the menu for `platform`. */
export function setApplicationMenu(platform: NodeJS.Platform): void {
	if (platform !== 'darwin') {
		Menu.setApplicationMenu(null);
		return;
	}
	Menu.setApplicationMenu(
		Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
	);
}

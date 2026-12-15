/**
 * Applies the "Colour theme" setting: as `data-colour-theme` on `<html>`, which
 * `colour-themes.css` follows; as a copy in `localStorage`, which the pre-paint script applies on
 * the next start before the library database can be read, so the page never flashes the default
 * colours; and, in the desktop app, as the window's background.
 * @module
 */

import { theme } from 'horizon-design';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { desktopShell } from '#lib/platform/desktop-bridge.ts';
import { pageBackground } from './colour-palettes.ts';
import { COLOUR_THEME_STORAGE_KEY } from './colour-themes.ts';

/**
 * A Svelte attachment for the root layout that keeps the colour theme applied, again whenever the
 * setting or the light or dark theme in effect changes.
 */
export function attachColourTheme(settings: SettingsState): () => void {
	const shell = desktopShell(globalThis);
	return () => {
		const colourTheme = settings.colourTheme;
		document.documentElement.dataset['colourTheme'] = colourTheme;
		try {
			localStorage.setItem(COLOUR_THEME_STORAGE_KEY, colourTheme);
		} catch {
			// Storage disabled: the next start shows the default colours until the settings are read.
		}
		shell?.setWindowBackground(pageBackground(colourTheme, theme.resolved));
	};
}

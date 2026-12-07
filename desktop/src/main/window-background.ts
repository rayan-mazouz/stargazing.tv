/**
 * The window's background colour: what shows before the page paints and while it resizes. It is
 * the page background of the theme the system uses, from `horizon-design`'s exported token values,
 * so it matches the app and no colour is written here.
 * @module
 */

import { tokenValues } from 'horizon-design/tokens';

/** The background colour (`#rrggbb`) of the dark or the light theme. */
export function windowBackgroundColour(dark: boolean): string {
	return tokenValues[dark ? 'dark' : 'light'].background.hex;
}

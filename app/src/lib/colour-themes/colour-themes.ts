/**
 * The "Colour theme" setting's choices: horizon-design's own colours, or one of the palettes of
 * `colour-themes.css`, each for the dark and the light theme alike.
 * @module
 */

/** The colour themes, in the order the settings offer them. */
export const COLOUR_THEMES = [
	'default',
	'ocean',
	'sunset',
	'forest',
	'orchid',
	'graphite'
] as const;

export type ColourTheme = (typeof COLOUR_THEMES)[number];

/**
 * The `localStorage` key that keeps a copy of the setting, for the pre-paint script
 * (`static/theme.js`), which applies it before the library database can be read.
 */
export const COLOUR_THEME_STORAGE_KEY = 'stargazing-colour-theme';

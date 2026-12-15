/**
 * The window's icon: Linux shows it in the taskbar and the window switcher on X11, and wherever no
 * installed launcher (the packages' `.desktop` file) names the window, as in an unpackaged run.
 * Windows and macOS take the icon from the executable and the app bundle.
 * @module
 */

/** The icon's file, at the root of the built app (`dist/`), next to its `package.json`. */
export const WINDOW_ICON_FILE = 'icon.png';

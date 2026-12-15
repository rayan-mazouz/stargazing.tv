/**
 * The app's one window: created with the secure web preferences (`AGENTS.md`, Desktop), the
 * remembered size, position and maximized state, the system theme's background colour until the
 * page names its own (its colour theme and light or dark theme), and a minimum size. It shows once
 * the page has painted, so it never flashes empty, and saves its state as it closes.
 * @module
 */

import { BrowserWindow, nativeTheme, screen } from 'electron';
import { logError } from './log.ts';
import { windowBackgroundColour } from './window-background.ts';
import {
	DEFAULT_WINDOW_SIZE,
	MINIMUM_WINDOW_SIZE,
	loadWindowState,
	placeWindow,
	saveWindowState
} from './window-state.ts';

/** The windows whose page has named its background: the system's theme no longer decides it. */
const pageBackgrounds = new WeakSet<BrowserWindow>();

/** Paints `window`'s background in the page's background `colour`, from now on the page's to set. */
export function followPageBackground(window: BrowserWindow, colour: string): void {
	pageBackgrounds.add(window);
	window.setBackgroundColor(colour);
}

/** What the window needs. */
export interface MainWindowOptions {
	/** The built preload script. */
	readonly preloadPath: string;
	/** The folder the window's state is remembered in. */
	readonly dataFolder: string;
	/** Whether DevTools may open (unpackaged runs only). */
	readonly devTools: boolean;
	/** The window's icon file, on Linux only (see `window-icon`). */
	readonly iconPath: string | undefined;
}

/** Creates the window, hidden until the page it loads has painted. */
export function createMainWindow(options: MainWindowOptions): BrowserWindow {
	const remembered = loadWindowState(options.dataFolder);
	const workAreas = screen.getAllDisplays().map((display) => display.workArea);
	const bounds = placeWindow(
		remembered?.bounds ?? { x: 0, y: 0, ...DEFAULT_WINDOW_SIZE },
		remembered === undefined ? [] : workAreas
	);

	const window = new BrowserWindow({
		...bounds,
		minWidth: MINIMUM_WINDOW_SIZE.width,
		minHeight: MINIMUM_WINDOW_SIZE.height,
		show: false,
		backgroundColor: windowBackgroundColour(nativeTheme.shouldUseDarkColors),
		autoHideMenuBar: true,
		...(options.iconPath === undefined ? {} : { icon: options.iconPath }),
		webPreferences: {
			preload: options.preloadPath,
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			nodeIntegrationInSubFrames: false,
			webSecurity: true,
			allowRunningInsecureContent: false,
			webviewTag: false,
			navigateOnDragDrop: false,
			spellcheck: false,
			devTools: options.devTools,
			// A room starts playback with no further gesture once the user pressed Join (AGENTS.md).
			autoplayPolicy: 'no-user-gesture-required'
		}
	});
	if (remembered?.maximized === true) window.maximize();

	window.once('ready-to-show', () => {
		window.show();
	});
	const onThemeUpdated = (): void => {
		if (pageBackgrounds.has(window)) return;
		window.setBackgroundColor(windowBackgroundColour(nativeTheme.shouldUseDarkColors));
	};
	nativeTheme.on('updated', onThemeUpdated);
	window.on('close', () => {
		try {
			saveWindowState(options.dataFolder, {
				bounds: window.getNormalBounds(),
				maximized: window.isMaximized()
			});
		} catch (error) {
			logError('could not remember the window state', error);
		}
	});
	window.once('closed', () => {
		nativeTheme.off('updated', onThemeUpdated);
	});
	return window;
}

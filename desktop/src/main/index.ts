/**
 * The main process's entry point. First of all, a packaged app started with a debugging switch
 * ends (`refuse-debugging.ts`, imported first so that it runs first). Before the app is ready:
 * the privileged `app` scheme, the spellchecker off in every session, the single-instance lock
 * and the deep link listeners. Once ready: the page's session locked down (permissions,
 * navigation), the trailer player's referrer and clean-up, the `app` scheme's handler (the
 * bundled app and the stream proxy), the downloads' writer, the backup folder, the updater and
 * the window. A second launch, or a `stargazing://` link, focuses the running window and hands it
 * the link.
 * @module
 */

// Imported first: its check runs before any other module of the shell.
import './refuse-debugging.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppClosingMessage } from '@stargazing/bridge/backups';
import { CHANNELS, BRIDGE_VERSION } from '@stargazing/bridge/contract';
import type { DeepLink, DeepLinkMessage } from '@stargazing/bridge/deep-link';
import { app, dialog, ipcMain, net, protocol, session, shell, type BrowserWindow } from 'electron';
import { createBackupFolderHandler } from './backup-folder.ts';
import { CloseHold } from './close-hold.ts';
import { setApplicationMenu } from './application-menu.ts';
import { headerPolicy, policyFromIndexHtml } from './content-security-policy.ts';
import { createAppProtocolHandler } from './app-protocol.ts';
import { createDevelopmentRequestHandler } from './development-stream-proxy.ts';
import {
	DEEP_LINK_SCHEME,
	DeepLinkDelivery,
	deepLinkInArguments,
	parseDeepLink
} from './deep-links.ts';
import { developmentServerOrigin } from './development.ts';
import { DownloadFiles } from './download-files.ts';
import { DOWNLOAD_CONFIGURATION_FILE, updateFeedBase } from './download-origin.ts';
import { filterAppRequests } from './request-filter.ts';
import { createStreamFetch, streamRequestOptions } from './stream-host.ts';
import { logError, logWarning } from './log.ts';
import { WINDOW_ICON_FILE } from './window-icon.ts';
import { createMainWindow, followPageBackground } from './main-window.ts';
import { lockNavigation } from './navigation.ts';
import { APP_ORIGIN, APP_SCHEME } from './page-origin.ts';
import { receivePageMessages } from './page-messages.ts';
import { lockPermissions } from './permissions.ts';
import { clearTrailerData, refuseResponseCookies, sendWebsiteReferrer } from './trailers.ts';
import { proxyStream, type StreamFetch } from './stream-proxy.ts';
import { turnOffSpellcheckers } from './spellchecker.ts';
import { electronUpdaterEngine } from './updater-engine.ts';
import { DesktopUpdates } from './updates.ts';

/** The in-memory session the stream proxy fetches with: it keeps no cookies, cache or storage. */
const STREAM_PROXY_PARTITION = 'stream-proxy';

protocol.registerSchemesAsPrivileged([
	{
		scheme: APP_SCHEME,
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			stream: true,
			codeCache: true
		}
	}
]);
turnOffSpellcheckers(app);

const developmentOrigin = developmentServerOrigin(app.isPackaged, process.env);
const pageOrigin = developmentOrigin ?? APP_ORIGIN;
let mainWindow: BrowserWindow | undefined;
let updates: DesktopUpdates | undefined;

const deepLinks = new DeepLinkDelivery((link: DeepLink) => {
	const message: DeepLinkMessage = { type: 'deepLink', version: BRIDGE_VERSION, link };
	mainWindow?.webContents.send(CHANNELS.deepLink, message);
});

/** Brings the window to the front, as a second launch or a deep link asks. */
function focusMainWindow(): void {
	if (mainWindow === undefined) return;
	if (mainWindow.isMinimized()) mainWindow.restore();
	mainWindow.focus();
}

/** Opens `url` in the system browser; `url` was checked to be an `https:` link. */
function openExternally(url: string): void {
	shell.openExternal(url).catch((error: unknown) => {
		logError('could not open a link in the system browser', error);
	});
}

/** Clears what the trailer player left in the page's session. Never rejects: it logs a failure. */
async function forgetTrailer(): Promise<void> {
	try {
		await clearTrailerData(session.defaultSession);
	} catch (error: unknown) {
		logError("could not clear the trailer player's data", error);
	}
}

/** The policy of the built app, which the `app` scheme sends as a header. */
function builtAppPolicy(root: string): string {
	const policy = policyFromIndexHtml(readFileSync(join(root, 'index.html'), 'utf8'));
	if (policy === undefined)
		throw new Error('the built index.html holds no content security policy');
	return headerPolicy(policy);
}

/** The stream proxy's fetch: `net.request` on a session that keeps nothing. */
function streamFetch(): StreamFetch {
	const streamSession = session.fromPartition(STREAM_PROXY_PARTITION, { cache: false });
	return createStreamFetch((url, headers, method) =>
		net.request(streamRequestOptions(streamSession, url, headers, method))
	);
}

/** Registers the `app` scheme's handler: the bundled app and the stream proxy. */
function serveBundledApp(): void {
	const root = join(import.meta.dirname, '../app');
	filterAppRequests(session.defaultSession, APP_ORIGIN);
	protocol.handle(
		APP_SCHEME,
		createAppProtocolHandler({ root, policy: builtAppPolicy(root), fetchStream: streamFetch() })
	);
}

/**
 * In `just dev`, serves the stream proxy at `/stream` on the dev server's origin, so the player
 * plays real streams (`development-stream-proxy.ts`).
 */
function serveDevelopmentStreamProxy(origin: string): void {
	const fetchStream = streamFetch();
	filterAppRequests(session.defaultSession, origin);
	protocol.handle(
		'http',
		createDevelopmentRequestHandler({
			developmentOrigin: origin,
			proxy: (request) => proxyStream(request, fetchStream),
			passThrough: (request) => net.fetch(request, { bypassCustomProtocolHandlers: true })
		})
	);
}

/** Shows the system's save dialog over the window: the path chosen, or `undefined`. */
async function askWhereToSave(defaultPath: string): Promise<string | undefined> {
	const options = { defaultPath, properties: ['createDirectory' as const] };
	const result =
		mainWindow === undefined
			? await dialog.showSaveDialog(options)
			: await dialog.showSaveDialog(mainWindow, options);
	return result.canceled || result.filePath === '' ? undefined : result.filePath;
}

/** Shows the system's folder picker over `window`; the folder picked, `undefined` if cancelled. */
async function pickBackupFolder(window: BrowserWindow): Promise<string | undefined> {
	const picked = await dialog.showOpenDialog(window, {
		properties: ['openDirectory', 'createDirectory']
	});
	return picked.canceled ? undefined : picked.filePaths[0];
}

/** The app path's folder the release's build wrote in, or `undefined` in any other build. */
function readFeedBase(): string | undefined {
	try {
		return updateFeedBase(
			readFileSync(join(import.meta.dirname, '..', DOWNLOAD_CONFIGURATION_FILE), 'utf8')
		);
	} catch {
		return undefined;
	}
}

/** The app's updates, set up the first time the page asks. */
function desktopUpdates(): DesktopUpdates {
	if (updates === undefined) {
		const base = readFeedBase();
		updates = new DesktopUpdates(
			base === undefined ? undefined : electronUpdaterEngine(app, base),
			app.getVersion(),
			base ?? ''
		);
	}
	return updates;
}

/** Creates the window, and receives its page's messages. */
function openMainWindow(downloads: DownloadFiles): void {
	const window = createMainWindow({
		preloadPath: join(import.meta.dirname, '../preload/index.cjs'),
		dataFolder: app.getPath('userData'),
		devTools: !app.isPackaged,
		iconPath:
			process.platform === 'linux' ? join(import.meta.dirname, '..', WINDOW_ICON_FILE) : undefined
	});
	mainWindow = window;
	const contents = window.webContents;
	const closeHold = new CloseHold({
		notifyPage: () => {
			const message: AppClosingMessage = { type: 'appClosing', version: BRIDGE_VERSION };
			contents.send(CHANNELS.appClosing, message);
		},
		close: () => {
			window.close();
		}
	});
	window.on('close', (event) => {
		// A page that crashed or never loaded has nothing to finish.
		if (contents.isCrashed() || contents.isLoading()) return;
		if (closeHold.closeRequested()) event.preventDefault();
	});
	const stopReceiving = receivePageMessages(ipcMain, contents, pageOrigin, {
		deepLinksReady: () => {
			deepLinks.pageReady();
		},
		clearTrailerData: forgetTrailer,
		chooseDownloadTarget: (message) => downloads.choose(message.baseName),
		openDownloadFile: (message) => downloads.openFile(message.target, message.extension),
		writeDownloadFile: (message) => downloads.write(message.target, message.offset, message.bytes),
		finishDownloadFile: (message) => downloads.finish(message.target, message.subtitles),
		discardDownloadFile: (message) => downloads.discard(message.target),
		checkDownloadFile: (message) => downloads.check(message.target),
		backups: createBackupFolderHandler({
			dataFolder: app.getPath('userData'),
			pickFolder: () => pickBackupFolder(window)
		}),
		readyToClose: closeHold.pageReady,
		checkForUpdate: () => desktopUpdates().check(),
		downloadUpdate: (onProgress) => desktopUpdates().download(onProgress),
		installUpdate: () => {
			desktopUpdates().install();
		},
		windowBackground: (colour) => {
			followPageBackground(window, colour);
		}
	});
	contents.on('did-start-navigation', (details) => {
		if (details.isMainFrame && !details.isSameDocument) deepLinks.pageGone();
	});
	window.once('closed', () => {
		stopReceiving();
		mainWindow = undefined;
	});
	window.loadURL(`${pageOrigin}/`).catch((error: unknown) => {
		logError('could not load the app', error);
	});
}

/** Everything that runs once Electron is ready. */
async function start(): Promise<void> {
	setApplicationMenu(process.platform);
	lockPermissions(session.defaultSession);
	sendWebsiteReferrer(session.defaultSession);
	refuseResponseCookies(session.defaultSession);
	// The app may have quit with the trailer dialog open.
	void forgetTrailer();
	app.on('web-contents-created', (_event, contents) => {
		// The window's, and any other that should never exist.
		lockNavigation(contents, pageOrigin, openExternally);
	});
	if (developmentOrigin === undefined) serveBundledApp();
	else serveDevelopmentStreamProxy(developmentOrigin);
	const downloads = await DownloadFiles.open({
		dataFolder: app.getPath('userData'),
		downloadsFolder: app.getPath('downloads'),
		askWhereToSave
	});
	openMainWindow(downloads);
}

/** Registers `stargazing://` links with Windows, which reads them from the registry. */
function registerDeepLinkScheme(): void {
	if (process.platform !== 'win32' || !app.isPackaged) return;
	// `--` ends Chromium's switches, so nothing in a link can pass itself off as one.
	if (!app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, ['--'])) {
		logWarning('could not register stargazing:// links');
	}
}

if (app.requestSingleInstanceLock()) {
	const launchLink = deepLinkInArguments(process.argv);
	if (launchLink !== undefined) deepLinks.receive(launchLink);
	app.on('second-instance', (_event, launchArguments) => {
		focusMainWindow();
		const link = deepLinkInArguments(launchArguments);
		if (link !== undefined) deepLinks.receive(link);
	});
	app.on('open-url', (event, url) => {
		event.preventDefault();
		focusMainWindow();
		const link = parseDeepLink(url);
		if (link !== undefined) deepLinks.receive(link);
	});
	app.on('window-all-closed', () => {
		app.quit();
	});
	registerDeepLinkScheme();
	app
		.whenReady()
		.then(start)
		.catch((error: unknown) => {
			logError('could not start', error);
			app.exit(1);
		});
} else {
	// Another instance runs: it receives this launch's arguments through `second-instance`.
	app.quit();
}

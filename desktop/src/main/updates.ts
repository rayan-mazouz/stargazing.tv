/**
 * The desktop app's updates (`AGENTS.md`, Distribution and updates), on electron-updater: the app
 * asks for each step through the bridge, and this module checks the feed, downloads the release
 * and restarts into it. electron-updater verifies the SHA-512 the feed lists before installing,
 * and installs a downloaded release when the app quits.
 *
 * The feed is validated before anything is downloaded: its version must be a version greater
 * than the running one, and every file it names must be in that version's folder under the app
 * path (`download-origin.ts`); a feed that fails is refused as a whole. Updates only run in
 * packaged builds of a release.
 * @module
 */

import type {
	UpdateCheckReply,
	UpdateDownloadReply,
	UpdateError
} from '@stargazing/bridge/updates';
import { compareVersions, parseVersion, type Version } from '@stargazing/releases/version';
import { logError, logWarning } from './log.ts';

/** A file a feed names, as electron-updater reads it: a URL relative to the feed's. */
interface FeedFile {
	readonly url: string;
}

/** What a check found, as electron-updater reports it. */
export interface FeedInfo {
	readonly version: string;
	readonly files: readonly FeedFile[];
}

/** electron-updater, as this module drives it (a fake in tests). */
export interface UpdaterEngine {
	/** Reads the feed: its content, or `undefined` when the updater is inactive (not packaged). */
	readonly check: () => Promise<FeedInfo | undefined>;
	/** Downloads the release the last check read, and verifies it; rejects on any failure. */
	readonly download: () => Promise<void>;
	/** Quits, installs the downloaded release silently and starts it. */
	readonly quitAndInstall: () => void;
	/** Calls `listener` with the download's progress (0 to 100); returns the function that stops. */
	readonly onProgress: (listener: (percent: number) => void) => () => void;
}

/** A plain file name: what a release folder holds. */
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

/**
 * Whether `url`, relative to the feed in the folder at `base` (the app path's), is a file of
 * `version` there.
 */
export function isReleaseFile(url: string, base: string, version: Version): boolean {
	if (!URL.canParse(url, `${base}/`)) return false;
	const folder = new URL(`${base}/`);
	const resolved = new URL(url, folder);
	if (resolved.origin !== folder.origin || resolved.search !== '' || resolved.hash !== '') {
		return false;
	}
	const prefix = `${folder.pathname}${version}/`;
	return (
		resolved.pathname.startsWith(prefix) &&
		FILE_NAME_PATTERN.test(resolved.pathname.slice(prefix.length))
	);
}

/** What a feed means for the running version: nothing newer, a release to download, or refused. */
export type FeedVerdict =
	| { readonly kind: 'upToDate' }
	| { readonly kind: 'available'; readonly release: Version }
	| { readonly kind: 'invalid'; readonly reason: string };

/** Judges the feed `info` read from the folder at `base`, for the running version `current`. */
export function judgeFeed(info: FeedInfo, current: Version, base: string): FeedVerdict {
	const release = parseVersion(info.version);
	if (release === undefined) return { kind: 'invalid', reason: 'its version is not a version' };
	if (compareVersions(release, current) <= 0) return { kind: 'upToDate' };
	if (info.files.length === 0) return { kind: 'invalid', reason: 'it lists no file' };
	if (!info.files.every((file) => isReleaseFile(file.url, base, release))) {
		return { kind: 'invalid', reason: `it names a file outside the folder of ${release}` };
	}
	return { kind: 'available', release };
}

/** electron-updater's error code for a feed it couldn't read. */
function checkError(error: unknown): UpdateError {
	const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
	return typeof code === 'string' && code.startsWith('ERR_UPDATER_INVALID')
		? 'invalidFeed'
		: 'network';
}

/** The app's updates in the desktop shell. One per app; the app's window drives it. */
export class DesktopUpdates {
	readonly #engine: UpdaterEngine | undefined;
	readonly #current: Version | undefined;
	readonly #base: string;
	/** The release the last check found and accepted: the only one that may be downloaded. */
	#available: Version | undefined;
	#downloaded: Version | undefined;

	/**
	 * @param engine electron-updater, or `undefined` when this build has no updates.
	 * @param currentVersion The running app's version (`app.getVersion()`).
	 * @param base The app path's folder, the only place files may come from.
	 */
	constructor(engine: UpdaterEngine | undefined, currentVersion: string, base: string) {
		this.#engine = engine;
		this.#current = parseVersion(currentVersion);
		this.#base = base;
	}

	/** Checks the feed for a newer release. Never rejects. */
	async check(): Promise<UpdateCheckReply['result']> {
		const engine = this.#engine;
		const current = this.#current;
		if (engine === undefined || current === undefined)
			return { kind: 'failed', error: 'unavailable' };
		let info: FeedInfo | undefined;
		try {
			info = await engine.check();
		} catch (error) {
			logWarning(
				`could not check for updates (${error instanceof Error ? error.message : 'unknown error'})`
			);
			return { kind: 'failed', error: checkError(error) };
		}
		if (info === undefined) return { kind: 'failed', error: 'unavailable' };
		const verdict = judgeFeed(info, current, this.#base);
		switch (verdict.kind) {
			case 'upToDate':
				this.#available = undefined;
				return { kind: 'upToDate' };
			case 'available':
				this.#available = verdict.release;
				return { kind: 'available', release: verdict.release };
			case 'invalid':
				this.#available = undefined;
				logWarning(`refused the update feed: ${verdict.reason}`);
				return { kind: 'failed', error: 'invalidFeed' };
			default: {
				const unknown: never = verdict;
				return unknown;
			}
		}
	}

	/**
	 * Downloads the release the last check accepted, reporting its progress (0 to 1). Never
	 * rejects.
	 */
	async download(onProgress: (fraction: number) => void): Promise<UpdateDownloadReply['result']> {
		const engine = this.#engine;
		const release = this.#available;
		if (engine === undefined) return { kind: 'failed', error: 'unavailable' };
		if (release === undefined) return { kind: 'failed', error: 'invalidFeed' };
		if (this.#downloaded === release) return { kind: 'downloaded' };
		const stop = engine.onProgress((percent) => {
			onProgress(Math.min(1, Math.max(0, percent / 100)));
		});
		try {
			await engine.download();
			this.#downloaded = release;
			return { kind: 'downloaded' };
		} catch (error) {
			logError('could not download the update', error);
			return { kind: 'failed', error: 'download' };
		} finally {
			stop();
		}
	}

	/** Restarts into the downloaded release; does nothing when none is downloaded. */
	install(): void {
		if (this.#engine === undefined || this.#downloaded === undefined) {
			logWarning('asked to install an update that is not downloaded');
			return;
		}
		this.#engine.quitAndInstall();
	}
}

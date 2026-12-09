/**
 * Our own Capacitor plugin in the Android shell (`Shell`, in `app/android`), as the app calls it.
 * Capacitor is loaded on demand, and outside the Android app there is no plugin.
 * @module
 */

/**
 * The plugin's methods. Their answers come from native code: the app validates them
 * (`android-download-files.ts`), and a rejection carries one of `DOWNLOAD_FILE_ERRORS` as its
 * `code`.
 */
export interface AndroidShellPlugin {
	/** Clears the WebView's cookies and the storage of YouTube's and Google's sites. */
	readonly clearTrailerData: () => Promise<void>;
	/**
	 * Gets a partial download named `name` (a base name) ready in `Download/stargazing.tv/` for
	 * `extension`: `file` (the one being written, if any) when it has that extension, otherwise a
	 * new one, asking for the storage permission first on Android 9 and earlier.
	 */
	readonly openDownload: (options: {
		readonly name: string;
		readonly extension: string;
		readonly file?: string;
	}) => Promise<unknown>;
	/** Cuts the partial download `file` at `offset`, then writes `data` (base64) there. */
	readonly writeDownload: (options: {
		readonly file: string;
		readonly offset: number;
		readonly data: string;
	}) => Promise<unknown>;
	/** Publishes the whole download `file`, with `subtitles` beside it; answers its name. */
	readonly finishDownload: (options: {
		readonly file: string;
		readonly subtitles?: { readonly language: string; readonly text: string };
	}) => Promise<unknown>;
	/** Deletes the partial download `file`. */
	readonly discardDownload: (options: { readonly file: string }) => Promise<unknown>;
}

let plugin: Promise<AndroidShellPlugin | undefined> | undefined;

/** The plugin in the Android app, or `undefined` anywhere else (or if Capacitor can't load). */
export function androidShellPlugin(): Promise<AndroidShellPlugin | undefined> {
	plugin ??= loadPlugin();
	return plugin;
}

async function loadPlugin(): Promise<AndroidShellPlugin | undefined> {
	try {
		const { Capacitor, registerPlugin } = await import('@capacitor/core');
		if (Capacitor.getPlatform() !== 'android') return undefined;
		return registerPlugin<AndroidShellPlugin>('Shell');
	} catch {
		return undefined;
	}
}

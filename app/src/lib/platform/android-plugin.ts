/**
 * Our own Capacitor plugin in the Android shell (`Shell`, in `app/android`), as the app calls it.
 * Capacitor is loaded on demand, and outside the Android app there is no plugin.
 * @module
 */

/** The plugin's methods. */
export interface AndroidShellPlugin {
	/** Clears the WebView's cookies and the storage of YouTube's and Google's origins. */
	readonly clearTrailerData: () => Promise<void>;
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

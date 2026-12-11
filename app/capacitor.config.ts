/**
 * Capacitor's configuration for the Android app (`android/`): the package name, the app's name,
 * and where the static build is. `cap sync` copies it into the native project with the build.
 *
 * The WebView serves the bundled build from `https://localhost` (Capacitor's defaults, written
 * out because the stream proxy's URL and the content security policy's `'self'` depend on them).
 * There is deliberately no `server.url`, `cleartext` or `allowNavigation`: the app loads only its
 * bundled files and navigates nowhere else (see `docs/architecture/android.md`). WebView
 * debugging follows the build: on in debug builds, off in release builds (Capacitor's default
 * for `android.webContentsDebuggingEnabled`).
 *
 * Capacitor's HTTP and cookie plugins are disabled, so they never load: the page could otherwise
 * call `CapacitorHttp.request` for any URL, method and headers, past the content security policy
 * and the stream proxy's rules, and the cookie plugin would install a process-wide
 * `CookieHandler` that sends the WebView's cookies with every native connection. The WebView
 * draws edge to edge (enforced from Android 15): the app's frame keeps its content clear of the
 * system bars with the safe-area insets (`viewport-fit=cover` in `app.html`, the frame's padding
 * in `lib/shell/AppFrame.svelte`), so no native plugin touches them.
 * @module
 */

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
	appId: 'tv.stargazing.app',
	appName: 'stargazing.tv',
	webDir: 'build',
	server: { androidScheme: 'https', hostname: 'localhost' },
	plugins: {
		CapacitorHttp: { disabled: true },
		CapacitorCookies: { disabled: true }
	}
};

export default config;

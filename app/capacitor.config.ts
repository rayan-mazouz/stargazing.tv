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
 * @module
 */

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
	appId: 'tv.stargazing.app',
	appName: 'stargazing.tv',
	webDir: 'build',
	server: { androidScheme: 'https', hostname: 'localhost' }
};

export default config;

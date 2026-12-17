/**
 * Launching the desktop suite's app: `dist-e2e/` (the shell with the app's end-to-end build, from
 * `just build-desktop-e2e`), unpackaged, since the packages' fuses turn off the inspector
 * Playwright drives Electron's main process with, which is their purpose. Each launch gets its own
 * data folder. No request reaches a live service: every host name but the fake stream host's
 * (`*.stream.test`, mapped to this machine) fails to resolve, and TMDB and telescope's services
 * are answered by the app suite's fakes (`app/tests/`), after which the window loads again, past
 * the welcome screen (`app/tests/welcome.ts`).
 * @module
 */

import { fileURLToPath } from 'node:url';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import {
	EVERY_PROVIDER,
	routeStreamServices,
	type StreamServices
} from '../../app/tests/services/stream-services.ts';
import { routeTmdbFixtures } from '../../app/tests/tmdb-fixtures.ts';
import { skipWelcome } from '../../app/tests/welcome.ts';

/** The app the suite launches. */
export const APP = fileURLToPath(new URL('../dist-e2e', import.meta.url));

/**
 * Chromium's host resolution in the suite: the fake stream host, and nothing else. The rules apply
 * to an address as well as a name: this machine's own (the tests' tunnel) is left out of them.
 */
const HOST_RESOLVER_RULES =
	'--host-resolver-rules=MAP *.stream.test 127.0.0.1, EXCLUDE 127.0.0.1, MAP * ~NOTFOUND';

/** Arguments that launch the app with `dataFolder` as its data folder. */
export function launchArguments(dataFolder: string, ...extra: string[]): string[] {
	return [APP, `--user-data-dir=${dataFolder}`, HOST_RESOLVER_RULES, ...extra];
}

/** The environment of a launch: the test's, without development mode. */
export function launchEnvironment(): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const [name, value] of Object.entries(process.env)) {
		if (value !== undefined && name !== 'STARGAZING_DEVELOPMENT_SERVER') environment[name] = value;
	}
	return environment;
}

/** A launched app and its window. */
export interface LaunchedApp {
	readonly application: ElectronApplication;
	readonly page: Page;
}

/**
 * Launches the app with its data in `dataFolder`, with TMDB and telescope's services faked as
 * `services` says, and Chromium's switches `extra`, and returns it once its window loaded with
 * them.
 */
export async function launchApp(
	dataFolder: string,
	services: StreamServices = { providers: EVERY_PROVIDER },
	extra: readonly string[] = []
): Promise<LaunchedApp> {
	const application = await _electron.launch({
		args: launchArguments(dataFolder, ...extra),
		env: launchEnvironment()
	});
	const page = await application.firstWindow();
	// The window's page routes; Electron's browser context doesn't.
	await routeTmdbFixtures(page);
	await skipWelcome(page);
	await routeStreamServices(page, services);
	await page.reload();
	return { application, page };
}

/** Problems the page reports from now on: policy violations, uncaught errors, console errors. */
export async function watchHealth(page: Page): Promise<string[]> {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		// A failed request's message names no address: its location does.
		const { url } = message.location();
		problems.push(`console: ${message.text()}${url === '' ? '' : ` (${url})`}`);
	});
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			// eslint-disable-next-line no-console -- reports the violation to the console listener above
			console.error(`policy violation: ${event.violatedDirective} ${event.blockedURI}`);
		});
	});
	// Reload, so the page runs again with the listeners in place from its very start.
	await page.reload();
	return problems;
}

/**
 * Where the desktop app's updates come from (`AGENTS.md`, Security): the download bucket's origin,
 * and in it the app path's folder, which holds the feeds and every release file. The app path is
 * a secret of the release (`DOWNLOAD_APP_PATH`): the release's build writes it into the bundled
 * app (`download.json`, `scripts/bundle.ts`), and a build without it has no updates. A test keeps
 * the origin equal to the app's `PUBLIC_DOWNLOAD_ORIGIN` in production.
 * @module
 */

import { appPathSchema, releaseBaseUrl } from '@stargazing/releases/app-path';
import * as v from 'valibot';

/** The download bucket's origin. */
export const DOWNLOAD_ORIGIN = 'https://download.stargazing.tv';

/** The file of the bundled app that holds the app path, written by the release's build. */
export const DOWNLOAD_CONFIGURATION_FILE = 'download.json';

/** The content of {@link DOWNLOAD_CONFIGURATION_FILE}. */
export const downloadConfigurationSchema = v.strictObject({ appPath: appPathSchema });

/**
 * The URL of the app path's folder, from the content of {@link DOWNLOAD_CONFIGURATION_FILE}
 * (`undefined` when the build has none, or an invalid one: no updates).
 */
export function updateFeedBase(configuration: string | undefined): string | undefined {
	if (configuration === undefined) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(configuration);
	} catch {
		return undefined;
	}
	const result = v.safeParse(downloadConfigurationSchema, parsed);
	return result.success ? releaseBaseUrl(DOWNLOAD_ORIGIN, result.output.appPath) : undefined;
}

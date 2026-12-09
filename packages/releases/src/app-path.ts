/**
 * The app path: the long random folder of the download bucket that holds every release file,
 * `release.json` and the update feeds (`{download origin}/{app path}/...`), so the downloads are
 * unlisted: only installed apps (which have it built in, for their updates) and the website
 * (which finds it through an invite pointer, `invite-pointer.ts`) know it. It is a CI secret
 * (`DOWNLOAD_APP_PATH`), never printed, never in the repository.
 * @module
 */

import * as v from 'valibot';

/** 32 to 128 URL-safe characters: `openssl rand -hex 32` makes one. */
export const APP_PATH_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

/** A valid app path. */
export const appPathSchema = v.pipe(
	v.string(),
	v.regex(APP_PATH_PATTERN, 'expected 32 to 128 letters, digits, dashes or underscores'),
	v.brand('AppPath')
);

/** An app path that passed {@link appPathSchema}. */
export type AppPath = v.InferOutput<typeof appPathSchema>;

/** `text` as an {@link AppPath}, or `undefined` when it isn't one. */
export function parseAppPath(text: string): AppPath | undefined {
	const result = v.safeParse(appPathSchema, text);
	return result.success ? result.output : undefined;
}

/** The URL of the app path's folder in the bucket at `origin`, without a trailing slash. */
export function releaseBaseUrl(origin: string, appPath: AppPath): string {
	return `${origin}/${appPath}`;
}

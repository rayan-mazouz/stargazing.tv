/**
 * electron-updater's provider for the download bucket's feeds: its generic provider, without the
 * random `noCache` query it adds to every feed request. Cloudflare's cache key includes the query
 * string, so that query would make every update check miss the edge cache and read R2, whose reads
 * past the free allowance are billed (`AGENTS.md`, External services). The feeds are cached at the
 * edge by our Cache Rule and purged by each release, so a plain request is never stale for long.
 * The app path in the folder's address is a secret: messages leave it out (`maskedText`).
 * @module
 */

import type { UpdateInfo } from 'electron-updater';
import {
	parseUpdateInfo,
	Provider,
	resolveFiles,
	type ProviderRuntimeOptions
} from 'electron-updater/out/providers/Provider';

/** The address of the feed `channelFile` in the folder at `base`, with no query string. */
export function feedUrl(base: URL, channelFile: string): URL {
	const url = new URL(channelFile, base);
	url.search = '';
	url.hash = '';
	return url;
}

/** The folder at `base` as a base URL: with its trailing slash, so files resolve inside it. */
export function folderUrl(base: string): URL {
	return new URL(base.endsWith('/') ? base : `${base}/`);
}

/**
 * electron-updater's message, as text without the app path (the path of `feedBase`): its errors
 * quote the addresses they failed on.
 */
export function maskedText(message: unknown, feedBase: string): string {
	const text = message instanceof Error ? message.message : String(message);
	const appPath = new URL(feedBase).pathname.replaceAll('/', '');
	return appPath === '' ? text : text.replaceAll(appPath, '{app path}');
}

/** A provider class reading the feeds in the folder at `base` (the app path's folder). */
export function feedProviderAt(
	base: string
): new (
	options: unknown,
	updater: unknown,
	runtimeOptions: ProviderRuntimeOptions
) => Provider<UpdateInfo> {
	const folder = folderUrl(base);
	return class FeedProvider extends Provider<UpdateInfo> {
		constructor(_options: unknown, _updater: unknown, runtimeOptions: ProviderRuntimeOptions) {
			super(runtimeOptions);
		}

		override async getLatestVersion(): Promise<UpdateInfo> {
			const channelFile = `${this.getDefaultChannelName()}.yml`;
			const url = feedUrl(folder, channelFile);
			return parseUpdateInfo(await this.httpRequest(url), channelFile, url);
		}

		override resolveFiles(updateInfo: UpdateInfo): ReturnType<typeof resolveFiles> {
			return resolveFiles(updateInfo, folder);
		}
	};
}

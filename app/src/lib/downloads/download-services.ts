/**
 * What the download engine fetches with in the app: the streams module's lookup and segment
 * lists, the stream proxy for every file of a stream host (through `fetch`, which the worker
 * gives: its one `POST` goes through the page), and the player's subtitle files. Each worker
 * keeps its own provider history, as the player does for the page.
 * @module
 */

import { fetchSubtitleFile } from '#lib/player/subtitles/subtitle-file.ts';
import type { StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure } from '#lib/result.ts';
import { workerMediaSupport } from '#lib/streams/decoding.ts';
import { fetchListedSubtitles } from '#lib/streams/fetch-subtitle-list.ts';
import { fetchMediaSegments } from '#lib/streams/media-segments.ts';
import { ProviderHistory } from '#lib/streams/provider-history.ts';
import { lookUpStreams } from '#lib/streams/stream-lookup.ts';
import type { DownloadServices } from './download-engine.ts';
import { fetchMediaFile } from './media-fetch.ts';

/** The engine's services in the downloads worker, reaching stream hosts with `fetch`. */
export function createDownloadServices(fetch: StreamHostFetch): DownloadServices {
	const history = new ProviderHistory();
	const support = workerMediaSupport();
	return {
		lookUp: async (media, hints, signal, audioLanguage) => {
			if (support === undefined) return failure({ kind: 'unsupported' });
			return lookUpStreams(media, {
				hints,
				signal,
				support,
				history,
				fetch,
				audioLanguage
			});
		},
		fetchMediaSegments: (url, headerSet, signal) =>
			fetchMediaSegments(url, headerSet, fetch, signal),
		fetchMediaFile: (file, signal) => fetchMediaFile(file, fetch, signal),
		fetchListedSubtitles,
		fetchSubtitleFile
	};
}

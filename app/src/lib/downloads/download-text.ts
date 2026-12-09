/**
 * What the interface says about a download: why one failed, and where one stands, through the
 * i18n layer.
 * @module
 */

import { formatPercent } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import type { DownloadFailure } from './download-error.ts';
import type { Download } from './downloads-state.svelte.ts';

/** Why a download failed, as a sentence. */
export function failureText(failure: DownloadFailure): string {
	switch (failure) {
		case 'notFound':
			return m.downloads_failure_not_found();
		case 'notAired':
			return m.downloads_failure_not_aired();
		case 'unsupported':
			return m.downloads_failure_unsupported();
		case 'unavailable':
			return m.downloads_failure_unavailable();
		case 'network':
			return m.downloads_failure_network();
		case 'folderMissing':
			return m.downloads_failure_folder_missing();
		case 'full':
			return m.downloads_failure_full();
		case 'denied':
			return m.downloads_failure_denied();
		case 'writeFailed':
			return m.downloads_failure_write_failed();
		case 'failed':
			return m.downloads_failure_failed();
		default: {
			const unhandled: never = failure;
			return unhandled;
		}
	}
}

/** How far `download` got, as a percentage. */
export function percentText(download: Download): string {
	return formatPercent(Math.floor(download.fraction * 100));
}

/** Where `download` stands, as the Downloads page says it. */
export function statusText(download: Download): string {
	switch (download.status) {
		case 'queued':
			return m.downloads_status_waiting();
		case 'running':
			return m.downloads_status_downloading({ percent: percentText(download) });
		case 'paused':
			return m.downloads_status_paused({ percent: percentText(download) });
		case 'failed':
			return m.downloads_status_failed({ reason: failureText(download.failure ?? 'failed') });
		case 'finished':
			return m.downloads_status_finished({ name: download.savedName ?? download.title.name });
		default: {
			const unhandled: never = download.status;
			return unhandled;
		}
	}
}

/** Where `download` stands, as a title's Download button says it. */
export function buttonText(download: Download): string {
	switch (download.status) {
		case 'queued':
			return m.downloads_button_waiting();
		case 'running':
			return m.downloads_button_downloading({ percent: percentText(download) });
		case 'paused':
			return m.downloads_button_paused();
		case 'failed':
			return m.downloads_button_failed();
		case 'finished':
			return m.downloads_button_finished();
		default: {
			const unhandled: never = download.status;
			return unhandled;
		}
	}
}

/** The name a download goes by in announcements: the title, and the episode's numbers. */
export function downloadName(download: Download): string {
	if (download.media.kind === 'movie') return download.title.name;
	const numbers = m.library_episode({
		season: String(download.media.season),
		episode: String(download.media.episode)
	});
	return `${download.title.name} ${numbers}`;
}

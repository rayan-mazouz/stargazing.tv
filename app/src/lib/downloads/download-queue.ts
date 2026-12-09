/**
 * The queue of downloads (AGENTS.md, Downloads): at most {@link MAXIMUM_RUNNING_DOWNLOADS} run at
 * once, the others wait their turn in the order they were added. A running or waiting download
 * can be paused; a paused or failed one goes back to the queue, and resumes where it stopped.
 * The list is bounded, so stored downloads can't grow without limit. Pure, so it is tested alone.
 * @module
 */

/**
 * Where a download stands: `queued` (waiting for its turn), `running`, `paused` by the user,
 * `failed` (see its error; it can be retried), or `finished` (the file is saved).
 */
export type DownloadStatus = 'queued' | 'running' | 'paused' | 'failed' | 'finished';

/** How many downloads run at once. */
export const MAXIMUM_RUNNING_DOWNLOADS = 2;

/** The most downloads the list holds: finished ones are removed by hand to add more. */
export const MAXIMUM_DOWNLOADS = 100;

/** The downloads to start now, from all of them in the order they were added. */
export function downloadsToStart<Download extends { readonly status: DownloadStatus }>(
	downloads: readonly Download[]
): readonly Download[] {
	const running = downloads.filter((download) => download.status === 'running').length;
	const free = Math.max(0, MAXIMUM_RUNNING_DOWNLOADS - running);
	return downloads.filter((download) => download.status === 'queued').slice(0, free);
}

/** Whether a download in `status` can be paused: it runs, or waits to. */
export function canPause(status: DownloadStatus): boolean {
	return status === 'running' || status === 'queued';
}

/** Whether a download in `status` can be resumed (or retried): it was paused, or failed. */
export function canResume(status: DownloadStatus): boolean {
	return status === 'paused' || status === 'failed';
}

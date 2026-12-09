/**
 * Tests of the download queue's rules.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { canPause, canResume, downloadsToStart, type DownloadStatus } from './download-queue.ts';

function downloads(...statuses: DownloadStatus[]): { id: number; status: DownloadStatus }[] {
	return statuses.map((status, id) => ({ id, status }));
}

describe('downloadsToStart', () => {
	it('starts the oldest queued downloads, two at most', () => {
		expect(downloadsToStart(downloads('queued', 'queued', 'queued')).map(({ id }) => id)).toEqual([
			0, 1
		]);
	});

	it('fills only the free slots, whatever comes before', () => {
		const list = downloads('finished', 'running', 'paused', 'queued', 'failed', 'queued');
		expect(downloadsToStart(list).map(({ id }) => id)).toEqual([3]);
		expect(downloadsToStart(downloads('running', 'running', 'queued'))).toEqual([]);
		expect(downloadsToStart(downloads('paused', 'failed', 'finished'))).toEqual([]);
	});
});

describe('canPause and canResume', () => {
	it('pause what runs or waits, and resume what was paused or failed', () => {
		const statuses: DownloadStatus[] = ['queued', 'running', 'paused', 'failed', 'finished'];
		expect(statuses.filter(canPause)).toEqual(['queued', 'running']);
		expect(statuses.filter(canResume)).toEqual(['paused', 'failed']);
	});
});

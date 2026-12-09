/**
 * Tests of how a download's errors come down to the failures the Downloads page says.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { downloadFailureOf } from './download-error.ts';

describe('downloadFailureOf', () => {
	it('says nothing of a download that was only stopped', () => {
		expect(downloadFailureOf({ kind: 'aborted' })).toBeUndefined();
		expect(downloadFailureOf({ kind: 'stream', error: { kind: 'aborted' } })).toBeUndefined();
	});

	it('names why no stream could be downloaded', () => {
		expect(downloadFailureOf({ kind: 'stream', error: { kind: 'notAired' } })).toBe('notAired');
		expect(downloadFailureOf({ kind: 'stream', error: { kind: 'notFound' } })).toBe('notFound');
		expect(downloadFailureOf({ kind: 'stream', error: { kind: 'timeout' } })).toBe('network');
		expect(downloadFailureOf({ kind: 'stream', error: { kind: 'playbackFailed' } })).toBe(
			'unavailable'
		);
		expect(downloadFailureOf({ kind: 'unreadableMedia' })).toBe('unsupported');
	});

	it('names why a file of the stream, or the download’s own file, failed', () => {
		expect(downloadFailureOf({ kind: 'media', error: 'network' })).toBe('network');
		expect(downloadFailureOf({ kind: 'media', error: 'tooLarge' })).toBe('unavailable');
		expect(downloadFailureOf({ kind: 'file', error: { kind: 'missing' } })).toBe('folderMissing');
		expect(downloadFailureOf({ kind: 'file', error: { kind: 'full' } })).toBe('full');
		expect(downloadFailureOf({ kind: 'file', error: { kind: 'shorter' } })).toBe('writeFailed');
		expect(downloadFailureOf({ kind: 'failed' })).toBe('failed');
	});
});

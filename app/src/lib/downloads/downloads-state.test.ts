/**
 * Tests of the downloads state: adding through the shell's choice, the queue of two, pausing and
 * resuming from the saved point, finishing with the subtitles, failing, cancelling (the partial
 * file deleted once the run stops), dropping a finished download whose file is gone (and nothing
 * else), and the list read back after a restart.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { fixedClock } from '#lib/clock.ts';
import type { StorageError } from '#lib/library/library-database.ts';
import type { DownloadFiles, FinishedFile } from '#lib/platform/download-files.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { DownloadJob } from './download-engine.ts';
import type { DownloadError, DownloadFileError } from './download-error.ts';
import type { FileOperation } from './download-messages.ts';
import type { ResumePoint } from './download-order.ts';
import {
	DownloadsState,
	type DownloadItem,
	type DownloadRunner,
	type DownloadStore
} from './downloads-state.svelte.ts';
import { DOWNLOAD_FORMAT } from './stored-download.ts';

function movie(id: number): DownloadItem {
	return {
		media: { kind: 'movie', id: tmdbId(id) },
		title: { kind: 'movie', id: tmdbId(id), name: `Movie ${String(id)}` },
		year: 2010,
		episodeName: undefined,
		posterPath: undefined,
		runtime: seconds(5400),
		episodePlace: undefined,
		titleNames: undefined
	};
}

/** The settings' subtitle languages, both off. */
const NO_SUBTITLES = { subtitleLanguage: undefined, animeSubtitleLanguage: undefined };

const POINT: ResumePoint = {
	provider: 'Light',
	variant: { width: 1920, height: 1080, bandwidth: 8_000_000 },
	extension: 'mp4',
	videoSegments: 10,
	audioSegments: 10,
	written: 5,
	offset: 5000,
	fragments: 4
};

/**
 * A shell that records what it is asked, choosing `target-<name>` unless `cancelChoice`, and
 * answering whether a finished file exists from `present` (by file; a failure for any other).
 */
class FakeFiles implements DownloadFiles {
	readonly encoding = 'bytes';
	cancelChoice = false;
	readonly calls: unknown[][] = [];
	readonly present = new Map<string, Result<boolean, DownloadFileError>>();

	choose(baseName: string): Promise<Result<string | undefined, DownloadFileError>> {
		this.calls.push(['choose', baseName]);
		return Promise.resolve(success(this.cancelChoice ? undefined : `target-${baseName}`));
	}
	open(target: string, extension: string): Promise<Result<string, DownloadFileError>> {
		this.calls.push(['open', target, extension]);
		return Promise.resolve(success(`file-${target}`));
	}
	write(): Promise<Result<undefined, DownloadFileError>> {
		return Promise.resolve(success(undefined));
	}
	finish(file: string, subtitles: unknown): Promise<Result<string, DownloadFileError>> {
		this.calls.push(['finish', file, subtitles]);
		return Promise.resolve(success('Movie.mp4'));
	}
	discard(file: string): Promise<Result<undefined, DownloadFileError>> {
		this.calls.push(['discard', file]);
		return Promise.resolve(success(undefined));
	}
	forget(target: string): Promise<Result<undefined, DownloadFileError>> {
		this.calls.push(['forget', target]);
		return Promise.resolve(success(undefined));
	}
	exists({ target, file, name }: FinishedFile): Promise<Result<boolean, DownloadFileError>> {
		this.calls.push(['exists', target, file, name]);
		return Promise.resolve(this.present.get(file) ?? failure({ kind: 'failed' }));
	}
}

/** One run the fake runner holds: its job, its page handlers, and how to end it. */
interface HeldRun {
	readonly job: DownloadJob;
	readonly file: (operation: FileOperation) => Promise<Result<undefined, DownloadFileError>>;
	readonly progress: (point: ResumePoint, fraction: number) => void;
	readonly end: (result: Result<undefined, DownloadError>) => void;
}

/** A runner whose runs end when the test says; a stopped run ends `aborted`. */
class FakeRunner implements DownloadRunner {
	readonly runs = new Map<string, HeldRun>();
	readonly stopped: string[] = [];

	run(
		id: string,
		job: DownloadJob,
		_encoding: string,
		handlers: Pick<HeldRun, 'file' | 'progress'>
	): Promise<Result<undefined, DownloadError>> {
		return new Promise((resolve) => {
			this.runs.set(id, { job, ...handlers, end: resolve });
		});
	}
	stop(id: string): void {
		this.stopped.push(id);
		this.runs.get(id)?.end(failure({ kind: 'aborted' }));
	}
}

class FakeStore implements DownloadStore {
	readonly records = new Map<string, unknown>();
	readAll(): Promise<Result<ReadonlyMap<string, unknown>, StorageError>> {
		return Promise.resolve(success(new Map(this.records)));
	}
	write(key: string, record: unknown): Promise<Result<undefined, StorageError>> {
		this.records.set(key, record);
		return Promise.resolve(success(undefined));
	}
	delete(keys: readonly string[]): Promise<Result<undefined, StorageError>> {
		for (const key of keys) this.records.delete(key);
		return Promise.resolve(success(undefined));
	}
}

async function setUp(store = new FakeStore()): Promise<{
	state: DownloadsState;
	files: FakeFiles;
	runner: FakeRunner;
	store: FakeStore;
}> {
	const files = new FakeFiles();
	const runner = new FakeRunner();
	const state = await DownloadsState.open({
		files,
		store: success(store),
		runner,
		clock: fixedClock('2026-12-09T12:00:00Z')
	});
	return { state, files, runner, store };
}

/** Lets the promises queued so far settle. */
async function settle(): Promise<void> {
	for (let round = 0; round < 10; round += 1) await Promise.resolve();
}

function idOf(state: DownloadsState, media: StreamMedia): string {
	const download = state.downloadOf(media);
	if (download === undefined) expect.unreachable('a download');
	return download.id;
}

describe('DownloadsState', () => {
	it('asks the shell where to save, and adds nothing when the user cancels', async () => {
		const { state, files } = await setUp();
		files.cancelChoice = true;
		expect(await state.add(movie(1), NO_SUBTITLES, 'original', 'en')).toEqual({
			ok: true,
			value: undefined
		});
		expect(state.downloads).toEqual([]);
		expect(files.calls).toEqual([['choose', 'Movie 1 (2010)']]);
	});

	it('runs two downloads at once, the third when one is paused', async () => {
		const { state, runner } = await setUp();
		for (const id of [1, 2, 3]) await state.add(movie(id), NO_SUBTITLES, 'original', 'en');
		expect(state.downloads.map((download) => download.status)).toEqual([
			'running',
			'running',
			'queued'
		]);
		const first = idOf(state, movie(1).media);
		state.pause(first);
		await settle();
		expect(runner.stopped).toEqual([first]);
		expect(state.downloads.map((download) => download.status)).toEqual([
			'paused',
			'running',
			'running'
		]);
	});

	it('resumes a paused download from where it stopped', async () => {
		const { state, runner } = await setUp();
		await state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(state, movie(1).media);
		runner.runs.get(id)?.progress(POINT, 0.25);
		state.pause(id);
		await settle();
		runner.runs.delete(id);
		state.resume(id);
		expect(state.downloads[0]?.status).toBe('running');
		expect(runner.runs.get(id)?.job.resume).toEqual(POINT);
		expect(state.downloads[0]?.fraction).toBe(0.25);
	});

	it('runs a download paused and resumed at once only once its first run ended', async () => {
		const { state, runner } = await setUp();
		await state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(state, movie(1).media);
		const first = runner.runs.get(id);
		// A run that takes its time to stop.
		runner.stop = (stopped) => {
			runner.stopped.push(stopped);
		};
		state.pause(id);
		state.resume(id);
		expect(state.downloads[0]?.status).toBe('queued');
		expect(runner.runs.get(id)).toBe(first);
		first?.end(failure({ kind: 'aborted' }));
		await settle();
		expect(state.downloads[0]?.status).toBe('running');
		expect(runner.runs.get(id)).not.toBe(first);
	});

	it('finishes a download with its subtitles, and announces it', async () => {
		const { state, files, runner } = await setUp();
		await state.add(
			movie(1),
			{ subtitleLanguage: 'en', animeSubtitleLanguage: 'es' },
			'englishDub',
			'en'
		);
		const id = idOf(state, movie(1).media);
		const run = runner.runs.get(id);
		if (run === undefined) expect.unreachable('a run');
		expect([run.job.subtitles, run.job.audio]).toEqual([
			{ subtitleLanguage: 'en', animeSubtitleLanguage: 'es' },
			'englishDub'
		]);
		await run.file({ kind: 'open', extension: 'mp4' });
		await run.file({ kind: 'subtitles', language: 'en', text: '1\r\n' });
		run.end(success(undefined));
		await settle();
		expect(files.calls).toContainEqual([
			'finish',
			'file-target-Movie 1 (2010)',
			{ language: 'en', text: '1\r\n' }
		]);
		expect(state.downloads[0]).toMatchObject({
			status: 'finished',
			fraction: 1,
			savedName: 'Movie.mp4'
		});
		expect(state.lastEvent?.kind).toBe('finished');
	});

	it('keeps why a download failed, and tries again', async () => {
		const { state, runner } = await setUp();
		await state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(state, movie(1).media);
		runner.runs.get(id)?.end(failure({ kind: 'file', error: { kind: 'full' } }));
		await settle();
		expect(state.downloads[0]).toMatchObject({ status: 'failed', failure: 'full' });
		expect(state.lastEvent?.kind).toBe('failed');
		state.resume(id);
		expect(state.downloads[0]).toMatchObject({ status: 'running', failure: undefined });
	});

	it('deletes the partial file of a cancelled download once its run stops', async () => {
		const { state, files, runner, store } = await setUp();
		await state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(state, movie(1).media);
		await runner.runs.get(id)?.file({ kind: 'open', extension: 'mp4' });
		state.remove(id);
		await settle();
		expect(runner.stopped).toEqual([id]);
		expect(state.downloads).toEqual([]);
		expect(files.calls).toContainEqual(['discard', 'file-target-Movie 1 (2010)']);
		expect(store.records.size).toBe(0);
	});

	it('forgets the target of a download removed before it opened its file', async () => {
		const { state, files } = await setUp();
		for (const id of [1, 2, 3]) await state.add(movie(id), NO_SUBTITLES, 'original', 'en');
		const running = idOf(state, movie(1).media);
		const queued = idOf(state, movie(3).media);
		state.remove(running);
		state.remove(queued);
		await settle();
		// The waiting one at once, the running one once its run stopped.
		expect(files.calls.filter(([call]) => call === 'forget' || call === 'discard')).toEqual([
			['forget', 'target-Movie 3 (2010)'],
			['forget', 'target-Movie 1 (2010)']
		]);
	});

	it('drops a finished download whose file is gone, and keeps every other', async () => {
		const { state, files, runner, store } = await setUp();
		for (const id of [1, 2, 3, 4, 5, 6]) await state.add(movie(id), NO_SUBTITLES, 'original', 'en');
		const ids = [1, 2, 3, 4, 5, 6].map((id) => idOf(state, movie(id).media));
		const [gone, present, unknown, paused, failed, running] = ids;
		/** Ends the run of download `id` with `result`, after it opened its file. */
		async function end(id: string | undefined, result: Result<undefined, DownloadError>) {
			const run = runner.runs.get(id ?? '');
			if (run === undefined) expect.unreachable('a run');
			await run.file({ kind: 'open', extension: 'mp4' });
			run.end(result);
			await settle();
		}
		await end(gone, success(undefined));
		await end(present, success(undefined));
		await end(unknown, success(undefined));
		state.pause(paused ?? '');
		await settle();
		await end(failed, failure({ kind: 'file', error: { kind: 'full' } }));
		expect(state.downloads.map((download) => download.status)).toEqual([
			'finished',
			'finished',
			'finished',
			'paused',
			'failed',
			'running'
		]);
		files.present.set('file-target-Movie 1 (2010)', success(false));
		files.present.set('file-target-Movie 2 (2010)', success(true));
		files.present.set('file-target-Movie 3 (2010)', failure({ kind: 'denied' }));
		files.calls.length = 0;

		await state.checkFinished();
		await settle();

		// Only the finished ones are asked about, by the file and name each kept.
		expect(files.calls.filter(([call]) => call === 'exists')).toEqual([
			['exists', 'target-Movie 1 (2010)', 'file-target-Movie 1 (2010)', 'Movie.mp4'],
			['exists', 'target-Movie 2 (2010)', 'file-target-Movie 2 (2010)', 'Movie.mp4'],
			['exists', 'target-Movie 3 (2010)', 'file-target-Movie 3 (2010)', 'Movie.mp4']
		]);
		expect(state.downloads.map((download) => download.id)).toEqual([
			present,
			unknown,
			paused,
			failed,
			running
		]);
		expect(store.records.has(gone ?? '')).toBe(false);
		expect(store.records.size).toBe(5);
		// The shell forgets its target; nothing is deleted.
		expect(files.calls.filter(([call]) => call !== 'exists')).toEqual([
			['forget', 'target-Movie 1 (2010)']
		]);
	});

	it('forgets the target of a finished download removed by hand, leaving its file', async () => {
		const { state, files, runner } = await setUp();
		await state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(state, movie(1).media);
		await runner.runs.get(id)?.file({ kind: 'open', extension: 'mp4' });
		runner.runs.get(id)?.end(success(undefined));
		await settle();
		files.calls.length = 0;
		state.remove(id);
		await settle();
		expect(state.downloads).toEqual([]);
		expect(files.calls).toEqual([['forget', 'target-Movie 1 (2010)']]);
	});

	it('reads the list back, restarting what ran and setting aside what it cannot read', async () => {
		const first = await setUp();
		await first.state.add(movie(1), NO_SUBTITLES, 'original', 'en');
		const id = idOf(first.state, movie(1).media);
		first.runner.runs.get(id)?.progress(POINT, 0.5);
		await settle();
		first.store.records.set('broken', {
			format: DOWNLOAD_FORMAT.name,
			version: 0,
			value: { id: 'broken' }
		});
		first.store.records.set('other', { format: 'stargazing.download', version: 7, value: {} });
		const second = await setUp(first.store);
		expect(second.state.unreadable).toBe(2);
		expect(second.state.downloads[0]?.status).toBe('running');
		expect(second.runner.runs.get(id)?.job.resume).toEqual(POINT);
		second.state.clearUnreadable();
		await settle();
		expect([...first.store.records.keys()]).toEqual([id]);
	});
});

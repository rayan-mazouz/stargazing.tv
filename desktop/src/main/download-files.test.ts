/**
 * Tests of the download writer over a temporary folder: the save dialog's choice, writing at
 * offsets (cutting what follows, refusing to leave a gap), changing extension, two downloads under
 * one name, finishing under a free name with the subtitles beside it, never over a file,
 * discarding, targets kept across launches, checking whether a finished file is still there, and
 * the targets the page can't use.
 * @module
 */

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DownloadFiles, DOWNLOAD_TARGETS_FILE, moveWithoutReplacing } from './download-files.ts';

let root: string;
let data: string;
let downloads: string;
/** What the save dialog answers next: a path, or `undefined` for Cancel. */
let dialogAnswer: string | undefined;
let dialogAsked: string | undefined;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), 'stargazing-downloads-'));
	data = join(root, 'data');
	downloads = join(root, 'Downloads');
	await Promise.all([mkdir(data), mkdir(downloads)]);
	dialogAnswer = undefined;
	dialogAsked = undefined;
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

function writer(): Promise<DownloadFiles> {
	return DownloadFiles.open({
		dataFolder: data,
		downloadsFolder: downloads,
		askWhereToSave: (defaultPath) => {
			dialogAsked = defaultPath;
			return Promise.resolve(dialogAnswer);
		}
	});
}

/** Chooses `path` in the dialog for `baseName`, and returns the target. */
async function chosen(
	files: DownloadFiles,
	path: string,
	baseName = 'Inception (2010)'
): Promise<string> {
	dialogAnswer = path;
	const answer = await files.choose(baseName);
	if (answer.type !== 'downloadDone' || answer.value === undefined) expect.unreachable('a target');
	return answer.value;
}

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

/** The answer of a check that found the file there, or not. */
const checked = (exists: boolean): unknown => ({ type: 'downloadChecked', version: 0, exists });

/** The answer of a check that couldn't tell. */
const CHECK_FAILED = { type: 'downloadFailed', version: 0, error: 'missing' };

describe('DownloadFiles', () => {
	it('asks in the Downloads folder, and answers a cancel as such', async () => {
		const files = await writer();
		expect(await files.choose('Inception (2010)')).toStrictEqual({
			type: 'downloadCancelled',
			version: 0
		});
		expect(dialogAsked).toBe(join(downloads, 'Inception (2010)'));
	});

	it('writes chunks at their offsets into a partial file, then names it', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Inception (2010).mp4'));
		expect((await files.openFile(target, 'mp4')).type).toBe('downloadDone');
		expect((await files.write(target, 0, bytes(1, 2, 3))).type).toBe('downloadDone');
		expect((await files.write(target, 3, bytes(4, 5))).type).toBe('downloadDone');
		expect(await readdir(downloads)).toStrictEqual(['Inception (2010).mp4.partial']);
		// Resuming at 2 cuts what came after it.
		expect((await files.write(target, 2, bytes(9))).type).toBe('downloadDone');
		expect(await files.finish(target, undefined)).toStrictEqual({
			type: 'downloadDone',
			version: 0,
			value: 'Inception (2010).mp4'
		});
		expect([...(await readFile(join(downloads, 'Inception (2010).mp4')))]).toStrictEqual([1, 2, 9]);
		expect(await readdir(downloads)).toStrictEqual(['Inception (2010).mp4']);
	});

	it('refuses to write past the end of the partial file, or once it is gone', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'ts');
		await files.write(target, 0, bytes(1, 2));
		expect(await files.write(target, 5, bytes(3))).toStrictEqual({
			type: 'downloadFailed',
			version: 0,
			error: 'shorter'
		});
		await rm(join(downloads, 'Movie.ts.partial'));
		expect((await files.write(target, 0, bytes(1))).type === 'downloadFailed').toBe(true);
		// Opening again starts a new, empty partial file.
		await files.openFile(target, 'ts');
		expect((await files.write(target, 0, bytes(7))).type).toBe('downloadDone');
	});

	it('starts a new partial file when the extension changes', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'ts');
		await files.write(target, 0, bytes(1, 2));
		await files.openFile(target, 'mp4');
		expect(await readdir(downloads)).toStrictEqual(['Movie.mp4.partial']);
		// Opening with the same extension keeps what was written.
		await files.write(target, 0, bytes(5, 6));
		await files.openFile(target, 'mp4');
		expect([...(await readFile(join(downloads, 'Movie.mp4.partial')))]).toStrictEqual([5, 6]);
	});

	it('writes two downloads saved under one name apart', async () => {
		const files = await writer();
		const first = await chosen(files, join(downloads, 'Movie.mp4'));
		const second = await chosen(files, join(downloads, 'Movie.mp4'));
		await files.openFile(first, 'mp4');
		await files.openFile(second, 'mp4');
		await files.write(first, 0, bytes(1, 1));
		await files.write(second, 0, bytes(2));
		expect((await readdir(downloads)).toSorted()).toStrictEqual([
			'Movie (2).mp4.partial',
			'Movie.mp4.partial'
		]);
		// Opened again (a resume), each keeps its own partial file.
		await files.openFile(second, 'mp4');
		await files.write(second, 1, bytes(2));
		expect((await files.finish(second, undefined)).type).toBe('downloadDone');
		expect((await files.finish(first, undefined)).type).toBe('downloadDone');
		expect([...(await readFile(join(downloads, 'Movie.mp4')))]).toStrictEqual([2, 2]);
		expect([...(await readFile(join(downloads, 'Movie (2).mp4')))]).toStrictEqual([1, 1]);
	});

	it('moves past a video name taken while its subtitles name is free', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'ts');
		await files.write(target, 0, bytes(1));
		// The name is taken after the download opened its file: finishing must not replace it.
		await writeFile(join(downloads, 'Movie.ts'), 'mine');
		const answer = await files.finish(target, { language: 'fr', text: '1\r\n' });
		expect(answer).toStrictEqual({ type: 'downloadDone', version: 0, value: 'Movie (2).ts' });
		expect(await readFile(join(downloads, 'Movie.ts'), 'utf8')).toBe('mine');
		expect((await readdir(downloads)).toSorted()).toStrictEqual([
			'Movie (2).fr.srt',
			'Movie (2).ts',
			'Movie.ts'
		]);
	});

	it('finishes under a free name, never overwriting, with the subtitles beside it', async () => {
		await writeFile(join(downloads, 'Movie.mp4'), 'mine');
		await writeFile(join(downloads, 'Movie (2).en.srt'), 'mine too');
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'mp4');
		await files.write(target, 0, bytes(1));
		const answer = await files.finish(target, { language: 'en', text: '1\r\n' });
		expect(answer).toStrictEqual({ type: 'downloadDone', version: 0, value: 'Movie (3).mp4' });
		expect((await readdir(downloads)).toSorted()).toStrictEqual([
			'Movie (2).en.srt',
			'Movie (3).en.srt',
			'Movie (3).mp4',
			'Movie.mp4'
		]);
		expect(await readFile(join(downloads, 'Movie.mp4'), 'utf8')).toBe('mine');
		expect(await readFile(join(downloads, 'Movie (3).en.srt'), 'utf8')).toBe('1\r\n');
		// A finished target takes no more writes.
		expect((await files.write(target, 0, bytes(1))).type).toBe('downloadFailed');
		expect((await files.openFile(target, 'mp4')).type).toBe('downloadFailed');
	});

	it('discards the partial file and forgets the target', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'mp4');
		await files.write(target, 0, bytes(1));
		expect((await files.discard(target)).type).toBe('downloadDone');
		expect(await readdir(downloads)).toStrictEqual([]);
		expect((await files.openFile(target, 'mp4')).type).toBe('downloadFailed');
	});

	it('forgets a target discarded before it opened a file', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		expect((await files.discard(target)).type).toBe('downloadDone');
		const targets: unknown = JSON.parse(await readFile(join(data, DOWNLOAD_TARGETS_FILE), 'utf8'));
		expect(targets).toMatchObject({ targets: [] });
		expect((await files.openFile(target, 'mp4')).type).toBe('downloadFailed');
	});

	it('keeps its targets across launches, and ignores an invalid file of them', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'mp4');
		const relaunched = await writer();
		expect((await relaunched.write(target, 0, bytes(1))).type).toBe('downloadDone');
		await writeFile(join(data, DOWNLOAD_TARGETS_FILE), '{"format":"other"}');
		const reset = await writer();
		expect((await reset.write(target, 0, bytes(1))).type).toBe('downloadFailed');
	});

	it('refuses targets it never gave', async () => {
		const files = await writer();
		const unknown = '7d444840-9dc0-11d1-b245-5ffdce74fad2';
		expect((await files.openFile(unknown, 'mp4')).type).toBe('downloadFailed');
		expect((await files.write(unknown, 0, bytes(1))).type).toBe('downloadFailed');
		expect((await files.finish(unknown, undefined)).type).toBe('downloadFailed');
		expect((await files.check(unknown)).type).toBe('downloadFailed');
		expect(await readdir(downloads)).toStrictEqual([]);
	});

	it('tells whether a finished file is still there, only looking', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		// Not finished: nothing to check.
		expect(await files.check(target)).toStrictEqual(CHECK_FAILED);
		await files.openFile(target, 'mp4');
		await files.write(target, 0, bytes(1));
		await files.finish(target, { language: 'en', text: '1\r\n' });
		expect(await files.check(target)).toStrictEqual(checked(true));
		// The finished file's name is kept across launches.
		expect(await (await writer()).check(target)).toStrictEqual(checked(true));
		await rm(join(downloads, 'Movie.mp4'));
		expect(await files.check(target)).toStrictEqual(checked(false));
		// Nothing written, nothing deleted: the subtitles stay.
		expect(await readdir(downloads)).toStrictEqual(['Movie.en.srt']);
		// A folder gone (a drive unplugged looks the same) can't tell.
		await rm(downloads, { recursive: true });
		expect(await files.check(target)).toStrictEqual(CHECK_FAILED);
	});

	it('forgets a finished target discarded, leaving its file', async () => {
		const files = await writer();
		const target = await chosen(files, join(downloads, 'Movie'));
		await files.openFile(target, 'ts');
		await files.write(target, 0, bytes(1));
		await files.finish(target, undefined);
		expect((await files.discard(target)).type).toBe('downloadDone');
		expect(await readdir(downloads)).toStrictEqual(['Movie.ts']);
		expect(await files.check(target)).toStrictEqual(CHECK_FAILED);
	});

	it('refuses a kept finished name that is a path', async () => {
		const target = '7d444840-9dc0-11d1-b245-5ffdce74fad2';
		await writeFile(join(downloads, 'Movie.mp4'), 'mine');
		for (const saved of ['../Downloads/Movie.mp4', join(downloads, 'Movie.mp4'), 'Movie.exe']) {
			await writeFile(
				join(data, DOWNLOAD_TARGETS_FILE),
				JSON.stringify({
					format: 'stargazing-download-targets',
					version: 0,
					targets: [{ target, folder: data, name: 'Movie', saved }]
				})
			);
			expect(await (await writer()).check(target), saved).toStrictEqual(CHECK_FAILED);
		}
		// The same file, named plainly, is found.
		await writeFile(
			join(data, DOWNLOAD_TARGETS_FILE),
			JSON.stringify({
				format: 'stargazing-download-targets',
				version: 0,
				targets: [{ target, folder: downloads, name: 'Movie', saved: 'Movie.mp4' }]
			})
		);
		expect(await (await writer()).check(target)).toStrictEqual(checked(true));
	});
});

describe('moveWithoutReplacing', () => {
	it('names the file, leaving nothing under its old name', async () => {
		await writeFile(join(downloads, 'a.partial'), 'new');
		expect(await moveWithoutReplacing(join(downloads, 'a.partial'), join(downloads, 'a'))).toBe(
			true
		);
		expect(await readdir(downloads)).toStrictEqual(['a']);
		expect(await readFile(join(downloads, 'a'), 'utf8')).toBe('new');
	});

	it('leaves both files as they are when the name is taken', async () => {
		await writeFile(join(downloads, 'a.partial'), 'new');
		await writeFile(join(downloads, 'a'), 'mine');
		expect(await moveWithoutReplacing(join(downloads, 'a.partial'), join(downloads, 'a'))).toBe(
			false
		);
		expect(await readFile(join(downloads, 'a'), 'utf8')).toBe('mine');
		expect(await readFile(join(downloads, 'a.partial'), 'utf8')).toBe('new');
	});
});

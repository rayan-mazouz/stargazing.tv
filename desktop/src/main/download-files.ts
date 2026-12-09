/**
 * Writing downloads (`AGENTS.md`, Downloads): the app's engine makes the file, the main process
 * only writes it where the user chose. Choosing opens the system's save dialog and remembers the
 * folder and name under a random target id; the page then names only the target, never a path,
 * so it can't write anywhere else. The extension comes from a fixed list once the app knows the
 * stream's container. Chunks go to `<name>.<extension>.partial`, cut at their offset first so an
 * interrupted download resumes cleanly; once whole, the file takes its name (numbered, never
 * overwriting a file), with its subtitles beside it. Targets are kept in `download-targets.json`
 * in the app's data folder, so a download resumes after a restart. Every failure is an answer.
 * @module
 */

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { BRIDGE_VERSION } from '@stargazing/bridge/contract';
import type { VideoExtension } from '@stargazing/bridge/download-names';
import type {
	DownloadAnswer,
	DownloadFileErrorKind,
	DownloadSubtitles
} from '@stargazing/bridge/downloads';
import * as v from 'valibot';
import { logError, logWarning } from './log.ts';

/** The file the targets are kept in, in the app's data folder. */
export const DOWNLOAD_TARGETS_FILE = 'download-targets.json';

/** The file's format name and version (`AGENTS.md`, Formats). */
const TARGETS_FORMAT = 'stargazing-download-targets';
const TARGETS_VERSION = 0;

/**
 * The most targets kept: twice the app's list of downloads, so only targets the app forgot (its
 * storage cleared) are ever dropped, the oldest first.
 */
export const MAXIMUM_TARGETS = 200;

/** How many numbered names ("Name (2)" to "Name (99)") are tried when a name is taken. */
const MAXIMUM_COPY_NUMBER = 99;

/** The extensions the dialog's name may end with, which the download's own replaces. */
const TYPED_EXTENSION = /\.(?:mp4|ts|m4v|mkv)$/i;

const targetSchema = v.strictObject({
	target: v.pipe(v.string(), v.uuid()),
	folder: v.pipe(v.string(), v.minLength(1)),
	name: v.pipe(v.string(), v.minLength(1)),
	extension: v.optional(v.picklist(['mp4', 'ts']))
});

const targetsFileSchema = v.strictObject({
	format: v.literal(TARGETS_FORMAT),
	version: v.literal(TARGETS_VERSION),
	targets: v.pipe(v.array(targetSchema), v.maxLength(MAXIMUM_TARGETS))
});

/** A place the user chose: the folder, the name without extension, and the extension once known. */
type Target = v.InferOutput<typeof targetSchema>;

/** What the writer needs from Electron, apart so tests run without it. */
export interface DownloadFilesOptions {
	/** The app's data folder, which keeps {@link DOWNLOAD_TARGETS_FILE}. */
	readonly dataFolder: string;
	/** The system's Downloads folder, where the dialog opens. */
	readonly downloadsFolder: string;
	/** Shows the system's save dialog at `defaultPath`: the path chosen, or `undefined`. */
	readonly askWhereToSave: (defaultPath: string) => Promise<string | undefined>;
}

const DONE: DownloadAnswer = { type: 'downloadDone', version: BRIDGE_VERSION };

function failed(error: DownloadFileErrorKind): DownloadAnswer {
	return { type: 'downloadFailed', version: BRIDGE_VERSION, error };
}

/** The answer a file system error comes to. */
function answerFor(error: unknown): DownloadAnswer {
	const code = error instanceof Error && 'code' in error ? error.code : undefined;
	switch (code) {
		case 'ENOENT':
		case 'ENOTDIR':
			return failed('missing');
		case 'ENOSPC':
		case 'EDQUOT':
		case 'EFBIG':
			return failed('full');
		case 'EACCES':
		case 'EPERM':
		case 'EROFS':
			return failed('denied');
		default:
			logError('could not write a download', error);
			return failed('failed');
	}
}

/** Whether something exists at `path` (a broken link counts). */
async function exists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch {
		return false;
	}
}

/** The partial file of `target`, which has its extension. */
function partialPath(target: Target, extension: VideoExtension): string {
	return join(target.folder, `${target.name}.${extension}.partial`);
}

/** Writes `text` to `path` whole or not at all: a `.partial` file, then renamed. */
async function writeAtomically(path: string, text: string): Promise<void> {
	const partial = `${path}.partial`;
	await writeFile(partial, text);
	await rename(partial, path);
}

/** The writer of downloaded files. */
export class DownloadFiles {
	readonly #options: DownloadFilesOptions;
	readonly #targets: Target[];
	/** Writes of the targets' file, one after the other. */
	#saving: Promise<void> = Promise.resolve();

	private constructor(options: DownloadFilesOptions, targets: Target[]) {
		this.#options = options;
		this.#targets = targets;
	}

	/** The writer, with the targets kept from earlier launches (none if their file is unreadable). */
	static async open(options: DownloadFilesOptions): Promise<DownloadFiles> {
		const file = join(options.dataFolder, DOWNLOAD_TARGETS_FILE);
		let targets: Target[] = [];
		try {
			const parsed = v.safeParse(targetsFileSchema, JSON.parse(await readFile(file, 'utf8')));
			if (parsed.success) targets = parsed.output.targets;
			else logWarning(`ignored an invalid ${DOWNLOAD_TARGETS_FILE}`);
		} catch (error) {
			if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
				logWarning(`ignored an unreadable ${DOWNLOAD_TARGETS_FILE}`);
			}
		}
		return new DownloadFiles(options, targets);
	}

	/** Asks where to save a download named `baseName` (already validated). */
	async choose(baseName: string): Promise<DownloadAnswer> {
		const chosen = await this.#options.askWhereToSave(
			join(this.#options.downloadsFolder, baseName)
		);
		if (chosen === undefined) return { type: 'downloadCancelled', version: BRIDGE_VERSION };
		const name = basename(chosen).replace(TYPED_EXTENSION, '');
		const target: Target = {
			target: randomUUID(),
			folder: dirname(chosen),
			name: name === '' ? baseName : name
		};
		this.#targets.push(target);
		this.#targets.splice(0, Math.max(0, this.#targets.length - MAXIMUM_TARGETS));
		try {
			await this.#save();
		} catch (error) {
			// Not remembered, the target would be lost on the next launch: no download without it.
			await this.#forget(target.target).catch(() => undefined);
			return answerFor(error);
		}
		return { type: 'downloadDone', version: BRIDGE_VERSION, value: target.target };
	}

	/**
	 * Gets the partial file of `id` ready for `extension`: kept when it has it, otherwise the
	 * other one is deleted and an empty one created.
	 */
	async openFile(id: string, extension: VideoExtension): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target === undefined) return failed('missing');
		try {
			if (target.extension !== undefined && target.extension !== extension) {
				await unlink(partialPath(target, target.extension)).catch(() => undefined);
			}
			this.#replace({ ...target, extension });
			await this.#save();
			const handle = await open(partialPath(target, extension), 'a');
			await handle.close();
			return DONE;
		} catch (error) {
			return answerFor(error);
		}
	}

	/** Cuts the partial file of `id` at `offset`, then writes `bytes` there. */
	async write(id: string, offset: number, bytes: Uint8Array): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target?.extension === undefined) return failed('missing');
		try {
			// Opened without creating it: a partial file that disappeared is missing, not empty.
			const handle = await open(partialPath(target, target.extension), constants.O_RDWR);
			try {
				const { size } = await handle.stat();
				if (size < offset) return failed('shorter');
				if (size > offset) await handle.truncate(offset);
				let written = 0;
				while (written < bytes.byteLength) {
					const { bytesWritten } = await handle.write(
						bytes,
						written,
						bytes.byteLength - written,
						offset + written
					);
					written += bytesWritten;
				}
			} finally {
				await handle.close();
			}
			return DONE;
		} catch (error) {
			return answerFor(error);
		}
	}

	/**
	 * Gives the whole file of `id` its name, the first of "Name", "Name (2)", … that is free (for
	 * the subtitles' name too), saves `subtitles` beside it, and forgets the target. Answers the
	 * file's name.
	 */
	async finish(id: string, subtitles: DownloadSubtitles | undefined): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target?.extension === undefined) return failed('missing');
		const extension = target.extension;
		try {
			const stem = await this.#freeStem(target, extension, subtitles?.language);
			if (stem === undefined) return failed('failed');
			if (subtitles !== undefined) {
				const path = join(target.folder, `${stem}.${subtitles.language}.srt`);
				// Subtitles that can't be written leave the video without them, nothing more.
				await writeAtomically(path, subtitles.text).catch((error: unknown) => {
					logError('could not save the subtitles of a download', error);
				});
			}
			const name = `${stem}.${extension}`;
			await rename(partialPath(target, extension), join(target.folder, name));
			await this.#forget(id);
			return { type: 'downloadDone', version: BRIDGE_VERSION, value: name };
		} catch (error) {
			return answerFor(error);
		}
	}

	/** Deletes the partial file of `id`, if any, and forgets the target. */
	async discard(id: string): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target === undefined) return DONE;
		try {
			if (target.extension !== undefined) {
				await unlink(partialPath(target, target.extension)).catch((error: unknown) => {
					if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
				});
			}
			await this.#forget(id);
			return DONE;
		} catch (error) {
			return answerFor(error);
		}
	}

	/** The first stem whose video (and subtitles of `language`) names are free. */
	async #freeStem(
		target: Target,
		extension: VideoExtension,
		language: string | undefined
	): Promise<string | undefined> {
		for (let number = 1; number <= MAXIMUM_COPY_NUMBER; number += 1) {
			const stem = number === 1 ? target.name : `${target.name} (${String(number)})`;
			const taken =
				(await exists(join(target.folder, `${stem}.${extension}`))) ||
				(language !== undefined && (await exists(join(target.folder, `${stem}.${language}.srt`))));
			if (!taken) return stem;
		}
		return undefined;
	}

	#target(id: string): Target | undefined {
		return this.#targets.find((target) => target.target === id);
	}

	#replace(target: Target): void {
		const index = this.#targets.findIndex((each) => each.target === target.target);
		if (index >= 0) this.#targets[index] = target;
	}

	async #forget(id: string): Promise<void> {
		const index = this.#targets.findIndex((target) => target.target === id);
		if (index >= 0) this.#targets.splice(index, 1);
		await this.#save();
	}

	/** Writes the targets' file, after any write still going on. */
	#save(): Promise<void> {
		const text = JSON.stringify({
			format: TARGETS_FORMAT,
			version: TARGETS_VERSION,
			targets: this.#targets
		});
		const file = join(this.#options.dataFolder, DOWNLOAD_TARGETS_FILE);
		this.#saving = this.#saving.catch(() => undefined).then(() => writeAtomically(file, text));
		return this.#saving;
	}
}

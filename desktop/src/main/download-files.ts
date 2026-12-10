/**
 * Writing downloads (`AGENTS.md`, Downloads): the app's engine makes the file, the main process
 * only writes it where the user chose. Choosing opens the system's save dialog and remembers the
 * folder and name under a random target id; the page then names only the target, never a path,
 * so it can't write anywhere else. The extension comes from a fixed list once the app knows the
 * stream's container. Chunks go to a partial file of its own (`<name>.<extension>.partial`,
 * numbered when two downloads share a name), cut at their offset first so an interrupted
 * download resumes cleanly; once whole, the file takes its name (numbered, never overwriting a
 * file), with its subtitles beside it, and the target keeps that name, so the page can ask whether
 * the finished file is still there (a look, never a write) until it forgets the download. Targets
 * are kept in `download-targets.json` in the app's data folder, so a download resumes after a
 * restart. Every failure is an answer.
 * @module
 */

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { BRIDGE_VERSION } from '@stargazing/bridge/contract';
import type { VideoExtension } from '@stargazing/bridge/download-names';
import type {
	DownloadAnswer,
	DownloadCheckAnswer,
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

/**
 * The errors of `link` on a file system without hard links (FAT and exFAT drives answer `EPERM`),
 * where a file is named by `rename` instead.
 */
const HARD_LINKS_UNSUPPORTED: ReadonlySet<unknown> = new Set([
	'EPERM',
	'ENOTSUP',
	'EOPNOTSUPP',
	'ENOSYS'
]);

/** The extensions the dialog's name may end with, which the download's own replaces. */
const TYPED_EXTENSION = /\.(?:mp4|ts|m4v|mkv)$/i;

/** A partial file's name: a plain name in the target's folder, never a path. */
const PARTIAL_NAME = /^[^/\\]+\.(?:mp4|ts)\.partial$/;

/** A finished file's name: a plain name in the target's folder, never a path. */
const SAVED_NAME = /^[^/\\]+\.(?:mp4|ts)$/;

const targetSchema = v.strictObject({
	target: v.pipe(v.string(), v.uuid()),
	folder: v.pipe(v.string(), v.minLength(1)),
	name: v.pipe(v.string(), v.minLength(1)),
	file: v.optional(
		v.strictObject({
			extension: v.picklist(['mp4', 'ts']),
			partial: v.pipe(v.string(), v.regex(PARTIAL_NAME))
		})
	),
	saved: v.optional(v.pipe(v.string(), v.regex(SAVED_NAME)))
});

const targetsFileSchema = v.strictObject({
	format: v.literal(TARGETS_FORMAT),
	version: v.literal(TARGETS_VERSION),
	targets: v.pipe(v.array(targetSchema), v.maxLength(MAXIMUM_TARGETS))
});

/**
 * A place the user chose: the folder and the name without extension; once the extension is known,
 * the partial file being written; once finished, the name the file took instead.
 */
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

/** The error a file system error comes to. */
function errorKindOf(error: unknown): DownloadFileErrorKind {
	switch (codeOf(error)) {
		case 'ENOENT':
		case 'ENOTDIR':
			return 'missing';
		case 'ENOSPC':
		case 'EDQUOT':
		case 'EFBIG':
			return 'full';
		case 'EACCES':
		case 'EPERM':
		case 'EROFS':
			return 'denied';
		default:
			return 'failed';
	}
}

/** The answer a file system error comes to. */
function answerFor(error: unknown): DownloadAnswer {
	const kind = errorKindOf(error);
	if (kind === 'failed') logError('could not write a download', error);
	return failed(kind);
}

/** The answer to a check that couldn't tell whether the file is there. */
function checkFailed(error: DownloadFileErrorKind): DownloadCheckAnswer {
	return { type: 'downloadFailed', version: BRIDGE_VERSION, error };
}

/** The code of a file system error, if it has one. */
function codeOf(error: unknown): unknown {
	return error instanceof Error && 'code' in error ? error.code : undefined;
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

/** `name`, or its copy `number` ("Name (2)") past the first. */
function numbered(name: string, number: number): string {
	return number === 1 ? name : `${name} (${String(number)})`;
}

/** Deletes `path`, if it is there. */
async function deleteIfThere(path: string): Promise<void> {
	try {
		await unlink(path);
	} catch (error) {
		if (codeOf(error) !== 'ENOENT') throw error;
	}
}

/**
 * Gives the file at `from` the name `to`, unless something has that name already: answers whether
 * it did. A hard link fails when the name is taken, so no file is ever replaced, even one that
 * appears at that moment; without hard links (FAT and exFAT drives), the name is checked, then
 * the file renamed, the narrowest window Node offers.
 */
export async function moveWithoutReplacing(from: string, to: string): Promise<boolean> {
	try {
		await link(from, to);
	} catch (error) {
		if (codeOf(error) === 'EEXIST') return false;
		if (!HARD_LINKS_UNSUPPORTED.has(codeOf(error))) throw error;
		if (await exists(to)) return false;
		await rename(from, to);
		return true;
	}
	// The file has its name already: a partial name left behind is only clutter.
	await unlink(from).catch((error: unknown) => {
		logWarning(`could not delete a moved file: ${String(codeOf(error))}`);
	});
	return true;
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
	 * Gets the partial file of `id` ready for `extension`: kept when it has it and is still there,
	 * otherwise the other one is deleted and a new, empty one created under a name no other file
	 * has.
	 */
	async openFile(id: string, extension: VideoExtension): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target === undefined || target.saved !== undefined) return failed('missing');
		try {
			const file = target.file;
			if (file?.extension === extension && (await exists(join(target.folder, file.partial)))) {
				return DONE;
			}
			if (file !== undefined) await deleteIfThere(join(target.folder, file.partial));
			const partial = await this.#createPartial(target, extension);
			if (partial === undefined) return failed('failed');
			this.#replace({ ...target, file: { extension, partial } });
			try {
				await this.#save();
			} catch (error) {
				// Not remembered, the file would be lost on the next launch: no file without it.
				this.#replace({ target: target.target, folder: target.folder, name: target.name });
				await deleteIfThere(join(target.folder, partial)).catch(() => undefined);
				throw error;
			}
			return DONE;
		} catch (error) {
			return answerFor(error);
		}
	}

	/** Cuts the partial file of `id` at `offset`, then writes `bytes` there. */
	async write(id: string, offset: number, bytes: Uint8Array): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target?.file === undefined) return failed('missing');
		try {
			// Opened without creating it: a partial file that disappeared is missing, not empty.
			const handle = await open(join(target.folder, target.file.partial), constants.O_RDWR);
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
	 * the subtitles' name too), saves `subtitles` beside it, and keeps that name under the target
	 * instead of the partial file. Answers the file's name.
	 */
	async finish(id: string, subtitles: DownloadSubtitles | undefined): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target?.file === undefined) return failed('missing');
		const { folder } = target;
		const { extension, partial } = target.file;
		try {
			let stem: string | undefined;
			for (let number = 1; number <= MAXIMUM_COPY_NUMBER && stem === undefined; number += 1) {
				const candidate = numbered(target.name, number);
				if (
					subtitles !== undefined &&
					(await exists(join(folder, `${candidate}.${subtitles.language}.srt`)))
				) {
					continue;
				}
				const moved = await moveWithoutReplacing(
					join(folder, partial),
					join(folder, `${candidate}.${extension}`)
				);
				if (moved) stem = candidate;
			}
			if (stem === undefined) return failed('failed');
			if (subtitles !== undefined) await this.#saveSubtitles(folder, stem, subtitles);
			const saved = `${stem}.${extension}`;
			this.#replace({ target: target.target, folder, name: target.name, saved });
			// The file has its name: a target whose name isn't kept on disk only can't be checked
			// after a restart, and a check that can't tell leaves the download listed.
			await this.#save().catch((error: unknown) => {
				logError('could not keep the name of a finished download', error);
			});
			return { type: 'downloadDone', version: BRIDGE_VERSION, value: saved };
		} catch (error) {
			return answerFor(error);
		}
	}

	/** Deletes the partial file of `id`, if any, and forgets the target. A finished file stays. */
	async discard(id: string): Promise<DownloadAnswer> {
		const target = this.#target(id);
		if (target === undefined) return DONE;
		try {
			if (target.file !== undefined) await deleteIfThere(join(target.folder, target.file.partial));
			await this.#forget(id);
			return DONE;
		} catch (error) {
			return answerFor(error);
		}
	}

	/**
	 * Whether the finished file of `id` is still in its folder: only looks, never writes. Answers a
	 * failure when that can't be told: a target that isn't finished or isn't ours, or a folder
	 * that can't be read or is gone (a drive unplugged looks the same as a folder deleted, so
	 * neither makes the file count as gone).
	 */
	async check(id: string): Promise<DownloadCheckAnswer> {
		const target = this.#target(id);
		if (target?.saved === undefined) return checkFailed('missing');
		try {
			if (!(await stat(target.folder)).isDirectory()) return checkFailed('missing');
		} catch (error) {
			return checkFailed(errorKindOf(error));
		}
		try {
			await lstat(join(target.folder, target.saved));
			return { type: 'downloadChecked', version: BRIDGE_VERSION, exists: true };
		} catch (error) {
			if (codeOf(error) === 'ENOENT') {
				return { type: 'downloadChecked', version: BRIDGE_VERSION, exists: false };
			}
			const kind = errorKindOf(error);
			if (kind === 'failed') logError('could not check a download', error);
			return checkFailed(kind);
		}
	}

	/**
	 * Creates an empty partial file of `target` for `extension`, under the first numbered name no
	 * file has (two downloads saved under one name write apart). Answers its name.
	 */
	async #createPartial(target: Target, extension: VideoExtension): Promise<string | undefined> {
		for (let number = 1; number <= MAXIMUM_COPY_NUMBER; number += 1) {
			const name = `${numbered(target.name, number)}.${extension}.partial`;
			try {
				const handle = await open(join(target.folder, name), 'wx');
				await handle.close();
				return name;
			} catch (error) {
				if (codeOf(error) !== 'EEXIST') throw error;
			}
		}
		return undefined;
	}

	/**
	 * Saves `subtitles` as `<stem>.<language>.srt` in `folder`, whole or not at all. Subtitles that
	 * can't be saved leave the video without them, nothing more.
	 */
	async #saveSubtitles(folder: string, stem: string, subtitles: DownloadSubtitles): Promise<void> {
		const path = join(folder, `${stem}.${subtitles.language}.srt`);
		const partial = `${path}.partial`;
		try {
			await writeFile(partial, subtitles.text);
			if (!(await moveWithoutReplacing(partial, path))) {
				logWarning('the subtitles of a download found their name taken');
				await deleteIfThere(partial);
			}
		} catch (error) {
			logError('could not save the subtitles of a download', error);
			await deleteIfThere(partial).catch(() => undefined);
		}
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

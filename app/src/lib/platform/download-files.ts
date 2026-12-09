/**
 * Writing downloads through the shell (AGENTS.md, Downloads): the app's engine makes the file,
 * the shell only writes it. The desktop shell writes where its save dialog says, the Android shell
 * into `Download/stargazing.tv/`; both write a partial file first and name it once whole. Every
 * answer is validated before the app trusts it, and every failure is a value. Outside the shells
 * there is nothing to write with.
 * @module
 */

import type { VideoExtension } from '@stargazing/bridge/download-names';
import type { DownloadSubtitles } from '@stargazing/bridge/downloads';
import type { Result } from '#lib/result.ts';
import type { DownloadFileError } from '#lib/downloads/download-error.ts';
import type { ChunkEncoding, FileChunk } from '#lib/downloads/download-messages.ts';
import { androidDownloadFiles } from './android-download-files.ts';
import { androidShellPlugin } from './android-plugin.ts';
import { desktopShell } from './desktop-bridge.ts';

/** What the shell offers to write downloads. */
export interface DownloadFiles {
	/** How chunks cross to the shell. */
	readonly encoding: ChunkEncoding;
	/**
	 * Where to save a download named `baseName`: the target the shell keeps for it (the place the
	 * user chose in the desktop's save dialog), or `undefined` when the user cancelled.
	 */
	choose(baseName: string): Promise<Result<string | undefined, DownloadFileError>>;
	/**
	 * Gets a partial file of `target` ready for `extension`: `file` (the one being written, if
	 * any) when it has that extension, otherwise a new one. Resolves with the file to write.
	 */
	open(
		target: string,
		extension: VideoExtension,
		file: string | undefined
	): Promise<Result<string, DownloadFileError>>;
	/** Cuts `file` at `offset`, then writes `chunk` there. */
	write(
		file: string,
		offset: number,
		chunk: FileChunk
	): Promise<Result<undefined, DownloadFileError>>;
	/** Gives the whole `file` its name, with `subtitles` beside it; resolves with that name. */
	finish(
		file: string,
		subtitles: DownloadSubtitles | undefined
	): Promise<Result<string, DownloadFileError>>;
	/** Deletes the partial `file`, and forgets its target. */
	discard(file: string): Promise<Result<undefined, DownloadFileError>>;
	/** Forgets `target`, for which no file was opened (its download removed before it began). */
	forget(target: string): Promise<Result<undefined, DownloadFileError>>;
}

/** The shell's download writer, or `undefined` outside the shells. */
export async function shellDownloadFiles(): Promise<DownloadFiles | undefined> {
	const desktop = desktopShell(globalThis);
	if (desktop !== undefined) return desktop.downloadFiles;
	const plugin = await androidShellPlugin();
	return plugin === undefined ? undefined : androidDownloadFiles(plugin.shell);
}

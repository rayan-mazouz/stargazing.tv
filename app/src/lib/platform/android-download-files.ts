/**
 * The Android shell's download writer, as the app uses it: our plugin writes into
 * `Download/stargazing.tv/` (a pending `MediaStore` item on Android 10 and later, a `.partial`
 * file with the storage permission on Android 9 and earlier), so there is nothing to choose: the
 * target is the base name. A finished download is found again by its file (the `MediaStore` id,
 * on Android 10 and later) and the name it took (the file's, on Android 9 and earlier). A plugin
 * call carries JSON, so a chunk crosses as base64 text, encoded
 * in the downloads worker: Capacitor offers no binary path to a plugin, and base64 in one call per
 * MiB costs a third more bytes and a few copies, against a native write that takes far longer.
 * Every answer and failure of the plugin is validated.
 * @module
 */

import { DOWNLOAD_FILE_ERRORS } from '@stargazing/bridge/downloads';
import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';
import type { DownloadFileError } from '#lib/downloads/download-error.ts';
import type { AndroidShellPlugin } from './android-plugin.ts';
import type { DownloadFiles } from './download-files.ts';

/** A file the plugin names: a `MediaStore` id, or a file name in the downloads folder. */
const fileSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(256));

const openedSchema = v.object({ file: fileSchema });
const finishedSchema = v.object({ name: v.pipe(v.string(), v.minLength(1), v.maxLength(256)) });
const checkedSchema = v.object({ exists: v.boolean() });
const rejectionSchema = v.object({ code: v.picklist(DOWNLOAD_FILE_ERRORS) });

/** The failure a rejection of the plugin comes to. */
function failureOf(error: unknown): Result<never, DownloadFileError> {
	const rejection = v.safeParse(rejectionSchema, error);
	return failure({ kind: rejection.success ? rejection.output.code : 'failed' });
}

/** Calls the plugin and validates its answer with `schema`. */
async function call<Answer>(
	schema: v.GenericSchema<unknown, Answer>,
	request: () => Promise<unknown>
): Promise<Result<Answer, DownloadFileError>> {
	try {
		const answer = v.safeParse(schema, await request());
		return answer.success ? success(answer.output) : failure({ kind: 'failed' });
	} catch (error) {
		return failureOf(error);
	}
}

/** The download writer of the Android shell's `plugin`. */
export function androidDownloadFiles(plugin: AndroidShellPlugin): DownloadFiles {
	const nothing = v.unknown();
	return {
		encoding: 'base64',
		choose: (baseName) => Promise.resolve(success(baseName)),
		async open(target, extension, file) {
			const opened = await call(openedSchema, () =>
				plugin.openDownload({ name: target, extension, ...(file === undefined ? {} : { file }) })
			);
			return opened.ok ? success(opened.value.file) : opened;
		},
		async write(file, offset, chunk) {
			if (chunk.encoding !== 'base64') return failure({ kind: 'failed' });
			const written = await call(nothing, () =>
				plugin.writeDownload({ file, offset, data: chunk.text })
			);
			return written.ok ? success(undefined) : written;
		},
		async finish(file, subtitles) {
			const finished = await call(finishedSchema, () =>
				plugin.finishDownload({ file, ...(subtitles === undefined ? {} : { subtitles }) })
			);
			return finished.ok ? success(finished.value.name) : finished;
		},
		async discard(file) {
			const discarded = await call(nothing, () => plugin.discardDownload({ file }));
			return discarded.ok ? success(undefined) : discarded;
		},
		// The target is only a base name: the plugin keeps nothing to forget.
		forget: () => Promise.resolve(success(undefined)),
		async exists({ file, name }) {
			const checked = await call(checkedSchema, () => plugin.checkDownload({ file, name }));
			return checked.ok ? success(checked.value.exists) : checked;
		}
	};
}

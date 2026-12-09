/**
 * The desktop shell's download writer, as the app uses it: each call goes through the bridge
 * (`@stargazing/bridge/downloads`), and each answer is validated again here. Chunks cross as bytes,
 * which Electron's IPC copies as they are. The target the main process gives a choice is also
 * the file to write: the main process keeps the path, the app only its id.
 * @module
 */

import { downloadAnswerSchema } from '@stargazing/bridge/downloads';
import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';
import type { DownloadFileError } from '#lib/downloads/download-error.ts';
import type { DownloadFiles } from './download-files.ts';

/** What an answer of the shell comes to: done (with its value), cancelled, or failed. */
type Answer = Result<{ cancelled: boolean; value: string | undefined }, DownloadFileError>;

/** Reads an answer of the bridge; anything invalid is a failure. */
function readAnswer(answer: unknown): Answer {
	const parsed = v.safeParse(downloadAnswerSchema, answer);
	if (!parsed.success) return failure({ kind: 'failed' });
	switch (parsed.output.type) {
		case 'downloadDone':
			return success({ cancelled: false, value: parsed.output.value });
		case 'downloadCancelled':
			return success({ cancelled: true, value: undefined });
		case 'downloadFailed':
			return failure({ kind: parsed.output.error });
		default: {
			const unhandled: never = parsed.output;
			throw new Error(`Unhandled answer: ${String(unhandled)}`);
		}
	}
}

/**
 * The bridge's download functions, as its schema validated them: functions whose answers are
 * validated here (see `DesktopBridge` for what each takes).
 */
export type DownloadBridge = Readonly<
	Record<
		| 'chooseDownloadTarget'
		| 'openDownloadFile'
		| 'writeDownloadFile'
		| 'finishDownloadFile'
		| 'discardDownloadFile',
		(...args: unknown[]) => unknown
	>
>;

/** Calls the bridge, turning a rejection (a bug) into a failure. */
async function ask(call: () => unknown): Promise<Answer> {
	try {
		return readAnswer(await call());
	} catch {
		return failure({ kind: 'failed' });
	}
}

/** An answer that must be done, without a value. */
function done(answer: Answer): Result<undefined, DownloadFileError> {
	return answer.ok ? success(undefined) : answer;
}

/** An answer that must be done with a value. */
function doneWithValue(answer: Answer): Result<string, DownloadFileError> {
	if (!answer.ok) return answer;
	return answer.value.value === undefined
		? failure({ kind: 'failed' })
		: success(answer.value.value);
}

/** The download writer of the desktop shell's `bridge`, validated already. */
export function desktopDownloadFiles(bridge: DownloadBridge): DownloadFiles {
	return {
		encoding: 'bytes',
		async choose(baseName) {
			const answer = await ask(() => bridge.chooseDownloadTarget(baseName));
			if (!answer.ok || answer.value.cancelled) return answer.ok ? success(undefined) : answer;
			return doneWithValue(answer);
		},
		async open(target, extension) {
			const answer = done(await ask(() => bridge.openDownloadFile(target, extension)));
			return answer.ok ? success(target) : answer;
		},
		async write(file, offset, chunk) {
			if (chunk.encoding !== 'bytes') return failure({ kind: 'failed' });
			return done(await ask(() => bridge.writeDownloadFile(file, offset, chunk.bytes)));
		},
		async finish(file, subtitles) {
			return doneWithValue(await ask(() => bridge.finishDownloadFile(file, subtitles)));
		},
		async discard(file) {
			return done(await ask(() => bridge.discardDownloadFile(file)));
		},
		// The file is the target: discarding a target without a file forgets it.
		async forget(target) {
			return done(await ask(() => bridge.discardDownloadFile(target)));
		}
	};
}

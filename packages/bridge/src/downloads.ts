/**
 * The download messages (`AGENTS.md`, Downloads): the app's download engine makes the file, and
 * the desktop shell only writes it, where the user chose. The app asks the shell to choose a
 * place (the system's save dialog), which the shell remembers under an opaque target id; every
 * later message names that target, never a path, so the page can't write anywhere else. The
 * shell writes to `<name>.<extension>.partial` and gives it its name once whole; it then keeps
 * that name under the target, so the app can ask whether the finished file is still there.
 * @module
 */

import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';
import {
	isDownloadBaseName,
	SUBTITLE_LANGUAGE_PATTERN,
	VIDEO_EXTENSIONS
} from './download-names.ts';

/**
 * The largest chunk written at once. The app sends 4 MiB at most; a message is copied whole on
 * its way to the main process, so this bounds what one can hold.
 */
export const MAXIMUM_WRITE_BYTES = 8 * 1024 * 1024;

/** The longest subtitle text saved beside a download, in UTF-16 code units. */
export const MAXIMUM_SUBTITLE_TEXT_LENGTH = 8 * 1024 * 1024;

/** A target: the id the shell gave a place the user chose, a UUID. */
export const downloadTargetSchema = v.pipe(v.string(), v.uuid());

/** Why the shell couldn't write: see `DownloadFileError` in the app. */
export const DOWNLOAD_FILE_ERRORS = ['missing', 'shorter', 'full', 'denied', 'failed'] as const;

/** Why the shell couldn't write a download's file. */
export type DownloadFileErrorKind = (typeof DOWNLOAD_FILE_ERRORS)[number];

const baseNameSchema = v.pipe(
	v.string(),
	v.check(isDownloadBaseName, 'not a download name the shell writes')
);

/** Preload to main, answered: ask the user where to save a download named `baseName`. */
export const chooseDownloadTargetMessageSchema = v.strictObject({
	type: v.literal('chooseDownloadTarget'),
	version: bridgeVersionSchema,
	baseName: baseNameSchema
});

/**
 * Preload to main, answered: get the file of `target` ready for a download of `extension`: the
 * partial file being written when it has that extension, otherwise a new one.
 */
export const openDownloadFileMessageSchema = v.strictObject({
	type: v.literal('openDownloadFile'),
	version: bridgeVersionSchema,
	target: downloadTargetSchema,
	extension: v.picklist(VIDEO_EXTENSIONS)
});

/** Preload to main, answered: cut the partial file of `target` at `offset`, then write `bytes` there. */
export const writeDownloadFileMessageSchema = v.strictObject({
	type: v.literal('writeDownloadFile'),
	version: bridgeVersionSchema,
	target: downloadTargetSchema,
	offset: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
	bytes: v.pipe(
		v.instance(Uint8Array),
		v.check((bytes) => bytes.byteLength <= MAXIMUM_WRITE_BYTES, 'chunk is too large')
	)
});

/** Subtitles saved beside a download: their language (in the file's name) and SRT text. */
export const downloadSubtitlesSchema = v.strictObject({
	language: v.pipe(v.string(), v.regex(SUBTITLE_LANGUAGE_PATTERN)),
	text: v.pipe(v.string(), v.maxLength(MAXIMUM_SUBTITLE_TEXT_LENGTH))
});

/** Validated {@link downloadSubtitlesSchema} subtitles. */
export type DownloadSubtitles = v.InferOutput<typeof downloadSubtitlesSchema>;

/**
 * Preload to main, answered: the file of `target` is whole: give it its name (numbered when the
 * name is taken), save `subtitles` beside it, and keep that name under the target.
 */
export const finishDownloadFileMessageSchema = v.strictObject({
	type: v.literal('finishDownloadFile'),
	version: bridgeVersionSchema,
	target: downloadTargetSchema,
	subtitles: v.optional(downloadSubtitlesSchema)
});

/**
 * Preload to main, answered: delete the partial file of `target`, if any, and forget the target
 * (a finished file is never deleted).
 */
export const discardDownloadFileMessageSchema = v.strictObject({
	type: v.literal('discardDownloadFile'),
	version: bridgeVersionSchema,
	target: downloadTargetSchema
});

/**
 * Preload to main, answered with a {@link DownloadCheckAnswer}: whether the finished file of
 * `target` is still in its folder. Only looks: nothing is written or deleted.
 */
export const checkDownloadFileMessageSchema = v.strictObject({
	type: v.literal('checkDownloadFile'),
	version: bridgeVersionSchema,
	target: downloadTargetSchema
});

/** The answer of a download message that failed. */
const downloadFailedSchema = v.strictObject({
	type: v.literal('downloadFailed'),
	version: bridgeVersionSchema,
	error: v.picklist(DOWNLOAD_FILE_ERRORS)
});

/**
 * Main to preload, the answer to each download message but the check: done (with the target a choice made, or
 * the name a finished file took), cancelled (the user closed the save dialog), or failed.
 */
export const downloadAnswerSchema = v.variant('type', [
	v.strictObject({
		type: v.literal('downloadDone'),
		version: bridgeVersionSchema,
		value: v.optional(v.pipe(v.string(), v.maxLength(1024)))
	}),
	v.strictObject({ type: v.literal('downloadCancelled'), version: bridgeVersionSchema }),
	downloadFailedSchema
]);

/**
 * Main to preload, the answer to {@link checkDownloadFileMessageSchema}: whether the finished file
 * exists, or why that couldn't be told (an unknown or unfinished target, a folder that can't be
 * read).
 */
export const downloadCheckAnswerSchema = v.variant('type', [
	v.strictObject({
		type: v.literal('downloadChecked'),
		version: bridgeVersionSchema,
		exists: v.boolean()
	}),
	downloadFailedSchema
]);

/** A validated {@link chooseDownloadTargetMessageSchema} message. */
export type ChooseDownloadTargetMessage = v.InferOutput<typeof chooseDownloadTargetMessageSchema>;
/** A validated {@link openDownloadFileMessageSchema} message. */
export type OpenDownloadFileMessage = v.InferOutput<typeof openDownloadFileMessageSchema>;
/** A validated {@link writeDownloadFileMessageSchema} message. */
export type WriteDownloadFileMessage = v.InferOutput<typeof writeDownloadFileMessageSchema>;
/** A validated {@link finishDownloadFileMessageSchema} message. */
export type FinishDownloadFileMessage = v.InferOutput<typeof finishDownloadFileMessageSchema>;
/** A validated {@link discardDownloadFileMessageSchema} message. */
export type DiscardDownloadFileMessage = v.InferOutput<typeof discardDownloadFileMessageSchema>;
/** A validated {@link checkDownloadFileMessageSchema} message. */
export type CheckDownloadFileMessage = v.InferOutput<typeof checkDownloadFileMessageSchema>;
/** A validated {@link downloadAnswerSchema} answer. */
export type DownloadAnswer = v.InferOutput<typeof downloadAnswerSchema>;
/** A validated {@link downloadCheckAnswerSchema} answer. */
export type DownloadCheckAnswer = v.InferOutput<typeof downloadCheckAnswerSchema>;

/**
 * The update messages between the app and the desktop shell (`AGENTS.md`, Distribution and
 * updates). The app decides when to check, download and install (its schedule, the "Install
 * updates automatically" setting); the shell does each step with electron-updater and answers
 * with its outcome, and reports the download's progress as it goes.
 * @module
 */

import { versionSchema } from '@stargazing/releases/version';
import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';

/**
 * Why an update step failed: no updates in this build (a development build), the feed couldn't
 * be reached, the feed was refused (malformed, not newer, or naming a file outside the download
 * origin), the download failed or its checksum didn't match, or installing failed.
 */
export const UPDATE_ERRORS = [
	'unavailable',
	'network',
	'invalidFeed',
	'download',
	'install'
] as const;

/** One of {@link UPDATE_ERRORS}. */
export type UpdateError = (typeof UPDATE_ERRORS)[number];

const updateErrorSchema = v.picklist(UPDATE_ERRORS);

/** Preload to main, answered with an {@link UpdateCheckReply}: is there a newer release? */
export const checkForUpdateMessageSchema = v.strictObject({
	type: v.literal('checkForUpdate'),
	version: bridgeVersionSchema
});

/** A validated {@link checkForUpdateMessageSchema} message. */
export type CheckForUpdateMessage = v.InferOutput<typeof checkForUpdateMessageSchema>;

/** Main to preload: the outcome of a check. */
export const updateCheckReplySchema = v.strictObject({
	type: v.literal('updateCheckResult'),
	version: bridgeVersionSchema,
	result: v.variant('kind', [
		v.strictObject({ kind: v.literal('upToDate') }),
		v.strictObject({ kind: v.literal('available'), release: versionSchema }),
		v.strictObject({ kind: v.literal('failed'), error: updateErrorSchema })
	])
});

/** A validated {@link updateCheckReplySchema} message. */
export type UpdateCheckReply = v.InferOutput<typeof updateCheckReplySchema>;

/**
 * Preload to main, answered with an {@link UpdateDownloadReply}: download the release the last
 * check found, verifying its SHA-512. Once downloaded, it installs when the app quits.
 */
export const downloadUpdateMessageSchema = v.strictObject({
	type: v.literal('downloadUpdate'),
	version: bridgeVersionSchema
});

/** A validated {@link downloadUpdateMessageSchema} message. */
export type DownloadUpdateMessage = v.InferOutput<typeof downloadUpdateMessageSchema>;

/** Main to preload: the outcome of a download. */
export const updateDownloadReplySchema = v.strictObject({
	type: v.literal('updateDownloadResult'),
	version: bridgeVersionSchema,
	result: v.variant('kind', [
		v.strictObject({ kind: v.literal('downloaded') }),
		v.strictObject({ kind: v.literal('failed'), error: updateErrorSchema })
	])
});

/** A validated {@link updateDownloadReplySchema} message. */
export type UpdateDownloadReply = v.InferOutput<typeof updateDownloadReplySchema>;

/** Main to preload, while downloading: the share downloaded so far, from 0 to 1. */
export const updateProgressMessageSchema = v.strictObject({
	type: v.literal('updateProgress'),
	version: bridgeVersionSchema,
	fraction: v.pipe(v.number(), v.minValue(0), v.maxValue(1))
});

/** A validated {@link updateProgressMessageSchema} message. */
export type UpdateProgressMessage = v.InferOutput<typeof updateProgressMessageSchema>;

/** Preload to main: quit, install the downloaded release, and start again ("Restart now"). */
export const installUpdateMessageSchema = v.strictObject({
	type: v.literal('installUpdate'),
	version: bridgeVersionSchema
});

/** A validated {@link installUpdateMessageSchema} message. */
export type InstallUpdateMessage = v.InferOutput<typeof installUpdateMessageSchema>;

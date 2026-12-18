/**
 * A download as the list keeps it on the device (AGENTS.md, Formats): what it is of, where the
 * shell writes it (its target and file, kept once finished with the name it took, so the shell
 * can tell whether the file is still there), how far it got (the point it resumes from), and how
 * it ended. Stored in the
 * downloads database, never in backups: the file belongs to this device. Read back, every field
 * is validated.
 * @module
 */

import * as v from 'valibot';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { imagePathSchema } from '#lib/catalog/images.ts';
import type { RecordFormat } from '#lib/library/stored-record.ts';
import { timestampSchema } from '#lib/library/timestamp.ts';
import { AUDIO_LANGUAGES, STREAM_AUDIOS } from '#lib/streams/stream-audio.ts';
import { streamMediaSchema, titleNamesSchema } from '#lib/streams/stream-media.ts';
import { DOWNLOAD_FAILURES } from './download-error.ts';

/** A non-negative whole number of bytes, pieces or segments. */
const countSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const placeSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const dimensionSchema = v.optional(v.pipe(v.number(), v.finite(), v.gtValue(0)));
const textSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));

const resumePointSchema = v.object({
	provider: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
	variant: v.object({
		width: dimensionSchema,
		height: dimensionSchema,
		bandwidth: dimensionSchema
	}),
	extension: v.picklist(['mp4', 'ts']),
	videoSegments: countSchema,
	audioSegments: countSchema,
	written: countSchema,
	offset: countSchema,
	fragments: countSchema
});

const downloadSchema = v.object({
	id: v.pipe(v.string(), v.uuid()),
	media: streamMediaSchema,
	title: v.object({ kind: v.picklist(['movie', 'tv']), id: tmdbIdSchema, name: textSchema }),
	episodeName: v.optional(textSchema),
	posterPath: v.optional(imagePathSchema),
	runtime: v.optional(v.pipe(v.number(), v.finite(), v.gtValue(0), v.brand('Seconds'))),
	episodePlace: v.optional(
		v.object({
			inSeason: placeSchema,
			acrossSeasons: v.union([placeSchema, v.undefined()])
		})
	),
	titleNames: v.optional(titleNamesSchema),
	subtitleLanguage: v.optional(v.pipe(v.string(), v.regex(/^[a-z]{2,3}$/))),
	animeSubtitleLanguage: v.optional(v.pipe(v.string(), v.regex(/^[a-z]{2,3}$/))),
	audio: v.picklist(STREAM_AUDIOS),
	audioLanguage: v.picklist(AUDIO_LANGUAGES),
	target: textSchema,
	file: v.optional(textSchema),
	status: v.picklist(['queued', 'paused', 'failed', 'finished']),
	failure: v.optional(v.picklist(DOWNLOAD_FAILURES)),
	resume: v.optional(resumePointSchema),
	fraction: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
	savedName: v.optional(textSchema),
	addedAt: timestampSchema
});

/** A download, as stored. */
export type StoredDownload = v.InferOutput<typeof downloadSchema>;

/** The stored format of a download. */
export const DOWNLOAD_FORMAT: RecordFormat<StoredDownload> = {
	name: 'stargazing.download',
	version: 0,
	schema: downloadSchema
};

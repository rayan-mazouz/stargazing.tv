/**
 * Watch progress (AGENTS.md, Library): one entry per movie and per episode, with where it stopped,
 * how long it lasts, whether it is watched, when it changed and when it last played; its stored
 * format, and its rules. An entry counts as watched once the video ended, played past
 * {@link WATCHED_FRACTION} of its duration, or reached its credits, and its position then goes
 * back to the start: playing it again starts over. It stays watched until the user marks it
 * unwatched, even while a rewatch is under way. An entry past {@link STARTED_POSITION} is started,
 * watched or not: it resumes, shows its progress, and is in "continue watching".
 * @module
 */

import * as v from 'valibot';
import {
	episodeNumberSchema,
	seasonNumberSchema,
	tmdbIdSchema,
	type TitleKey
} from '#lib/catalog/ids.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { RecordFormat } from './stored-record.ts';
import { timestampSchema, type Timestamp } from './timestamp.ts';

/** How often progress is saved while a video plays, in seconds of the clock. */
export const PROGRESS_SAVE_INTERVAL = 10;

/** The share of its duration past which a video counts as watched. */
export const WATCHED_FRACTION = 0.9;

/**
 * Where a video counts as started, in seconds: before it, opening a video and leaving it at once
 * leaves no progress to resume.
 */
export const STARTED_POSITION = 10;

/** The most progress entries the library keeps: past it, the oldest changed are dropped. */
export const MAXIMUM_PROGRESS_ENTRIES = 3000;

/** The progress of one movie or episode. */
export interface ProgressEntry {
	readonly media: StreamMedia;
	/** Where it stopped; the start once playing it (or marking it) made it watched. */
	readonly position: Seconds;
	/** How long the video lasts, once known. */
	readonly duration?: Seconds | undefined;
	readonly watched: boolean;
	readonly changedAt: Timestamp;
	/** When playback last saved it; marking it by hand leaves this as it was. */
	readonly playedAt?: Timestamp | undefined;
	/** The user removed its title from "continue watching"; the next progress puts it back. */
	readonly removedFromContinueWatching: boolean;
}

/** Validates a position: a finite, non-negative time in seconds. */
const positionSchema = v.pipe(v.number(), v.finite(), v.minValue(0), v.brand('Seconds'));

/** Validates a duration: a finite, positive time in seconds. */
const durationSchema = v.pipe(v.number(), v.finite(), v.gtValue(0), v.brand('Seconds'));

const mediaSchema = v.variant('kind', [
	v.object({ kind: v.literal('movie'), id: tmdbIdSchema }),
	v.object({
		kind: v.literal('episode'),
		seriesId: tmdbIdSchema,
		season: seasonNumberSchema,
		episode: episodeNumberSchema
	})
]);

/** The stored format of a progress entry. */
export const PROGRESS_FORMAT: RecordFormat<ProgressEntry> = {
	name: 'stargazing.progress',
	version: 0,
	schema: v.object({
		media: mediaSchema,
		position: positionSchema,
		duration: v.optional(durationSchema),
		watched: v.boolean(),
		changedAt: timestampSchema,
		playedAt: v.optional(timestampSchema),
		removedFromContinueWatching: v.boolean()
	})
};

/** The key of `media`'s entry: the same movie or episode always has the same key. */
export function progressKey(media: StreamMedia): string {
	return media.kind === 'movie'
		? `movie:${String(media.id)}`
		: `episode:${String(media.seriesId)}:${String(media.season)}:${String(media.episode)}`;
}

/** The title `media` belongs to: the movie, or the episode's series. */
export function titleOf(media: StreamMedia): TitleKey {
	return media.kind === 'movie'
		? { kind: 'movie', id: media.id }
		: { kind: 'tv', id: media.seriesId };
}

/** The key of a title, for the watchlist and for grouping progress by title. */
export function titleKey(title: TitleKey): string {
	return `${title.kind}:${String(title.id)}`;
}

/** Where playback stands, as the watched rule sees it. */
export interface PlaybackPoint {
	readonly position: Seconds;
	/** The video's duration, once known. */
	readonly duration: Seconds | undefined;
	/** Where its credits start (the last outro), when TheIntroDB knows. */
	readonly creditsStart: Seconds | undefined;
}

/** Whether playback at `point` makes the video watched: past 90 %, or in its credits. */
export function reachesWatched(point: PlaybackPoint): boolean {
	const { position, duration, creditsStart } = point;
	if (duration !== undefined && duration > 0 && position >= duration * WATCHED_FRACTION) {
		return true;
	}
	return creditsStart !== undefined && creditsStart > 0 && position >= creditsStart;
}

/** Whether `entry` is started (a rewatch included): it resumes, and shows its progress. */
export function isStarted(entry: ProgressEntry): boolean {
	return entry.position >= STARTED_POSITION;
}

/** Where `entry`'s video resumes: its position when it is started, otherwise from the start. */
export function savedPosition(entry: ProgressEntry | undefined): Seconds | undefined {
	return entry !== undefined && isStarted(entry) ? entry.position : undefined;
}

/** How far a started `entry` is, from 0 to 1, when its duration is known. */
export function progressFraction(entry: ProgressEntry | undefined): number | undefined {
	if (entry === undefined || !isStarted(entry) || entry.duration === undefined) return undefined;
	return Math.min(1, entry.position / entry.duration);
}

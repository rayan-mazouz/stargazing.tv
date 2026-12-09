/**
 * Values for the library's tests: medias, timestamps, progress and watchlist entries, built
 * through their schemas.
 * @module
 */

import * as v from 'valibot';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema, type TitleKey } from '#lib/catalog/ids.ts';
import { seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { timestampSchema, type Timestamp } from '../timestamp.ts';
import type { ProgressEntry } from '../watch-progress.ts';
import type { WatchlistEntry } from '../watchlist.ts';

/** The movie `id`. */
export function movie(id: number): StreamMedia {
	return { kind: 'movie', id: tmdbId(id) };
}

/** Episode `episode` of season `season` of the series `seriesId`. */
export function episode(seriesId: number, season: number, episode: number): StreamMedia {
	return {
		kind: 'episode',
		seriesId: tmdbId(seriesId),
		season: v.parse(seasonNumberSchema, season),
		episode: v.parse(episodeNumberSchema, episode)
	};
}

/** The title of `kind` with `id`. */
export function title(kind: 'movie' | 'tv', id: number): TitleKey {
	return { kind, id: tmdbId(id) };
}

/** The timestamp `text`. */
export function at(text: string): Timestamp {
	return v.parse(timestampSchema, text);
}

/** What a progress entry holds, in plain numbers. */
export interface EntryFields {
	readonly position?: number;
	readonly duration?: number;
	readonly watched?: boolean;
	readonly changedAt?: string;
	readonly playedAt?: string;
	readonly removedFromContinueWatching?: boolean;
}

/**
 * The progress entry of `media`: unwatched at 0 of 3000 s, changed at noon, never played, unless
 * `fields` say.
 */
export function progress(media: StreamMedia, fields: EntryFields = {}): ProgressEntry {
	return {
		media,
		position: seconds(fields.position ?? 0),
		duration: seconds(fields.duration ?? 3000),
		watched: fields.watched ?? false,
		changedAt: at(fields.changedAt ?? '2026-12-07T12:00:00.000Z'),
		playedAt: fields.playedAt === undefined ? undefined : at(fields.playedAt),
		removedFromContinueWatching: fields.removedFromContinueWatching ?? false
	};
}

/** The watchlist entry of `key`, added at `addedAt`. */
export function listed(key: TitleKey, addedAt: string): WatchlistEntry {
	return { title: key, addedAt: at(addedAt) };
}

/**
 * What a room plays, as the room protocol carries it (plain numbers) and as the player takes it
 * (the catalog's branded ids). The protocol's schemas validated it already; the catalog's schemas
 * brand it again, so no raw number is ever passed where an id is expected.
 * @module
 */

import type { RoomMedia } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { episodeNumberSchema, seasonNumberSchema, tmdbIdSchema } from '#lib/catalog/ids.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';

const streamMediaSchema = v.variant('kind', [
	v.object({ kind: v.literal('movie'), id: tmdbIdSchema }),
	v.object({
		kind: v.literal('episode'),
		seriesId: tmdbIdSchema,
		season: seasonNumberSchema,
		episode: episodeNumberSchema
	})
]);

/** `media` as the player plays it, or `undefined` if its ids aren't valid ones. */
export function streamMediaOf(media: RoomMedia): StreamMedia | undefined {
	const result = v.safeParse(streamMediaSchema, media);
	return result.success ? result.output : undefined;
}

/** `media` as the room protocol carries it. */
export function roomMediaOf(media: StreamMedia): RoomMedia {
	return media.kind === 'movie'
		? { kind: 'movie', id: media.id }
		: { kind: 'episode', seriesId: media.seriesId, season: media.season, episode: media.episode };
}

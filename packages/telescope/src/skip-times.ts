/**
 * Skip times (intro, recap, outro, preview) from TheIntroDB
 * (`api.theintrodb.org`).
 *
 * @module
 */
import * as v from 'valibot';
import { getJson } from './http.ts';
import { assertValidMedia, type Media } from './media.ts';
import { failure, success, type Result } from './result.ts';
import { describeIssues } from './schemas.ts';

const SKIP_TIMES_API_URL = 'https://api.theintrodb.org/v2/media';

/** A part of the video, in seconds from its start. */
export interface TimeRange {
	readonly start: number;
	/** `undefined` when the part runs to the end of the video. */
	readonly end: number | undefined;
}

/**
 * Parts of a movie or episode a player can offer to skip. Each list is empty
 * when TheIntroDB has no data for that part.
 */
export interface SkipTimes {
	readonly intro: readonly TimeRange[];
	/** "Previously on…" part. */
	readonly recap: readonly TimeRange[];
	/** End credits (TheIntroDB calls them `credits`). */
	readonly outro: readonly TimeRange[];
	/** Preview of the next episode, after the credits. */
	readonly preview: readonly TimeRange[];
}

/** Options of `getSkipTimes`. */
export interface SkipTimesOptions {
	/** Aborts the request. */
	readonly signal?: AbortSignal;
}

const NO_SKIP_TIMES: SkipTimes = { intro: [], recap: [], outro: [], preview: [] };

/**
 * Gets the skip times of a movie or episode. TheIntroDB answers 404 when
 * nobody has submitted any for it, which gives empty lists, not an error.
 *
 * TheIntroDB sits behind Cloudflare, which refuses some datacenter addresses
 * (`upstream` with status 403); people's own connections aren't affected.
 *
 * @throws RangeError when `media` holds an invalid id or number.
 * @example
 * const skipTimes = await getSkipTimes({ kind: "episode", tmdbId: 1396, season: 1, episode: 1 });
 * const [intro] = skipTimes.ok ? skipTimes.value.intro : [];
 * if (intro?.end !== undefined) video.currentTime = intro.end;
 */
export async function getSkipTimes(
	media: Media,
	options: SkipTimesOptions = {}
): Promise<Result<SkipTimes>> {
	assertValidMedia(media);
	const params = new URLSearchParams(
		media.kind === 'episode'
			? {
					tmdb_id: String(media.tmdbId),
					season: String(media.season),
					episode: String(media.episode)
				}
			: { tmdb_id: String(media.tmdbId) }
	);
	const reply = await getJson(`${SKIP_TIMES_API_URL}?${params.toString()}`, options.signal);
	if (!reply.ok) return reply.error.kind === 'notFound' ? success(NO_SKIP_TIMES) : reply;
	return parseSkipTimes(reply.value);
}

const MillisecondsSchema = v.pipe(v.number(), v.finite(), v.minValue(0));

/**
 * One of TheIntroDB's segments, `{ start_ms, end_ms }`, mapped to seconds. Either may be `null`:
 * a missing start means the part starts at the beginning, a missing end that it runs to the end.
 */
const TimeRangeSchema = v.pipe(
	v.object({ start_ms: v.nullish(MillisecondsSchema), end_ms: v.nullish(MillisecondsSchema) }),
	v.transform(({ start_ms: start, end_ms: end }): TimeRange => ({
		start: (start ?? 0) / 1000,
		end: end === null || end === undefined ? undefined : end / 1000
	})),
	v.check(
		(range) => range.end === undefined || range.end >= range.start,
		'a part ends before it starts'
	)
);

/** A list of segments, which TheIntroDB may leave out or send as `null`. */
const TimeRangesSchema = v.nullish(v.array(TimeRangeSchema), []);

/** TheIntroDB's reply; it calls the outro `credits`. */
const SkipTimesReplySchema = v.object({
	intro: TimeRangesSchema,
	recap: TimeRangesSchema,
	credits: TimeRangesSchema,
	preview: TimeRangesSchema
});

/**
 * Validates TheIntroDB's reply, whose `intro`, `recap`, `credits` and
 * `preview` lists (each optional) hold `{ start_ms, end_ms }` in milliseconds,
 * either of which may be `null`, and maps it to `SkipTimes` in seconds.
 */
export function parseSkipTimes(reply: unknown): Result<SkipTimes> {
	const parsed = v.safeParse(SkipTimesReplySchema, reply);
	if (!parsed.success) {
		const reason = describeIssues(parsed.issues);
		return failure('invalidResponse', `skip times have an unexpected shape: ${reason}`);
	}
	// A part of no length (both ends the same, as TheIntroDB reports an unknown part) is no part.
	const real = (ranges: readonly TimeRange[]): readonly TimeRange[] =>
		ranges.filter((range) => range.end === undefined || range.end > range.start);
	const { intro, recap, credits, preview } = parsed.output;
	return success({
		intro: real(intro),
		recap: real(recap),
		outro: real(credits),
		preview: real(preview)
	});
}

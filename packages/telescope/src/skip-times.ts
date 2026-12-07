/**
 * Skip times (intro, recap, outro, preview) from TheIntroDB
 * (`api.theintrodb.org`).
 *
 * @module
 */
import { isRecord } from './guards.ts';
import { getJson } from './http.ts';
import { assertValidMedia, type Media } from './media.ts';
import { failure, success, type Result } from './result.ts';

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

/**
 * Validates TheIntroDB's reply, whose `intro`, `recap`, `credits` and
 * `preview` lists (each optional) hold `{ start_ms, end_ms }` in milliseconds,
 * either of which may be `null`, and maps it to `SkipTimes` in seconds.
 */
export function parseSkipTimes(reply: unknown): Result<SkipTimes> {
	if (!isRecord(reply)) return failure('invalidResponse', 'skip times reply is not an object');
	const intro = parseTimeRanges(reply['intro']);
	const recap = parseTimeRanges(reply['recap']);
	const outro = parseTimeRanges(reply['credits']);
	const preview = parseTimeRanges(reply['preview']);
	if (intro === undefined || recap === undefined || outro === undefined || preview === undefined) {
		return failure(
			'invalidResponse',
			`skip times have an unexpected shape: ${JSON.stringify(reply).slice(0, 200)}`
		);
	}
	return success({ intro, recap, outro, preview });
}

/** Maps a list of TheIntroDB segments, or returns `undefined` when one is malformed. */
function parseTimeRanges(value: unknown): TimeRange[] | undefined {
	if (value === undefined || value === null) return [];
	if (!Array.isArray(value)) return undefined;
	const ranges: TimeRange[] = [];
	for (const segment of value) {
		if (!isRecord(segment)) return undefined;
		// A missing start means the part starts at the beginning.
		const start = segment['start_ms'] ?? 0;
		const end = segment['end_ms'] ?? undefined;
		if (!isMilliseconds(start) || (end !== undefined && (!isMilliseconds(end) || end < start)))
			return undefined;
		ranges.push({ start: start / 1000, end: end === undefined ? undefined : end / 1000 });
	}
	return ranges;
}

function isMilliseconds(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

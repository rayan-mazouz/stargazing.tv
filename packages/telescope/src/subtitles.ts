/**
 * Subtitle lists from `subs2.wing.st` (OpenSubtitles and ShowBox/MovieBox).
 *
 * @module
 */
import * as v from 'valibot';
import { getJson } from './http.ts';
import { assertValidMedia, type Media } from './media.ts';
import { failure, success, type Result } from './result.ts';
import { describeIssues, HttpsUrlSchema } from './schemas.ts';

const SUBTITLES_API_URL = 'https://subs2.wing.st/subtitles';

/** The service's reply. Entries in a format other than SRT or WebVTT are left out later. */
const SubtitleListSchema = v.object({
	subtitles: v.array(
		v.object({
			url: HttpsUrlSchema,
			language: v.pipe(v.string(), v.nonEmpty()),
			display: v.string(),
			type: v.unknown(),
			source: v.string()
		})
	)
});

/** Subtitle formats the list may hold; entries in any other format are left out. */
export type SubtitleFormat = 'srt' | 'vtt';

/** One subtitle file. */
export interface Subtitle {
	/**
	 * The file itself, on `subs2.wing.st`, which allows cross-origin requests
	 * and needs no particular headers.
	 */
	readonly url: string;
	/** ISO 639-1 language code ("en", "pt", "ar", …), as the service gives it. */
	readonly language: string;
	/** Original file name, which usually tells which release it was synced to. */
	readonly name: string;
	readonly format: SubtitleFormat;
	/** Where it was found: "opensubs" (OpenSubtitles) or "shegu" (ShowBox/MovieBox). */
	readonly source: string;
}

/** Options of `getSubtitles`. */
export interface SubtitlesOptions {
	/** Aborts the request. */
	readonly signal?: AbortSignal;
}

/**
 * Lists the subtitle files available for a movie or episode, in the
 * service's order. An empty list when there are none.
 *
 * @throws RangeError when `media` holds an invalid id or number.
 * @example
 * const subtitles = await getSubtitles({ kind: "movie", tmdbId: 27205 });
 * const english = subtitles.ok ? subtitles.value.filter((subtitle) => subtitle.language === "en") : [];
 */
export async function getSubtitles(
	media: Media,
	options: SubtitlesOptions = {}
): Promise<Result<readonly Subtitle[]>> {
	assertValidMedia(media);
	const params = new URLSearchParams(
		media.kind === 'episode'
			? {
					type: 'tv',
					tmdb: String(media.tmdbId),
					season: String(media.season),
					episode: String(media.episode)
				}
			: { type: 'movie', tmdb: String(media.tmdbId) }
	);
	const reply = await getJson(`${SUBTITLES_API_URL}?${params.toString()}`, options.signal);
	if (!reply.ok) return reply;
	return parseSubtitles(reply.value);
}

/**
 * Validates the service's reply, `{ subtitles: [{ url, language, display,
 * type, source }] }`, and maps it to `Subtitle`s.
 */
export function parseSubtitles(reply: unknown): Result<readonly Subtitle[]> {
	const parsed = v.safeParse(SubtitleListSchema, reply);
	if (!parsed.success) {
		const reason = describeIssues(parsed.issues);
		return failure('invalidResponse', `subtitle list has an unexpected shape: ${reason}`);
	}
	const subtitles: Subtitle[] = [];
	for (const { url, language, display, type, source } of parsed.output.subtitles) {
		if (type !== 'srt' && type !== 'vtt') continue;
		subtitles.push({ url, language, name: display, format: type, source });
	}
	return success(subtitles);
}

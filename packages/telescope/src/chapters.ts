/**
 * Chapters some providers serve with their stream (Light): a WebVTT file
 * whose cues each name a part of the video.
 *
 * @module
 */
import { describeUrl } from './http.ts';
import { failure, success, type Result } from './result.ts';
import { getStreamHostText, type StreamHostOptions } from './stream-hosts.ts';
import { parseWebVttCues } from './webvtt.ts';

/** Largest chapter file accepted (Light's are under 2 KiB). */
const MAX_CHAPTERS_BYTES = 256 * 1024;

/**
 * One chapter of the video. Light's come from the release's own chapter
 * list: named on some movies ("Washed Ashore", …, "End Credits"), but
 * numbered only ("Chapter 1", "Chapter 01") on many movies and on episodes.
 */
export interface Chapter {
	/** The chapter's name, its lines joined by a space. */
	readonly title: string;
	/** Start, in seconds. */
	readonly start: number;
	/** End, in seconds. */
	readonly end: number;
}

/**
 * Fetches and reads a chapter file (`Stream.chaptersUrl`), with the playback
 * headers. Returns the chapters in time order.
 *
 * Fails with `invalidResponse` when the file isn't WebVTT or a cue's timing
 * can't be read, and like any request otherwise (`notFound` or `upstream`
 * when the host refused it: the playback headers didn't reach it).
 *
 * @example
 * const chapters = await getChapters(stream.chaptersUrl, {
 *   headerSet: stream.headerSet,
 *   fetch: proxyFetch,
 *   signal
 * });
 * if (chapters.ok) for (const chapter of chapters.value) console.log(chapter.start, chapter.title);
 */
export async function getChapters(
	url: string,
	options: StreamHostOptions
): Promise<Result<readonly Chapter[]>> {
	const text = await getStreamHostText(url, MAX_CHAPTERS_BYTES, options);
	if (!text.ok) return text;
	const chapters = parseChapters(text.value);
	if (!chapters.ok)
		return failure('invalidResponse', `${describeUrl(url)}: ${chapters.error.message}`);
	return chapters;
}

/** Reads a WebVTT chapter file; see `getChapters`. */
export function parseChapters(text: string): Result<readonly Chapter[]> {
	const cues = parseWebVttCues(text);
	if (!cues.ok) return cues;
	const chapters = cues.value.map((cue) => ({
		title: cue.text
			.split('\n')
			.map((line) => line.trim())
			.join(' '),
		start: cue.start,
		end: cue.end
	}));
	return success(chapters.sort((first, second) => first.start - second.start));
}

/**
 * Rigel, one of telescope's own providers: Castle's streams (`castle.ts`), HLS at 720p (480p when
 * that is all it has; its 1080p is for paying members only), several languages' audio in one
 * stream on many titles (Squid Game: Korean, English, Hindi, Tamil and Telugu), with WebVTT
 * captions.
 *
 * Castle knows titles by its own ids, so Rigel is asked only with the title's names (`TitleHints`):
 * it searches them, and takes a result only when its name, kind, countries, year and runtime agree
 * with TMDB's (`title-match.ts`), a series' season by its number and an episode by its number in
 * it. Specials (season 0) aren't asked.
 *
 * @module
 */
import {
	fetchCastleDetails,
	fetchCastleVideo,
	searchCastle,
	type CastleDetails,
	type CastleEpisode,
	type CastleSearchRow,
	type CastleStoryboard,
	type CastleSubtitle
} from './castle.ts';
import { HEARING_IMPAIRED_WORDS, languageOfCode, type Caption } from './captions.ts';
import type { Media, TitleHints } from './media.ts';
import type { OwnProviderContext, OwnProviders } from './own-providers.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply } from './provider-reply.ts';
import { toHttpsUrl } from './schemas.ts';
import type { Provider } from './stream-api.ts';
import type { Thumbnail } from './thumbnails.ts';
import {
	countriesAgree,
	namesTitle,
	runtimesAgree,
	YEAR_TOLERANCE,
	yearOfTime,
	yearsAgree
} from './title-match.ts';

/** Rigel's name, a star's like the stream API's providers. */
export const RIGEL = 'Rigel';

/** Castle's `movieType` of movies; every other type is a series. */
const MOVIE_TYPE = 2;

/** How many search results that agree with the title get their details read. */
const MAX_CANDIDATES = 3;

/** Rigel, as a lookup lists it: Castle serves 720p at most. */
const RIGEL_PROVIDER: Provider = Object.freeze({
	name: RIGEL,
	supports4k: false,
	siteStatus: 'ok',
	audio: undefined,
	versionOf: undefined,
	language: undefined,
	tier: 2
});

/** Rigel, when it can be asked for `media`: with the title's names, and not for a special. */
export function rigelProviders(media: Media, context: OwnProviderContext): OwnProviders {
	const title = context.title;
	if (title === undefined || (media.kind === 'episode' && media.season === 0)) {
		return { providers: [], request: notOwn };
	}
	return {
		providers: [RIGEL_PROVIDER],
		request: (provider, requested, signal) =>
			provider === RIGEL
				? requestRigelReply(requested, { title, runtime: context.runtime }, signal)
				: notOwn(provider)
	};
}

function notOwn(provider: string): Promise<ProviderResult<ProviderReply>> {
	return Promise.resolve(providerFailure('failed', `${provider} is not Rigel`));
}

/** What TMDB says of the title and of the movie or episode, which Castle's must agree with. */
export interface RigelHints {
	readonly title: TitleHints;
	/** The movie's or episode's runtime on TMDB, in seconds; `undefined` when unknown. */
	readonly runtime: number | undefined;
}

/**
 * Asks Castle for `media`: finds the title, its season and episode, then the episode's video.
 *
 * Fails with `notFound` when Castle doesn't have it (or nothing agrees with the title enough, or
 * several titles do), or has it for paying members only; see `castle.ts` for the rest.
 */
export async function requestRigelReply(
	media: Media,
	hints: RigelHints,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const found = await findEpisode(media, hints, signal);
	if (!found.ok) return found;
	const { details, episode } = found.value;
	for (const resolution of ['2', '1'] as const) {
		const video = await fetchCastleVideo(details.id, episode.id, resolution, signal);
		if (!video.ok) return video;
		if (video.value.restricted)
			return providerFailure('notFound', 'Castle has it for members only');
		const url = toHttpsUrl(video.value.playlistUrl);
		if (url === undefined) continue;
		return {
			ok: true,
			value: {
				url,
				format: 'hls',
				headerSet: 'castle',
				captions: castleCaptions(video.value.subtitles),
				thumbnailsUrl: undefined,
				thumbnails:
					video.value.storyboard === undefined ? [] : storyboardThumbnails(video.value.storyboard),
				chaptersUrl: undefined,
				audio: undefined,
				language: undefined,
				skipTimes: undefined,
				matchedByName: true
			}
		};
	}
	return providerFailure('notFound', 'Castle has no free video of it');
}

/**
 * The title's details on Castle (its season's, for an episode), the episode, and whether
 * Castle's year agrees with TMDB's (see `yearsAgree`) or is only later: Castle dates some titles
 * by when it added them (Train to Busan, from 2016, by 2025).
 */
interface FoundEpisode {
	readonly details: CastleDetails;
	readonly episode: CastleEpisode;
	readonly yearAgrees: boolean;
}

/**
 * Finds `media` on Castle: the search results named like the title, of its kind and countries,
 * not dated before it, whose movie or season and episode are there with a runtime that agrees
 * with TMDB's. Of several, the one whose year agrees is taken; two alike are left, being a
 * doubt.
 */
async function findEpisode(
	media: Media,
	hints: RigelHints,
	signal: AbortSignal
): Promise<ProviderResult<FoundEpisode>> {
	const { title } = hints;
	const rows = await searchNames(title, signal);
	if (!rows.ok) return rows;
	const isMovie = media.kind === 'movie';
	const candidates = rows.value
		.filter(
			(row) =>
				(row.movieType === MOVIE_TYPE) === isMovie &&
				namesTitle(row.title, title) &&
				countriesAgree(row.countries, title) &&
				notBefore(yearOfTime(row.publishTime), title)
		)
		.slice(0, MAX_CANDIDATES);
	const matches: FoundEpisode[] = [];
	for (const candidate of candidates) {
		const found = isMovie
			? await movieOf(candidate, title, signal)
			: await episodeOf(candidate, media, title, signal);
		if (found === undefined) continue;
		if (!found.ok) return found;
		if (runtimesAgree(found.value.episode.duration, hints.runtime)) matches.push(found.value);
	}
	const agreeing = matches.filter((match) => match.yearAgrees);
	const [match, ...others] = agreeing.length > 0 ? agreeing : matches;
	if (match === undefined)
		return providerFailure('notFound', 'Castle has no title that agrees with it');
	if (others.length > 0) return providerFailure('notFound', 'several Castle titles agree with it');
	return { ok: true, value: match };
}

/** The search results of the title's name and original name, each title once. */
async function searchNames(
	title: TitleHints,
	signal: AbortSignal
): Promise<ProviderResult<readonly CastleSearchRow[]>> {
	const names = [title.name, title.originalName].filter(
		(name, index, all): name is string => name !== undefined && all.indexOf(name) === index
	);
	const replies = await Promise.all(names.map((name) => searchCastle(name, signal)));
	const rows = new Map<string, CastleSearchRow>();
	for (const reply of replies) {
		if (!reply.ok) return reply;
		for (const row of reply.value) if (!rows.has(row.id)) rows.set(row.id, row);
	}
	return { ok: true, value: [...rows.values()] };
}

/**
 * A movie's only video; `undefined` when the candidate holds more than one (parts, or a series
 * listed as a movie).
 */
async function movieOf(
	candidate: CastleSearchRow,
	title: TitleHints,
	signal: AbortSignal
): Promise<ProviderResult<FoundEpisode> | undefined> {
	const details = await fetchCastleDetails(candidate.id, signal);
	if (!details.ok) return details;
	const [episode, ...others] = details.value.episodes;
	if (episode === undefined || others.length > 0) return undefined;
	const yearAgrees = yearsAgree(yearOfTime(details.value.publishTime), title);
	return { ok: true, value: { details: details.value, episode, yearAgrees } };
}

/**
 * The episode of `media` in the candidate series' season of its number; `undefined` when that
 * season or episode isn't there, or the season is dated before the series began.
 */
async function episodeOf(
	candidate: CastleSearchRow,
	media: Extract<Media, { kind: 'episode' }>,
	title: TitleHints,
	signal: AbortSignal
): Promise<ProviderResult<FoundEpisode> | undefined> {
	const series = await fetchCastleDetails(candidate.id, signal);
	if (!series.ok) return series;
	const seasonId = seasonIdOf(series.value, media.season);
	if (seasonId === undefined) return undefined;
	const season = seasonId === series.value.id ? series : await fetchCastleDetails(seasonId, signal);
	if (!season.ok) return season;
	const year = yearOfTime(season.value.publishTime);
	if (!notBefore(year, title)) return undefined;
	const episode = season.value.episodes.find(
		(candidateEpisode) => candidateEpisode.number === media.episode
	);
	if (episode === undefined) return undefined;
	// Only a first season's year is the series'; a later one's is its own.
	const yearAgrees = media.season === 1 ? yearsAgree(year, title) : true;
	return { ok: true, value: { details: season.value, episode, yearAgrees } };
}

/** The id of a series' season `number`: from its seasons, or the title itself for a lone season. */
function seasonIdOf(series: CastleDetails, number: number): string | undefined {
	if (series.seasons.length > 0) {
		return series.seasons.find((season) => season.number === number)?.movieId;
	}
	return (series.seasonNumber ?? 1) === number ? series.id : undefined;
}

/** Whether Castle's `year` can be the title's: not before TMDB's (within `YEAR_TOLERANCE`). */
function notBefore(year: number | undefined, title: TitleHints): boolean {
	if (year === undefined || title.year === undefined) return true;
	return year >= title.year - YEAR_TOLERANCE;
}

/**
 * The thumbnails of Castle's storyboard, in time order: thumbnail `index` shows from `index` ×
 * `interval` seconds, on sprite `index` ÷ (`columns` × `rows`), at its place in that sprite's grid,
 * row after row. Thumbnails past the last sprite are left out.
 */
export function storyboardThumbnails(storyboard: CastleStoryboard): readonly Thumbnail[] {
	const { urls, interval, thumbWidth: width, thumbHeight: height, columns, rows } = storyboard;
	const perSprite = columns * rows;
	const count = Math.min(storyboard.totalCount, urls.length * perSprite);
	return Array.from({ length: count }, (_, index) => {
		const place = index % perSprite;
		return {
			start: index * interval,
			end: (index + 1) * interval,
			imageUrl: urls[Math.floor(index / perSprite)] ?? '',
			rectangle: {
				x: (place % columns) * width,
				y: Math.floor(place / columns) * height,
				width,
				height
			}
		};
	});
}

/**
 * Castle's subtitle files as captions, human-made ones only: its machine-translated files are
 * left out. The language is the code Castle gives (its Hebrew's is the old `iw`); the label is
 * the file's name ("English (CC)", "Arabic"), which Castle gets right where its `title` doesn't
 * (it calls its Arabic file "Albanian").
 */
export function castleCaptions(subtitles: readonly CastleSubtitle[]): readonly Caption[] {
	return subtitles.flatMap((subtitle) => {
		const url = toHttpsUrl(subtitle.url);
		if (url === undefined || subtitle.machineTranslated) return [];
		const path = new URL(url).pathname;
		const extension = /\.(vtt|srt)$/i.exec(path)?.[1]?.toLowerCase();
		if (extension !== 'vtt' && extension !== 'srt') return [];
		const label = decodedFileName(path)
			.replace(/\.[^.]*$/, '')
			.trim();
		const words = label.toLowerCase().split(/[^a-z]+/);
		return [
			{
				url,
				language: languageOfCode(subtitle.code),
				label: label === '' ? 'captions' : label,
				format: extension,
				hearingImpaired: words.some((word) => HEARING_IMPAIRED_WORDS.has(word))
			}
		];
	});
}

/** The last part of a URL's path, its escapes decoded when they are well formed. */
function decodedFileName(path: string): string {
	const name = path.split('/').pop() ?? '';
	try {
		return decodeURIComponent(name);
	} catch {
		return name;
	}
}

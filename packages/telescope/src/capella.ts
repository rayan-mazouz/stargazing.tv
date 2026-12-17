/**
 * Capella, one of telescope's own providers: KissKH's streams (`kisskh.ts`), Asian dramas and
 * movies at 720p, as an HLS playlist or, for some episodes, one MP4 file (read as HLS, see
 * `progressive-mp4.ts`), with SRT subtitles in a few languages.
 *
 * KissKH knows titles by its own ids and names each season as a title of its own ("Sweet Home
 * Season 2", "Hospital Playlist 2 (2021)", "Alchemy of Souls Season 2: Light and Shadow"), so
 * Capella is asked only with the title's names (`TitleHints`): it searches the name, and takes a
 * result only when its name and season, kind, country and year agree with TMDB's
 * (`title-match.ts`). Specials (season 0) aren't asked.
 *
 * @module
 */
import { languageOfCode, type Caption } from './captions.ts';
import {
	fetchKisskhDetails,
	fetchKisskhSubtitles,
	fetchKisskhVideo,
	searchKisskh,
	type KisskhDetails,
	type KisskhSearchResult,
	type KisskhSubtitle
} from './kisskh.ts';
import type { Media, TitleHints } from './media.ts';
import type { OwnProviderContext, OwnProviders } from './own-providers.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply, StreamFormat } from './provider-reply.ts';
import { toHttpsUrl } from './schemas.ts';
import type { Provider } from './stream-api.ts';
import type { StreamHostFetch } from './stream-hosts.ts';
import { countriesAgree, normalizedTitle, yearInName, yearsAgree } from './title-match.ts';

/** Capella's name, a star's like the stream API's providers. */
export const CAPELLA = 'Capella';

/** How many search results that agree with the title get their details read. */
const MAX_CANDIDATES = 3;

/** Capella, as a lookup lists it: KissKH serves 720p at most. */
const CAPELLA_PROVIDER: Provider = Object.freeze({
	name: CAPELLA,
	supports4k: false,
	siteStatus: 'ok',
	audio: undefined,
	versionOf: undefined,
	language: undefined,
	tier: 2
});

/** Capella, when it can be asked for `media`: with the title's names, and not for a special. */
export function capellaProviders(media: Media, context: OwnProviderContext): OwnProviders {
	const title = context.title;
	if (title === undefined || (media.kind === 'episode' && media.season === 0)) {
		return { providers: [], request: notOwn };
	}
	return {
		providers: [CAPELLA_PROVIDER],
		request: (provider, requested, signal) =>
			provider === CAPELLA
				? requestCapellaReply(requested, title, context.fetch, signal)
				: notOwn(provider)
	};
}

function notOwn(provider: string): Promise<ProviderResult<ProviderReply>> {
	return Promise.resolve(providerFailure('failed', `${provider} is not Capella`));
}

/**
 * Asks KissKH for `media`: finds the title (its season's, for an episode) and the episode, then
 * its video and subtitles.
 *
 * Fails with `notFound` when KissKH doesn't have it, or nothing agrees with the title enough, or
 * its video isn't a playlist or an MP4 file; see `kisskh.ts` for the rest.
 */
export async function requestCapellaReply(
	media: Media,
	title: TitleHints,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const episodeId = await findEpisode(media, title, fetch, signal);
	if (!episodeId.ok) return episodeId;
	const [video, subtitles] = await Promise.all([
		fetchKisskhVideo(fetch, episodeId.value, signal),
		fetchKisskhSubtitles(fetch, episodeId.value, signal).catch(() => [])
	]);
	if (!video.ok) return video;
	const url = toHttpsUrl(video.value);
	if (url === undefined) return providerFailure('notFound', 'KissKH has no video of it');
	const format = formatOf(url);
	if (format === undefined)
		return providerFailure('outdated', 'KissKH video is neither HLS nor MP4');
	return {
		ok: true,
		value: {
			url,
			format,
			headerSet: 'kisskh',
			captions: kisskhCaptions(subtitles),
			thumbnailsUrl: undefined,
			thumbnails: [],
			chaptersUrl: undefined,
			audio: undefined,
			language: undefined,
			skipTimes: undefined,
			matchedByName: true
		}
	};
}

/** What a video URL's path says it is: `.m3u8` an HLS playlist, `.mp4` one MP4 file. */
function formatOf(url: string): StreamFormat | undefined {
	const path = new URL(url).pathname.toLowerCase();
	if (path.endsWith('.m3u8')) return 'hls';
	if (path.endsWith('.mp4')) return 'progressiveMp4';
	return undefined;
}

/** The KissKH id of `media`'s episode: see `requestCapellaReply`. */
async function findEpisode(
	media: Media,
	title: TitleHints,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<number>> {
	const results = await searchKisskh(fetch, title.name, signal);
	if (!results.ok) return results;
	const season = media.kind === 'movie' ? undefined : media.season;
	const candidates = results.value
		.filter((result) => namesSeason(result.title, title, season))
		.slice(0, MAX_CANDIDATES);
	const matches: number[] = [];
	for (const candidate of candidates) {
		const details = await fetchKisskhDetails(fetch, candidate.id, signal);
		if (!details.ok) return details;
		const episodeId = episodeIdOf(details.value, candidate, media, title);
		if (episodeId !== undefined) matches.push(episodeId);
	}
	const [match, ...others] = matches;
	if (match === undefined)
		return providerFailure('notFound', 'KissKH has no title that agrees with it');
	if (others.length > 0) return providerFailure('notFound', 'several KissKH titles agree with it');
	return { ok: true, value: match };
}

/**
 * The id of the episode `media` asks for in a candidate's details, when the details agree with
 * the title: its kind, country and year (from its name: KissKH's other dates are when it added
 * the title), a movie with a single video.
 */
function episodeIdOf(
	details: KisskhDetails,
	candidate: KisskhSearchResult,
	media: Media,
	title: TitleHints
): number | undefined {
	const isMovie = media.kind === 'movie';
	if (details.isMovie !== isMovie) return undefined;
	if (!countriesAgree(details.country === undefined ? [] : [details.country], title))
		return undefined;
	const year = yearInName(candidate.title);
	const later = media.kind === 'episode' && media.season > 1;
	// A later season's year is its own: only one before the series began rules it out.
	if (
		later
			? year !== undefined && title.year !== undefined && year < title.year - 1
			: !yearsAgree(year, title)
	) {
		return undefined;
	}
	if (isMovie) {
		const [only, ...others] = details.episodes;
		return only === undefined || others.length > 0 ? undefined : only.id;
	}
	return details.episodes.find((episode) => episode.number === media.episode)?.id;
}

/**
 * Whether a KissKH name is the title's (`season` undefined: a movie, named as it is), or a
 * series' season: its name alone for the first season, or followed by the season's number
 * ("Season 2", or "2"), maybe then a subtitle after a colon. A name may hold two names joined by
 * " - " (an English one and a romanized one); either may match. A year in brackets at the end is
 * left out here (see `episodeIdOf`).
 */
export function namesSeason(name: string, title: TitleHints, season: number | undefined): boolean {
	const wanted = [title.name, title.originalName].flatMap((candidate) =>
		candidate === undefined ? [] : [normalizedTitle(candidate)]
	);
	return name
		.replace(/\s*\(\d{4}\)\s*$/u, '')
		.split(' - ')
		.some((part) => {
			if (season === undefined) return wanted.includes(normalizedTitle(part));
			if (season === 1 && wanted.includes(normalizedTitle(part))) return true;
			const numbered = /^(.+?)\s+(?:season\s+)?(\d{1,2})(?:\s*:.*)?$/iu.exec(part.trim());
			if (numbered === null) return false;
			const [, base = '', number = ''] = numbered;
			return Number(number) === season && wanted.includes(normalizedTitle(base));
		});
}

/**
 * KissKH's subtitle files as captions. Its `.txt` files are encrypted for its own player and left
 * out, like anything but SRT and WebVTT.
 */
export function kisskhCaptions(subtitles: readonly KisskhSubtitle[]): readonly Caption[] {
	return subtitles.flatMap((subtitle) => {
		const extension = /\.(vtt|srt)$/i.exec(new URL(subtitle.src).pathname)?.[1]?.toLowerCase();
		if (extension !== 'vtt' && extension !== 'srt') return [];
		const label = subtitle.label.trim();
		return [
			{
				url: subtitle.src,
				language: languageOfCode(subtitle.land),
				label: label === '' ? 'captions' : label,
				format: extension,
				hearingImpaired: false
			}
		];
	});
}

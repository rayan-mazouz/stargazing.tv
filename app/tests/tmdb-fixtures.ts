/**
 * TMDB for the end-to-end suites and the budgets, from the catalog's recorded fixtures: no test
 * calls TMDB. `routeTmdbFixtures` answers every request a browser context makes to TMDB's API
 * and image host:
 *
 * - the recorded requests with their recorded responses (genres, trending, anime, the "dune"
 *   search, Spirited Away, Cyberpunk: Edgerunners and its first season, Denis Villeneuve);
 * - searches for keywords and people with none, so the app searches every query by name;
 * - every other list (other discover queries, other searches) with a list of the same kind, so
 *   each home row and browse page has titles; lists have one page, and any later page is empty;
 * - the details of each title a recorded list holds with the recorded title of its kind, its id,
 *   backdrop and poster swapped for the list item's, so the home page's featured banner and
 *   every card lead to a full page with the artwork of their card;
 * - anything else with TMDB's own 404;
 * - images with a backdrop-sized or a poster-sized JPEG, by the size the app asks for, so pages
 *   load images of realistic weight; the recorded titles' logos with an empty SVG of each logo's
 *   own dimensions, so a logo keeps the shape TMDB gives it, as the real one does.
 * @module
 */

import { readFileSync } from 'node:fs';
import type { BrowserContext, Route } from '@playwright/test';
import {
	recordedFixture,
	type RecordedFixtureName
} from '../src/lib/catalog/fixtures/recorded-fixtures.ts';

/** TMDB's 404 body. */
const NOT_FOUND = {
	success: false,
	status_code: 34,
	status_message: 'The resource you requested could not be found.'
};

/** TMDB's image sizes the app asks for backdrops in; every other size gets the poster image. */
const BACKDROP_SIZES: ReadonlySet<string> = new Set(['w780', 'w1280', 'original']);

const backdropImage = readFileSync(new URL('fixtures/tmdb-backdrop.jpg', import.meta.url));
const posterImage = readFileSync(new URL('fixtures/tmdb-poster.jpg', import.meta.url));

/** A recorded response's body, as an object. */
function recordedBody(name: RecordedFixtureName): Readonly<Record<string, unknown>> {
	const { body } = recordedFixture(name);
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new Error(`the recorded ${name} is not an object`);
	}
	return Object.fromEntries(Object.entries(body));
}

/** The titles a recorded list holds, by id. */
function listedTitles(
	list: Readonly<Record<string, unknown>>
): ReadonlyMap<string, Readonly<Record<string, unknown>>> {
	const results = list['results'];
	if (!Array.isArray(results)) return new Map();
	return new Map(
		results.flatMap((result: unknown) => {
			if (typeof result !== 'object' || result === null || !('id' in result)) return [];
			if (typeof result.id !== 'number') return [];
			return [[String(result.id), Object.fromEntries(Object.entries(result))] as const];
		})
	);
}

/** A listed title's artwork, which TMDB's details of that title share with its list item. */
function listedArtwork(title: Readonly<Record<string, unknown>> | undefined): object {
	if (title === undefined) return {};
	return { backdrop_path: title['backdrop_path'], poster_path: title['poster_path'] };
}

/** `list` as the only page of its list, or an empty page past it. */
function onePage(list: Readonly<Record<string, unknown>>, page: number): object {
	const results = page === 1 ? list['results'] : [];
	return { ...list, page, results, total_pages: 1 };
}

const trendingMovies = recordedBody('trending-movie');
const trendingSeries = recordedBody('trending-tv');
const animeSeries = recordedBody('discover-anime-tv');
const movie = recordedBody('movie-spirited-away');
const series = recordedBody('series-cyberpunk-edgerunners');
const season = recordedBody('season-cyberpunk-edgerunners-1');
const listedMovies = listedTitles(trendingMovies);
const listedSeries = new Map([...listedTitles(trendingSeries), ...listedTitles(animeSeries)]);

/** TMDB's answer to `url`: the status and the JSON body. */
function answer(url: URL): { readonly status: number; readonly body: unknown } {
	const path = url.pathname.replace(/^\/3/, '');
	const page = Number(url.searchParams.get('page') ?? '1');
	const found = (body: unknown): { status: number; body: unknown } => ({ status: 200, body });

	if (path === '/genre/movie/list') return found(recordedBody('genres-movie'));
	if (path === '/genre/tv/list') return found(recordedBody('genres-tv'));
	if (path === '/trending/movie/week' || path === '/discover/movie') {
		return found(onePage(trendingMovies, page));
	}
	if (path === '/trending/tv/week') return found(onePage(trendingSeries, page));
	if (path === '/discover/tv') {
		const anime = url.searchParams.get('with_keywords') !== null;
		return found(onePage(anime ? animeSeries : trendingSeries, page));
	}
	// No keyword or person stands for a phrase the app can't place: it searches by name alone.
	if (path === '/search/keyword') return found({ page: 1, total_pages: 1, results: [] });
	if (path === '/search/person') return found({ page: 1, total_pages: 1, results: [] });
	if (path === '/search/multi') {
		const query = url.searchParams.get('query')?.trim().toLowerCase();
		const results = query === 'dune' ? recordedBody('search-dune') : trendingMovies;
		return found(onePage(results, page));
	}

	const movieId = /^\/movie\/(\d+)$/.exec(path)?.[1];
	if (movieId === String(movie['id']) || (movieId !== undefined && listedMovies.has(movieId))) {
		return found({ ...movie, ...listedArtwork(listedMovies.get(movieId)), id: Number(movieId) });
	}
	const seriesId = /^\/tv\/(\d+)$/.exec(path)?.[1];
	if (seriesId === String(series['id']) || (seriesId !== undefined && listedSeries.has(seriesId))) {
		return found({ ...series, ...listedArtwork(listedSeries.get(seriesId)), id: Number(seriesId) });
	}
	const seasonOf = /^\/tv\/(\d+)\/season\/1$/.exec(path)?.[1];
	if (seasonOf === String(series['id']) || (seasonOf !== undefined && listedSeries.has(seasonOf))) {
		return found(season);
	}
	if (path === '/person/137427') return found(recordedBody('person-denis-villeneuve'));
	return { status: 404, body: NOT_FOUND };
}

/** The recorded titles' logos: their width and height, by file path. */
const logoSizes: ReadonlyMap<string, readonly [number, number]> = new Map(
	[movie, series].flatMap((title) => {
		const images = title['images'];
		if (typeof images !== 'object' || images === null || !('logos' in images)) return [];
		if (!Array.isArray(images.logos)) return [];
		return images.logos.flatMap((logo: unknown) => {
			if (typeof logo !== 'object' || logo === null) return [];
			if (!('file_path' in logo && 'width' in logo && 'height' in logo)) return [];
			const { file_path: path, width, height } = logo;
			if (typeof path !== 'string' || typeof width !== 'number' || typeof height !== 'number') {
				return [];
			}
			return [[path, [width, height]] as const];
		});
	})
);

/** Answers a request to TMDB's API. */
async function answerApi(route: Route): Promise<void> {
	const { status, body } = answer(new URL(route.request().url()));
	await route.fulfill({
		status,
		json: body,
		headers: { 'access-control-allow-origin': '*' }
	});
}

/** Answers a request to TMDB's image host: `/t/p/{size}/{file}`. */
async function answerImage(route: Route): Promise<void> {
	const [, , , size = '', file = ''] = new URL(route.request().url()).pathname.split('/');
	const logo = logoSizes.get(`/${file}`);
	const headers = { 'access-control-allow-origin': '*' };
	if (logo !== undefined) {
		const [width, height] = logo;
		await route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"/>`,
			headers
		});
		return;
	}
	await route.fulfill({
		status: 200,
		contentType: 'image/jpeg',
		body: BACKDROP_SIZES.has(size) ? backdropImage : posterImage,
		headers
	});
}

/**
 * Answers every request `context` makes to TMDB from the recorded fixtures: a browser context, or
 * a page (Electron's windows, whose context doesn't route).
 */
export async function routeTmdbFixtures(context: Pick<BrowserContext, 'route'>): Promise<void> {
	await context.route('https://api.themoviedb.org/**', answerApi);
	await context.route('https://image.tmdb.org/**', answerImage);
}

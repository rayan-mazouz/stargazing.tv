/**
 * TMDB for the end-to-end suites and the budgets, from the catalog's recorded fixtures: no test
 * calls TMDB. `routeTmdbFixtures` answers every request a browser context makes to TMDB's API
 * and image host:
 *
 * - the recorded requests with their recorded responses (genres, trending, anime, the "dune"
 *   search, Spirited Away, Cyberpunk: Edgerunners and its first season, Denis Villeneuve);
 * - every other list (other discover queries, other searches) with a list of the same kind, so
 *   each home row and browse page has titles; lists have one page, and any later page is empty;
 * - the details of each title a recorded list holds with the recorded title of its kind, its id
 *   swapped, so the home page's featured banner and every card lead to a full page;
 * - anything else with TMDB's own 404;
 * - images with a backdrop-sized or a poster-sized JPEG, by the size the app asks for, so pages
 *   load images of realistic weight.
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

/** The ids of the titles a recorded list holds. */
function listedIds(list: Readonly<Record<string, unknown>>): ReadonlySet<string> {
	const results = list['results'];
	if (!Array.isArray(results)) return new Set();
	const ids = results.flatMap((result: unknown) => {
		if (typeof result !== 'object' || result === null || !('id' in result)) return [];
		return typeof result.id === 'number' ? [String(result.id)] : [];
	});
	return new Set(ids);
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
const listedMovies = listedIds(trendingMovies);
const listedSeries = new Set([...listedIds(trendingSeries), ...listedIds(animeSeries)]);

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
	if (path === '/search/multi') {
		const query = url.searchParams.get('query')?.trim().toLowerCase();
		const results = query === 'dune' ? recordedBody('search-dune') : trendingMovies;
		return found(onePage(results, page));
	}

	const movieId = /^\/movie\/(\d+)$/.exec(path)?.[1];
	if (movieId === String(movie['id']) || (movieId !== undefined && listedMovies.has(movieId))) {
		return found({ ...movie, id: Number(movieId) });
	}
	const seriesId = /^\/tv\/(\d+)$/.exec(path)?.[1];
	if (seriesId === String(series['id']) || (seriesId !== undefined && listedSeries.has(seriesId))) {
		return found({ ...series, id: Number(seriesId) });
	}
	const seasonOf = /^\/tv\/(\d+)\/season\/1$/.exec(path)?.[1];
	if (seasonOf === String(series['id']) || (seasonOf !== undefined && listedSeries.has(seasonOf))) {
		return found(season);
	}
	if (path === '/person/137427') return found(recordedBody('person-denis-villeneuve'));
	return { status: 404, body: NOT_FOUND };
}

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
	const size = new URL(route.request().url()).pathname.split('/')[3] ?? '';
	await route.fulfill({
		status: 200,
		contentType: 'image/jpeg',
		body: BACKDROP_SIZES.has(size) ? backdropImage : posterImage,
		headers: { 'access-control-allow-origin': '*' }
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

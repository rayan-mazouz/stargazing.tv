<!--
@component
The home page: the featured title, "continue watching" and the watchlist (when they hold titles,
each leading to the Library page), the top movie and series picks for the user (see
`recommendations`), the week's trending movies, series and anime, and rows by genre, each leading
to its browse page, with the "Because you watched" rows spread among them: one after each
trending row, then one after every second genre row. A recommendation row shows only once the
library holds titles to recommend from, and hides when it has nothing to offer. Going back to it
shows each catalog and recommendation row as the user left it (see `list-place`).
-->
<script lang="ts" module>
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { KeptPlaces } from '#lib/title/kept-places.ts';
	import type { PageLists } from '#lib/title/list-place.svelte.ts';

	const kept = new KeptPlaces<PageLists<TitleSummary>>();
</script>

<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { browseHref } from '#lib/browse/browse-links.ts';
	import { FeaturedBanner } from '#lib/home/featured-banner.svelte.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { isEmptyList, LibraryLists } from '#lib/library/library-lists.svelte.ts';
	import {
		keptList,
		RecommendationLists,
		type RecommendedList
	} from '#lib/recommendations/recommendation-lists.svelte.ts';
	import TrailerButton from '#lib/trailers/TrailerButton.svelte';
	import { ListPlace } from '#lib/title/list-place.svelte.ts';
	import { PagedList } from '#lib/title/paged-list.svelte.ts';
	import { titleHref } from '#lib/title/title-links.ts';
	import TitleHero from '#lib/title/TitleHero.svelte';
	import TitleRow from '#lib/title/TitleRow.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const place = new ListPlace<TitleSummary>({
		id: 'home',
		kept,
		owner: () => data,
		lists: (): PageLists<TitleSummary> =>
			new Map([
				['top-picks:movie', topMovies],
				['top-picks:tv', topSeries],
				...becauseLists.map((list, index) => [`because:${String(index)}`, list] as const),
				['trending-movies', trendingMovies],
				['trending-series', trendingSeries],
				['anime', anime],
				...genreLists.map(({ name, list }) => [name, list] as const)
			]),
		filters: () => data.services.settings.contentFilters
	});

	const library = getLibrary();
	// The root layout's services never change.
	// svelte-ignore state_referenced_locally
	const libraryLists = new LibraryLists(library, data.services.catalog);
	const libraryHref = resolve('/library');
	// svelte-ignore state_referenced_locally
	const recommendations = new RecommendationLists(library, data.services.catalog);
	const topMovies = $derived(
		keptList(place.restored('top-picks:movie'), recommendations.topMovies)
	);
	const topSeries = $derived(keptList(place.restored('top-picks:tv'), recommendations.topSeries));
	const becauseLists = $derived(
		recommendations.because.map((list, index) =>
			keptList(place.restored(`because:${String(index)}`), list)
		)
	);
	/** The "Because you watched" rows among the trending rows: one after each. */
	const BECAUSE_AMONG_TRENDING = 3;

	const featured = $derived(new FeaturedBanner(data.featured));
	const catalog = $derived(data.services.catalog);
	const trendingMovies: PagedList<TitleSummary> = $derived(
		place.restored('trending-movies') ?? new PagedList(data.trendingMovies)
	);
	const trendingSeries: PagedList<TitleSummary> = $derived(
		place.restored('trending-series') ?? new PagedList((context) => catalog.trending('tv', context))
	);
	const anime: PagedList<TitleSummary> = $derived(
		place.restored('anime') ??
			new PagedList((context) =>
				catalog.discover({ kind: 'tv', anime: true, sort: 'popularity' }, context)
			)
	);
	const genreLists = $derived(
		data.genreRows.map((row, index) => {
			const name = `genre:${row.kind}:${String(row.genre.id)}`;
			return {
				row,
				name,
				becauseList:
					index % 2 === 1 ? becauseLists[BECAUSE_AMONG_TRENDING + (index - 1) / 2] : undefined,
				heading:
					row.kind === 'movie'
						? m.home_genre_movies({ genre: row.genre.name })
						: m.home_genre_series({ genre: row.genre.name }),
				list:
					place.restored(name) ?? new PagedList((context) => catalog.discover(row.query, context))
			};
		})
	);
</script>

<svelte:head>
	<title>{m.app_name()}</title>
	<meta name="description" content={m.app_tagline()} />
</svelte:head>

<h1 class="sr-only">{m.home_title()}</h1>

{#if featured.current.status !== 'none'}
	{@const current = featured.current}
	{@const details = current.status === 'loaded' ? current.details : undefined}
	<TitleHero
		title={current.title}
		{details}
		loading={current.status === 'loading'}
		headingLevel={2}
		clampOverview
	>
		{#snippet actions()}
			<a
				href={titleHref(current.title.kind, current.title.id)}
				class={buttonVariants({ variant: 'primary', size: 'lg' })}
			>
				{m.action_details()}
			</a>
			{#if details?.trailer !== undefined}
				<TrailerButton trailer={details.trailer} titleName={current.title.name} />
			{/if}
		{/snippet}
	</TitleHero>
{/if}

<div class="flex flex-col gap-10 py-8">
	{#if library.continueWatching.length > 0 && !isEmptyList(libraryLists.continueWatching.list)}
		<TitleRow
			heading={m.library_continue_watching()}
			list={libraryLists.continueWatching.list}
			note={libraryLists.continueWatchingNote}
			eager
		>
			{#snippet action()}{@render seeAll(libraryHref, m.library_continue_watching())}{/snippet}
		</TitleRow>
	{/if}
	{#if library.watchlist.length > 0 && !isEmptyList(libraryLists.watchlist)}
		<TitleRow heading={m.library_watchlist()} list={libraryLists.watchlist}>
			{#snippet action()}{@render seeAll(libraryHref, m.library_watchlist())}{/snippet}
		</TitleRow>
	{/if}
	{#if !isEmptyList(topMovies)}
		<TitleRow heading={m.home_top_movie_picks()} list={topMovies} />
	{/if}
	{#if !isEmptyList(topSeries)}
		<TitleRow heading={m.home_top_series_picks()} list={topSeries} />
	{/if}
	<TitleRow heading={m.home_trending_movies()} list={trendingMovies} eager>
		{#snippet action()}{@render seeAll(browseHref('movies'), m.home_trending_movies())}{/snippet}
	</TitleRow>
	{@render because(becauseLists[0])}
	<TitleRow heading={m.home_trending_series()} list={trendingSeries}>
		{#snippet action()}{@render seeAll(browseHref('series'), m.home_trending_series())}{/snippet}
	</TitleRow>
	{@render because(becauseLists[1])}
	<TitleRow heading={m.home_anime()} list={anime}>
		{#snippet action()}{@render seeAll(browseHref('anime'), m.home_anime())}{/snippet}
	</TitleRow>
	{@render because(becauseLists[2])}
	{#each genreLists as { row, heading, list, becauseList } (`${row.kind}:${String(row.genre.id)}`)}
		<TitleRow {heading} {list}>
			{#snippet action()}
				{@const category = row.kind === 'movie' ? 'movies' : 'series'}
				{@render seeAll(
					browseHref(category, { kind: row.kind, genre: row.genre.id, sort: 'popularity' }),
					heading
				)}
			{/snippet}
		</TitleRow>
		{@render because(becauseList)}
	{/each}
</div>

{#snippet because(list: RecommendedList | undefined)}
	{#if list !== undefined && !isEmptyList(list)}
		<TitleRow
			heading={list.name === undefined
				? m.home_more_like_watched()
				: m.home_because_you_watched({ title: list.name })}
			{list}
		/>
	{/if}
{/snippet}

{#snippet seeAll(href: ResolvedPathname, list: string)}
	<a
		{href}
		aria-label={m.action_see_all_of({ list })}
		class={buttonVariants({ variant: 'link', size: 'md', className: 'min-w-touch-target' })}
	>
		{m.action_see_all()}
	</a>
{/snippet}

<!--
@component
The home page: the featured title, the trending movies, series and anime, and rows by genre, each leading to its browse page. Going back to it shows each row as the user left it (see
`list-place`). Continue watching and the watchlist arrive with the library.
-->
<script lang="ts" module>
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { KeptPlaces } from '#lib/title/kept-places.ts';
	import type { PageLists } from '#lib/title/list-place.svelte.ts';

	const kept = new KeptPlaces<PageLists<TitleSummary>>();
</script>

<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import type { ResolvedPathname } from '$app/types';
	import { browseHref } from '#lib/browse/browse-links.ts';
	import { TRENDING_ANIME } from '#lib/home/home-rows.ts';
	import { m } from '#lib/i18n/messages/messages.js';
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
				['trending-movies', trendingMovies],
				['trending-series', trendingSeries],
				['anime', anime],
				...genreLists.map(({ name, list }) => [name, list] as const)
			]),
		filters: () => data.services.settings.contentFilters
	});

	const catalog = $derived(data.services.catalog);
	const trendingMovies: PagedList<TitleSummary> = $derived(
		place.restored('trending-movies') ?? new PagedList(data.trendingMovies)
	);
	const trendingSeries: PagedList<TitleSummary> = $derived(
		place.restored('trending-series') ?? new PagedList((context) => catalog.trendingSeries(context))
	);
	const anime: PagedList<TitleSummary> = $derived(
		place.restored('anime') ?? new PagedList((context) => catalog.discover(TRENDING_ANIME, context))
	);
	const genreLists = $derived(
		data.genreRows.map((row) => {
			const name = `genre:${row.kind}:${String(row.genre.id)}`;
			return {
				row,
				name,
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

{#if data.featured !== undefined}
	{@const featured = data.featured}
	<TitleHero title={featured.title} details={featured.details} headingLevel={2} clampOverview>
		{#snippet actions()}
			<a
				href={titleHref(featured.title.kind, featured.title.id)}
				class={buttonVariants({ variant: 'primary', size: 'lg' })}
			>
				{m.action_details()}
			</a>
			{#if featured.details?.trailer !== undefined}
				<TrailerButton trailer={featured.details.trailer} titleName={featured.title.name} />
			{/if}
		{/snippet}
	</TitleHero>
{/if}

<div class="flex flex-col gap-10 py-8">
	<TitleRow heading={m.home_trending_movies()} list={trendingMovies} eager>
		{#snippet action()}{@render seeAll(browseHref('movies'), m.home_trending_movies())}{/snippet}
	</TitleRow>
	<TitleRow heading={m.home_trending_series()} list={trendingSeries}>
		{#snippet action()}{@render seeAll(browseHref('series'), m.home_trending_series())}{/snippet}
	</TitleRow>
	<TitleRow heading={m.home_anime()} list={anime}>
		{#snippet action()}{@render seeAll(browseHref('anime'), m.home_anime())}{/snippet}
	</TitleRow>
	{#each genreLists as { row, heading, list } (`${row.kind}:${String(row.genre.id)}`)}
		<TitleRow {heading} {list}>
			{#snippet action()}
				{@const category = row.kind === 'movie' ? 'movies' : 'series'}
				{@render seeAll(
					browseHref(category, { kind: row.kind, genre: row.genre.id, sort: 'popularity' }),
					heading
				)}
			{/snippet}
		</TitleRow>
	{/each}
</div>

{#snippet seeAll(href: ResolvedPathname, list: string)}
	<a
		{href}
		aria-label={m.action_see_all_of({ list })}
		class={buttonVariants({ variant: 'link', size: 'md' })}
	>
		{m.action_see_all()}
	</a>
{/snippet}

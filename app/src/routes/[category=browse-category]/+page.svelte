<!--
@component
A browse page: All (movies and series together), Movies, Series or Anime, with its filters and sort, and the titles in a grid that
loads page by page. Going back to it shows every page the grid had loaded, scrolled where the user
was (see `list-place`).
-->
<script lang="ts" module>
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { KeptPlaces } from '#lib/title/kept-places.ts';
	import type { PageLists } from '#lib/title/list-place.svelte.ts';

	const kept = new KeptPlaces<PageLists<TitleSummary>>();
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import BrowseFilters from '#lib/browse/BrowseFilters.svelte';
	import { browseHref } from '#lib/browse/browse-links.ts';
	import type { BrowseCategory, BrowseFilters as Filters } from '#lib/browse/browse-query.ts';
	import FilterIcon from '~icons/mingcute/filter-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import EmptyState from '#lib/shell/EmptyState.svelte';
	import { ListPlace } from '#lib/title/list-place.svelte.ts';
	import { PagedList } from '#lib/title/paged-list.svelte.ts';
	import TitleGrid from '#lib/title/TitleGrid.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const HEADINGS: Readonly<Record<BrowseCategory, () => string>> = {
		all: m.navigation_all,
		movies: m.navigation_movies,
		series: m.navigation_series,
		anime: m.navigation_anime
	};

	const heading = $derived(HEADINGS[data.category]());
	const place = new ListPlace<TitleSummary>({
		id: 'browse',
		kept,
		owner: () => data,
		lists: (): PageLists<TitleSummary> => new Map([['titles', titles]]),
		filters: () => data.services.settings.contentFilters
	});
	const titles: PagedList<TitleSummary> = $derived(
		place.restored('titles') ?? new PagedList(data.titles)
	);
</script>

<svelte:head>
	<title>{m.page_title({ page: heading })}</title>
</svelte:head>

<div class="flex flex-col gap-6 px-4 py-8 sm:px-8">
	<h1 class="text-3xl font-bold">{heading}</h1>
	<BrowseFilters
		category={data.category}
		filters={data.filters}
		genres={data.genres}
		currentYear={data.currentYear}
		onchange={(filters: Filters) => {
			void goto(browseHref(data.category, filters), { reset: false });
		}}
	/>
	{#if titles.isEmpty && titles.status.kind === 'complete'}
		<EmptyState heading={m.browse_empty()} text={m.browse_empty_hint()}>
			{#snippet icon()}<FilterIcon aria-hidden="true" />{/snippet}
		</EmptyState>
	{:else}
		<TitleGrid list={titles} label={m.browse_results({ category: heading })} />
	{/if}
</div>

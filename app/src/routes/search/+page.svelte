<!--
@component
The search page: the results of the query in its URL, which the search field in the header
(`SearchField`) writes as the user types, in a section per category (movies, series, anime,
people; see `search-categories`), the category of the best match first. More results load as the
user reaches the end, each joining its section; going back to the page shows every page loaded,
scrolled where the user was (see `list-place`).
-->
<script lang="ts" module>
	import type { SearchResult } from '#lib/catalog/search.ts';
	import { KeptPlaces } from '#lib/title/kept-places.ts';
	import type { PageLists } from '#lib/title/list-place.svelte.ts';

	const kept = new KeptPlaces<PageLists<SearchResult>>();
</script>

<script lang="ts">
	import { Button } from 'horizon-design';
	import { invalidate } from '$app/navigation';
	import SearchIcon from '~icons/mingcute/search-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import EmptyState from '#lib/shell/EmptyState.svelte';
	import PersonCard from '#lib/person/PersonCard.svelte';
	import { PERSON_GRID_CLASS, TITLE_GRID_CLASS, TITLE_GRID_SIZES } from '#lib/title/card-grid.ts';
	import { searchSections, type SearchSection } from '#lib/search/search-categories.ts';
	import { SEARCH_DEPENDENCY } from '#lib/search/search-query.ts';
	import { FOCUS_GROUP } from '#lib/input/spatial-navigation.ts';
	import { catalogErrorMessage } from '#lib/shell/catalog-error-message.ts';
	import { blocksDown } from '#lib/title/list-focus.ts';
	import ListStatus from '#lib/title/ListStatus.svelte';
	import { ListPlace } from '#lib/title/list-place.svelte.ts';
	import { PagedList } from '#lib/title/paged-list.svelte.ts';
	import TitleCard from '#lib/title/TitleCard.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const resultsId = $props.id();

	const place = new ListPlace<SearchResult>({
		id: 'search',
		kept,
		owner: () => data,
		lists: (): PageLists<SearchResult> =>
			new Map(results === undefined ? [] : [['results', results]]),
		filters: () => data.services.settings.contentFilters
	});
	const results: PagedList<SearchResult> | undefined = $derived(
		data.results.ok
			? (place.restored('results') ?? new PagedList<SearchResult>(data.results.value))
			: undefined
	);
	const sections = $derived(searchSections(results?.items ?? []));

	const HEADINGS: Readonly<Record<SearchSection['category'], () => string>> = {
		movies: m.navigation_movies,
		series: m.navigation_series,
		anime: m.navigation_anime,
		people: m.search_people
	};

	function headingId(section: SearchSection): string {
		return `${resultsId}-${section.category}-heading`;
	}
</script>

<svelte:head>
	<title>{m.page_title({ page: m.search_heading() })}</title>
</svelte:head>

<div class="flex flex-col gap-8 px-4 py-8 sm:px-8">
	<h1 class="sr-only">{m.search_heading()}</h1>

	{#if !data.results.ok}
		{#if data.results.error.kind !== 'aborted'}
			<div class="flex flex-col items-start gap-3" role="status">
				<p class="text-lg text-fg-2">{catalogErrorMessage(data.results.error)}</p>
				<Button
					variant="tint"
					size="lg"
					onclick={() => {
						void invalidate(SEARCH_DEPENDENCY);
					}}
				>
					{m.action_retry()}
				</Button>
			</div>
		{/if}
	{:else if data.query.trim() === ''}
		<p class="text-lg text-fg-2">{m.search_prompt()}</p>
	{:else if results !== undefined}
		{#if results.isEmpty && results.status.kind === 'complete'}
			<EmptyState heading={m.search_empty({ query: data.query })} text={m.search_empty_hint()}>
				{#snippet icon()}<SearchIcon aria-hidden="true" />{/snippet}
			</EmptyState>
		{/if}
		<div class="flex flex-col gap-8" {@attach results.attach}>
			{#each sections as section, index (section.category)}
				{@const blockExit = index === sections.length - 1 && blocksDown(results)}
				<section class="flex flex-col gap-4" aria-labelledby={headingId(section)}>
					<h2 id={headingId(section)} class="text-xl font-semibold">
						{HEADINGS[section.category]()}
					</h2>
					{#if section.category === 'people'}
						<ul
							class={[FOCUS_GROUP, PERSON_GRID_CLASS]}
							data-block-exit={blockExit ? 'down' : undefined}
						>
							{#each section.people as person (person.id)}
								<li>
									<PersonCard
										elementId={`${resultsId}-person-${String(person.id)}`}
										id={person.id}
										name={person.name}
										profilePath={person.profilePath}
										role={person.knownForDepartment}
									/>
								</li>
							{/each}
						</ul>
					{:else}
						<ul
							class={[FOCUS_GROUP, TITLE_GRID_CLASS]}
							data-block-exit={blockExit ? 'down' : undefined}
						>
							{#each section.titles as title (`${title.kind}:${String(title.id)}`)}
								<li>
									<TitleCard
										elementId={`${resultsId}-${title.kind}-${String(title.id)}`}
										{title}
										sizes={TITLE_GRID_SIZES}
									/>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/each}
			<ul class={TITLE_GRID_CLASS}>
				<ListStatus list={results} skeletons={6} nearness={{ margin: '800px 0px' }} />
			</ul>
		</div>
	{/if}
</div>

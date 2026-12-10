<!--
@component
The search page: the results (movies, series and people) of the query in its URL, which the
header's search field (`HeaderSearch`) writes as the user types. Titles and people are listed
apart, and more results load as the user reaches the end; going back to the page shows every page loaded, scrolled
where the user was (see `list-place`).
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
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import PersonCard from '#lib/person/PersonCard.svelte';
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
	const titles = $derived(
		(results?.items ?? []).filter((item): item is TitleSummary => item.kind !== 'person')
	);
	const people = $derived(
		(results?.items ?? []).flatMap((item) => (item.kind === 'person' ? [item] : []))
	);

	const SIZES =
		'(min-width: 96rem) 12rem, (min-width: 64rem) 11rem, (min-width: 40rem) 10rem, 45vw';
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
			<p class="text-lg text-fg-2" role="status">{m.search_empty({ query: data.query })}</p>
		{/if}
		{#if people.length > 0}
			<section class="flex flex-col gap-1" aria-labelledby="people-heading">
				<h2 id="people-heading" class="text-xl font-semibold">{m.search_people()}</h2>
				<!-- The row scrolls, so it clips what overflows it: its padding leaves room on every side
				for a focused card's ring and its lift. -->
				<ul
					class="-mx-4 flex scroll-px-4 [scrollbar-width:none] gap-4 overflow-x-auto px-4 py-4 pointer-coarse:snap-x"
				>
					{#each people as person (person.id)}
						<li class="w-28 shrink-0 snap-start lg:w-36">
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
			</section>
		{/if}
		<section class="flex flex-col gap-3" aria-labelledby="titles-heading">
			{#if titles.length > 0}
				<h2 id="titles-heading" class="text-xl font-semibold">{m.search_titles()}</h2>
			{/if}
			<ul
				aria-labelledby="titles-heading"
				data-block-exit={blocksDown(results) ? 'down' : undefined}
				class="{FOCUS_GROUP} grid grid-cols-[repeat(auto-fill,minmax(min(9rem,40vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
				{@attach results.attach}
			>
				{#each titles as title (`${title.kind}:${String(title.id)}`)}
					<li>
						<TitleCard
							elementId={`${resultsId}-${title.kind}-${String(title.id)}`}
							{title}
							sizes={SIZES}
						/>
					</li>
				{/each}
				<ListStatus list={results} skeletons={6} nearness={{ margin: '800px 0px' }} />
			</ul>
		</section>
	{/if}
</div>

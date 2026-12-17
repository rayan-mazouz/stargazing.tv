<!--
@component
A section of titles under its heading, its cards wrapping onto as many lines as they need: home
rows, a title's recommendations and collection. It shows its list's first
page (a section never grows as the page scrolls), which a section the page didn't load loads as it
nears the screen. Entering the section with the arrows focuses the card last focused in it, at
first its first card, and up from the cards reaches the heading's link. Its posters load at a low
priority: the pages it is on (the home page, a title's) have a backdrop, which comes first.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { TITLE_GRID_CLASS, TITLE_GRID_SIZES } from './card-grid.ts';
	import ListStatus from './ListStatus.svelte';
	import TitleCard from './TitleCard.svelte';
	import type { PagedList } from './paged-list.svelte.ts';

	let {
		heading,
		list,
		headingLevel = 2,
		eager = false,
		note,
		action
	}: {
		heading: string;
		list: PagedList<TitleSummary>;
		headingLevel?: 2 | 3;
		/** Loads the first posters at once: the section is on the first screen. */
		eager?: boolean;
		/** A line under a card's year, such as the episode a series goes on with. */
		note?: ((title: TitleSummary) => string | undefined) | undefined;
		/** A link after the heading, such as "See all". */
		action?: Snippet;
	} = $props();

	/** The skeletons a loading section shows: about two lines of cards on a wide screen. */
	const SKELETONS = 12;

	const headingId = $props.id();
	const firstCard = $derived(list.items[0]);

	function cardId(title: TitleSummary): string {
		return `${headingId}-${title.kind}-${String(title.id)}`;
	}
</script>

<section
	aria-labelledby={headingId}
	class="flex flex-col gap-4 px-4 sm:px-8"
	data-focus={firstCard === undefined ? undefined : cardId(firstCard)}
	{@attach list.attach}
>
	<div class="flex min-h-touch-target flex-wrap items-center gap-x-3">
		<svelte:element this={`h${String(headingLevel)}`} id={headingId} class="text-xl font-semibold">
			{heading}
		</svelte:element>
		{@render action?.()}
	</div>
	<ul class={TITLE_GRID_CLASS}>
		{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
			<li>
				<TitleCard
					elementId={cardId(title)}
					{title}
					note={note?.(title)}
					sizes={TITLE_GRID_SIZES}
					loading={eager && index < 8 ? 'eager' : 'lazy'}
					fetchpriority="low"
				/>
			</li>
		{/each}
		{#if list.isEmpty || list.status.kind !== 'idle'}
			<ListStatus {list} skeletons={SKELETONS} />
		{/if}
	</ul>
</section>

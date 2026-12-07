<!--
@component
A grid of titles that loads its next page as the user reaches its end: browse pages, search
results. Its columns follow the width of the screen. The grid is a group of spatial navigation:
entering it with the arrows focuses the card last focused in it, and while more titles are coming,
down stays in it rather than jumping past the titles still to load.
-->
<script lang="ts">
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { FOCUS_GROUP } from '#lib/input/spatial-navigation.ts';
	import { blocksDown } from './list-focus.ts';
	import ListStatus from './ListStatus.svelte';
	import TitleCard from './TitleCard.svelte';
	import type { PagedList } from './paged-list.svelte.ts';

	let {
		list,
		label,
		note
	}: {
		list: PagedList<TitleSummary>;
		label: string;
		/** A line under a card's year, such as the episode a series goes on with. */
		note?: ((title: TitleSummary) => string | undefined) | undefined;
	} = $props();

	const gridId = $props.id();

	const SIZES =
		'(min-width: 96rem) 12rem, (min-width: 64rem) 11rem, (min-width: 40rem) 10rem, 45vw';
</script>

<ul
	aria-label={label}
	class={[
		FOCUS_GROUP,
		'grid grid-cols-[repeat(auto-fill,minmax(min(9rem,40vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]'
	]}
	data-block-exit={blocksDown(list) ? 'down' : undefined}
	{@attach list.attach}
>
	{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
		<li>
			<TitleCard
				elementId={`${gridId}-${title.kind}-${String(title.id)}`}
				{title}
				note={note?.(title)}
				sizes={SIZES}
				loading={index < 12 ? 'eager' : 'lazy'}
			/>
		</li>
	{/each}
	<ListStatus {list} skeletons={list.isEmpty ? 12 : 6} nearness={{ margin: '800px 0px' }} />
</ul>

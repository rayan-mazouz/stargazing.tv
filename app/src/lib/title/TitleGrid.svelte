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
	import { TITLE_GRID_CLASS, TITLE_GRID_SIZES } from './card-grid.ts';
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
</script>

<ul
	aria-label={label}
	class={[FOCUS_GROUP, TITLE_GRID_CLASS]}
	data-block-exit={blocksDown(list) ? 'down' : undefined}
	{@attach list.attach}
>
	{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
		<li>
			<TitleCard
				elementId={`${gridId}-${title.kind}-${String(title.id)}`}
				{title}
				note={note?.(title)}
				sizes={TITLE_GRID_SIZES}
				loading={index < 12 ? 'eager' : 'lazy'}
			/>
		</li>
	{/each}
	<ListStatus {list} skeletons={list.isEmpty ? 12 : 6} nearness={{ margin: '800px 0px' }} />
</ul>

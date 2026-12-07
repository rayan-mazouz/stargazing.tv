<!--
@component
A grid of titles that loads its next page as the user reaches its end: browse pages, search
results. Its columns follow the width of the screen.
-->
<script lang="ts">
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import ListStatus from './ListStatus.svelte';
	import TitleCard from './TitleCard.svelte';
	import type { PagedList } from './paged-list.svelte.ts';

	let { list, label }: { list: PagedList<TitleSummary>; label: string } = $props();

	const SIZES =
		'(min-width: 96rem) 12rem, (min-width: 64rem) 11rem, (min-width: 40rem) 10rem, 45vw';
</script>

<ul
	aria-label={label}
	class="grid grid-cols-[repeat(auto-fill,minmax(min(9rem,40vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
	{@attach list.attach}
>
	{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
		<li><TitleCard {title} sizes={SIZES} loading={index < 12 ? 'eager' : 'lazy'} /></li>
	{/each}
	<ListStatus {list} skeletons={list.isEmpty ? 12 : 6} nearness={{ margin: '800px 0px' }} />
</ul>

<!--
@component
A row of titles under its heading, scrolling sideways: home rows, a title's recommendations. The
row loads its next page as its end comes into view, and a row whose first page wasn't loaded by
the page loads it as the row nears the screen. Previous and next buttons scroll it by a screenful
for a mouse; touch swipes it, and focus moving along it scrolls it into view.
-->
<script lang="ts">
	import { IconButton } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import LeftIcon from '~icons/mingcute/left-line';
	import RightIcon from '~icons/mingcute/right-line';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import ListStatus from './ListStatus.svelte';
	import TitleCard from './TitleCard.svelte';
	import type { PagedList } from './paged-list.svelte.ts';
	import { whenNear } from './when-near.ts';

	let {
		heading,
		list,
		headingLevel = 2,
		eager = false,
		action
	}: {
		heading: string;
		list: PagedList<TitleSummary>;
		headingLevel?: 2 | 3;
		/** Loads the first posters at once: the row is on the first screen. */
		eager?: boolean;
		/** A link after the heading, such as "See all". */
		action?: Snippet;
	} = $props();

	const headingId = $props.id();
	let scroller: HTMLElement | undefined = $state();

	const ITEM_CLASS = 'w-32 shrink-0 snap-start sm:w-36 lg:w-40 2xl:w-48';
	const SIZES = '(min-width: 96rem) 12rem, (min-width: 64rem) 10rem, (min-width: 40rem) 9rem, 8rem';

	function scrollByScreen(direction: 1 | -1): void {
		if (scroller === undefined) return;
		const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
		scroller.scrollBy({ left: direction * scroller.clientWidth * 0.9, behavior });
	}
</script>

<section
	aria-labelledby={headingId}
	class="flex flex-col gap-3"
	{@attach list.attach}
	{@attach whenNear(() => {
		if (list.isEmpty) void list.loadMore();
	})}
>
	<div class="flex items-center gap-3 px-4 sm:px-8">
		<svelte:element this={`h${String(headingLevel)}`} id={headingId} class="text-xl font-semibold">
			{heading}
		</svelte:element>
		{@render action?.()}
		<div class="ms-auto hidden gap-1 pointer-fine:flex">
			<IconButton
				label={m.row_previous()}
				variant="ghost"
				size="lg"
				onclick={() => {
					scrollByScreen(-1);
				}}
			>
				<LeftIcon />
			</IconButton>
			<IconButton
				label={m.row_next()}
				variant="ghost"
				size="lg"
				onclick={() => {
					scrollByScreen(1);
				}}
			>
				<RightIcon />
			</IconButton>
		</div>
	</div>
	<ul
		bind:this={scroller}
		data-scroll-row
		class="relative flex snap-x scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-3 sm:scroll-px-8 sm:gap-4 sm:px-8"
	>
		{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
			<li class={ITEM_CLASS}>
				<TitleCard {title} sizes={SIZES} loading={eager && index < 8 ? 'eager' : 'lazy'} />
			</li>
		{/each}
		<ListStatus
			{list}
			skeletons={list.isEmpty ? 8 : 3}
			nearness={{ margin: '0px 100%', withinRow: true }}
			itemClass={ITEM_CLASS}
		/>
	</ul>
</section>

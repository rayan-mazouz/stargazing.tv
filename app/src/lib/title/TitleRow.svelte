<!--
@component
A row of titles under its heading, scrolling sideways: home rows, a title's recommendations. The
row loads its next page as its end comes into view, and a row whose first page wasn't loaded by
the page loads it as the row nears the screen. Previous and next buttons scroll it by a screenful
for a mouse; touch swipes it (snapping to the cards), and focus moving along it scrolls it into
view. The row is a group of spatial navigation: entering it with the arrows focuses the card last
focused in it, at first its first card, and up from the cards reaches the heading's link. The list
keeps how far the row is scrolled, so going back to the page shows the row where the user left
it.
-->
<script lang="ts">
	import { IconButton } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import LeftIcon from '~icons/mingcute/left-line';
	import RightIcon from '~icons/mingcute/right-line';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { NOT_NAVIGABLE } from '#lib/input/spatial-navigation.ts';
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
		/** Loads the first posters at once: the row is on the first screen. */
		eager?: boolean;
		/** A line under a card's year, such as the episode a series goes on with. */
		note?: ((title: TitleSummary) => string | undefined) | undefined;
		/** A link after the heading, such as "See all". */
		action?: Snippet;
	} = $props();

	const headingId = $props.id();
	const firstCard = $derived(list.items[0]);
	let scroller: HTMLElement | undefined = $state();

	const ITEM_CLASS = 'w-32 shrink-0 snap-start sm:w-36 lg:w-40 2xl:w-48';
	const SIZES = '(min-width: 96rem) 12rem, (min-width: 64rem) 10rem, (min-width: 40rem) 9rem, 8rem';

	/** Scrolls the row to where its list was left, and keeps track of it from there. */
	function keepScroll(rowList: PagedList<TitleSummary>): Attachment<HTMLElement> {
		return (element) => {
			element.scrollLeft = rowList.scrollPosition;
			const record = (): void => {
				rowList.scrollPosition = element.scrollLeft;
			};
			element.addEventListener('scroll', record, { passive: true });
			return () => {
				element.removeEventListener('scroll', record);
			};
		};
	}

	function cardId(title: TitleSummary): string {
		return `${headingId}-${title.kind}-${String(title.id)}`;
	}

	function scrollByScreen(direction: 1 | -1): void {
		if (scroller === undefined) return;
		const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
		scroller.scrollBy({ left: direction * scroller.clientWidth * 0.9, behavior });
	}
</script>

<section
	aria-labelledby={headingId}
	class="reveal-on-scroll flex flex-col gap-1"
	data-focus={firstCard === undefined ? undefined : cardId(firstCard)}
	{@attach list.attach}
>
	<div class="flex items-center gap-3 px-4 sm:px-8">
		<svelte:element this={`h${String(headingLevel)}`} id={headingId} class="text-xl font-semibold">
			{heading}
		</svelte:element>
		{@render action?.()}
		<!-- The arrows scroll a row a screen at a time; the cards' own left and right do the same
		step by step, so with the keys or a remote the row is entered at its cards, never here. -->
		<div class={`ms-auto hidden gap-1 pointer-fine:flex ${NOT_NAVIGABLE}`}>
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
	<!-- The row scrolls, so it clips what overflows it: its padding leaves room on every side for a
	focused card's ring and its lift. -->
	<ul
		bind:this={scroller}
		{@attach keepScroll(list)}
		data-scroll-row
		class="relative flex scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto overscroll-x-contain px-4 py-4 sm:scroll-px-8 sm:gap-4 sm:px-8 pointer-coarse:snap-x"
	>
		{#each list.items as title, index (`${title.kind}:${String(title.id)}`)}
			<li class={ITEM_CLASS}>
				<TitleCard
					elementId={cardId(title)}
					{title}
					note={note?.(title)}
					sizes={SIZES}
					loading={eager && index < 8 ? 'eager' : 'lazy'}
				/>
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

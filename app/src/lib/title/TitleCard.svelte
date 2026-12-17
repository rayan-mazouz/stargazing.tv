<!--
@component
A title in a list: its poster, name, year and TMDB rating, linking to its page, with how far the
user got when they started it (a movie, or a series' latest episode). Resting the pointer
on it with the mouse opens its preview after a moment; with a keyboard, remote or controller,
holding `select` on it does, with the focus in the preview (see `title-preview`), and a short
press opens the title's page. A touch held on it opens the preview of the card the finger rests
on: a press that slides follows the finger, and only the card it settles on shows one.
The whole card grows a little under the pointer or focus, by `transform` only, its focus ring
with it (the poster alone would cover the ring's top). Its element id, unique
in the page, lets its row remember it as the card last focused (see `spatial-navigation`).
-->
<script lang="ts">
	import { getInput, HOLD_SELECT, HOLD_SELECT_EVENT } from '#lib/input/input-controller.ts';
	import { TITLE_PRESS_FOLLOW, TITLE_PRESS_MOVE } from './title-preview.svelte.ts';
	import StarIcon from '~icons/mingcute/star-fill';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { formatPercent, formatRating, formatYear } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { titleHref } from './title-links.ts';
	import { getTitlePreview } from './title-preview.svelte.ts';

	let {
		elementId,
		title,
		sizes,
		loading = 'lazy',
		fetchpriority = 'auto',
		note
	}: {
		/** The card's element id. */
		elementId: string;
		title: TitleSummary;
		/** A line under the year, such as the roles a person had on the title. */
		note?: string | undefined;
		/** The card's width, for the poster's `srcset`. */
		sizes: string;
		loading?: 'lazy' | 'eager';
		/** `low` where the page's backdrop matters more than its posters (see `TitleRow`). */
		fetchpriority?: 'auto' | 'low';
	} = $props();

	/** How long a touch rests on the card before its preview opens. */
	/**
	 * How far the finger may move between two of its positions, in pixels, before the move is a
	 * scroll's or a fling's take-over of the gesture rather than a slide: a finger resting on a
	 * phone moves a little, and a real scroll moves much further at once.
	 */
	const TOUCH_MOVE_TOLERANCE_PX = 24;
	/** How long the finger rests over a card before the press becomes its. */
	const PRESS_SETTLE_MS = 120;

	const preview = getTitlePreview();
	const library = getLibrary();

	const progress = $derived(library.progressFor(title));
	const input = getInput();

	/**
	 * A `select` held on the card opens its preview, with the focus in it; a touch press that
	 * slid onto this card re-targets here (see `title-preview`).
	 */
	function openWhenHeld(card: HTMLElement): () => void {
		const open = (): void => {
			preview.openHeld(title, card);
		};
		const pressMoved = (event: Event): void => {
			if (event.type === TITLE_PRESS_FOLLOW) preview.movePressTouch(title, card);
			else preview.pressTouch(title, card);
		};
		card.addEventListener(HOLD_SELECT_EVENT, open);
		card.addEventListener(TITLE_PRESS_MOVE, pressMoved);
		card.addEventListener(TITLE_PRESS_FOLLOW, pressMoved);
		return () => {
			card.removeEventListener(HOLD_SELECT_EVENT, open);
			card.removeEventListener(TITLE_PRESS_MOVE, pressMoved);
			card.removeEventListener(TITLE_PRESS_FOLLOW, pressMoved);
		};
	}

	/**
	 * Whether this card's pointer is a touch press under way: this card keeps receiving the
	 * captured pointer's moves, whichever card the press now belongs to.
	 */
	let pressing = false;
	/** Where the finger was at its last move (how far a fling is judged from). */
	let lastPointer = { x: 0, y: 0 };
	/** The card the press has settled over (`null`: over no card, the press ends there). */
	let settled: { readonly card: HTMLElement | null } | undefined;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	/** A touch starts on the card: its preview opens if the finger stays long enough, still. */
	function beginPress(event: PointerEvent & { currentTarget: HTMLElement }): void {
		if (event.pointerType !== 'touch') return;
		pressing = true;
		lastPointer = { x: event.clientX, y: event.clientY };
		clearSettle();
		settled = { card: event.currentTarget };
		preview.pressTouch(title, event.currentTarget);
	}

	/**
	 * The browser's long-press moment: the preview opens here, and the browser's own menu of the
	 * link under the finger is refused. The press's state lives in the preview, so the card the
	 * finger rests on opens, whichever card the pointer went down on.
	 */
	function pressContextMenu(event: MouseEvent): void {
		if (!preview.touchPressActive) return;
		event.preventDefault();
		preview.openPressedNow();
	}

	/** A drag of the card or of its poster would keep the WebView's gesture after the finger: none. */
	function refuseDrag(event: DragEvent): void {
		event.preventDefault();
	}

	/**
	 * The pointer left this press: the finger lifted, or the WebView took the gesture over for a
	 * scroll (a `pointercancel`, which a scroll's take-over is). The press no longer opens on its
	 * own, and outlives the pointer for a moment, since the browser's `contextmenu` may arrive just
	 * after it; a preview already open stays until the page scrolls or a tap closes it.
	 */
	function releasePress(): void {
		pressing = false;
		clearSettle();
		preview.dropTouchPress();
	}

	function clearSettle(): void {
		clearTimeout(settleTimer);
		settleTimer = undefined;
		settled = undefined;
	}

	/** Hands the press to the card the finger settled over, or ends it over nothing. */
	function settlePress(): void {
		const target = settled?.card;
		settleTimer = undefined;
		if (target === undefined || target === null) {
			if (preview.touchPressPending) preview.cancelTouchPress();
			if (preview.current?.cause === 'touch') preview.close();
			return;
		}
		target.dispatchEvent(
			new CustomEvent(preview.current?.cause === 'touch' ? TITLE_PRESS_FOLLOW : TITLE_PRESS_MOVE)
		);
	}

	/**
	 * The touch moved. A jump is a scroll's or a fling's take-over of the gesture, and ends the
	 * press. A slow move follows the finger: the card it comes to rest on takes the press (and a
	 * preview already open follows it at once), so only the last one shows; resting over nothing
	 * ends the press.
	 */
	function movePress(event: PointerEvent): void {
		if (!pressing) return;
		const pending = preview.touchPressPending;
		const open = preview.current?.cause === 'touch';
		if (!pending && !open) return;
		const under = document.elementFromPoint(event.clientX, event.clientY);
		// The finger is over the preview it holds: the press keeps it, wherever it drifted.
		if (under instanceof Element && under.closest('[data-title-preview]') !== null) {
			clearSettle();
			return;
		}
		const card = under instanceof Element ? under.closest('[data-title-card]') : null;
		const jumped =
			Math.abs(event.clientX - lastPointer.x) > TOUCH_MOVE_TOLERANCE_PX ||
			Math.abs(event.clientY - lastPointer.y) > TOUCH_MOVE_TOLERANCE_PX;
		lastPointer = { x: event.clientX, y: event.clientY };
		if (jumped) {
			// A fling, not a slide: no preview follows it.
			clearSettle();
			if (pending) preview.cancelTouchPress();
			if (open) preview.close();
			return;
		}
		const target = card instanceof HTMLElement ? card : null;
		if (target === settled?.card) return;
		clearSettle();
		settled = { card: target };
		settleTimer = setTimeout(settlePress, PRESS_SETTLE_MS);
	}

	/** The card's click: a press's preview stays open; any other click closes a mouse's. */
	function click(event: MouseEvent): void {
		pressing = false;
		clearSettle();
		preview.touchClick(event);
	}
</script>

<a
	id={elementId}
	href={titleHref(title.kind, title.id)}
	data-title-card
	draggable="false"
	class="group relative block rounded-lg transition-transform duration-(--duration-base) ease-standard hover:scale-[1.04] focus-visible:scale-[1.04] focus-visible:outline-offset-4 effects-reduced:transition-none"
	{...HOLD_SELECT}
	{@attach openWhenHeld}
	ondragstart={refuseDrag}
	onpointerenter={(event) => {
		if (event.pointerType === 'mouse') preview.schedule(title, event.currentTarget);
	}}
	onpointerleave={() => {
		preview.leave();
	}}
	onfocus={(event) => {
		// Focus a script moved (back from a page, or from a held preview) counts as the keys'.
		preview.focusedCard = input.lastInput === 'pointer' ? undefined : event.currentTarget;
	}}
	onblur={(event) => {
		if (preview.focusedCard === event.currentTarget) preview.focusedCard = undefined;
	}}
	onpointerdown={beginPress}
	onpointermove={movePress}
	onpointerup={releasePress}
	onpointercancel={releasePress}
	oncontextmenu={pressContextMenu}
	onclick={click}
>
	<span
		class="relative block aspect-2/3 overflow-hidden rounded-lg bg-surface shadow-sm ring-1 ring-border"
	>
		<TmdbImage
			path={title.posterPath}
			kind="poster"
			alt=""
			{sizes}
			{loading}
			{fetchpriority}
			class="size-full object-cover"
		/>
		{#if title.posterPath === undefined}
			<span class="absolute inset-0 grid place-items-center p-3 text-center text-md text-fg-2">
				{title.name}
			</span>
		{/if}
		{#if progress !== undefined}
			<!-- The bar is drawn for the eye; its text says the same to assistive technology. -->
			{#await import('./CardProgress.svelte') then { default: CardProgress }}
				<CardProgress {progress} />
			{/await}
			<span class="sr-only">
				{m.library_progress_percent({ percent: formatPercent(Math.round(progress * 100)) })}
			</span>
		{/if}
	</span>
	<span class="mt-2 block truncate text-md font-medium text-fg">{title.name}</span>
	<span class="flex items-center gap-2 text-sm text-muted">
		<span>{formatYear(title.releaseDate)}</span>
		{#if title.rating !== undefined}
			<span class="flex items-center gap-0.5">
				<StarIcon class="size-3 text-warning" aria-hidden="true" />
				<span class="sr-only">{m.rating_label()}</span>
				{formatRating(title.rating.average)}
			</span>
		{/if}
	</span>
	{#if note !== undefined}
		<span class="line-clamp-2 text-sm text-muted">{note}</span>
	{/if}
</a>

<!--
@component
A title in a list: its poster, name, year and TMDB rating, linking to its page, with how far the
user got when they started it (a movie, or a series' latest episode). Resting the pointer
on it with the mouse opens its preview after a moment; with a keyboard, remote or controller,
holding `select` on it does, with the focus in the preview (see `title-preview`), and a short
press opens the title's page.
The whole card grows a little under the pointer or focus, by `transform` only, its focus ring
with it (the poster alone would cover the ring's top). Its element id, unique
in the page, lets its row remember it as the card last focused (see `spatial-navigation`).
-->
<script lang="ts">
	import { Progress } from 'horizon-design';
	import { getInput, HOLD_SELECT, HOLD_SELECT_EVENT } from '#lib/input/input-controller.ts';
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
	} = $props();

	/** How long a touch rests on the card before its preview opens. */
	const TOUCH_LONG_PRESS_MS = 500;
	/**
	 * How far a finger may wander, in pixels, before the touch is a scroll rather than a press: a
	 * finger resting on a phone moves a little, and a real scroll moves much further at once.
	 */
	const TOUCH_MOVE_TOLERANCE_PX = 24;
	/**
	 * How long after the finger lifts its press still opens the preview: devices send the
	 * browser's long-press `contextmenu` on either side of the pointer's end.
	 */
	const PRESS_AFTER_LIFT_MS = 300;

	const preview = getTitlePreview();
	const library = getLibrary();

	const progress = $derived(library.progressFor(title));
	const input = getInput();

	/** A `select` held on the card opens its preview, with the focus in it. */
	function openWhenHeld(card: HTMLElement): () => void {
		const open = (): void => {
			preview.openHeld(title, card);
		};
		card.addEventListener(HOLD_SELECT_EVENT, open);
		return () => {
			card.removeEventListener(HOLD_SELECT_EVENT, open);
		};
	}

	let pressTimer: ReturnType<typeof setTimeout> | undefined;
	/** When the finger lifts, the press outlives it for a moment (see `endPress`). */
	let liftTimer: ReturnType<typeof setTimeout> | undefined;
	/** The card a touch presses, and where it went down (how far a scroll is judged from). */
	let press: { readonly card: HTMLElement; readonly x: number; readonly y: number } | undefined;
	/**
	 * Set when a long press opened the preview: the click that follows the finger lifting would
	 * open the title's page, so it is swallowed. A cancelled press produces no click, and the
	 * next press starts clean.
	 */
	let swallowClick = false;

	/** A touch starts on the card: its preview opens if the finger stays long enough, still. */
	function beginPress(event: PointerEvent & { currentTarget: HTMLElement }): void {
		if (event.pointerType !== 'touch') return;
		clearTimeout(pressTimer);
		clearTimeout(liftTimer);
		press = { card: event.currentTarget, x: event.clientX, y: event.clientY };
		swallowClick = false;
		pressTimer = setTimeout(openPress, TOUCH_LONG_PRESS_MS);
	}

	/**
	 * Opens the pressed card's preview, once: the timer and the browser's long-press moment both
	 * come here, so which of them the device answers first doesn't matter. The press stays set
	 * until the click or the grace after the lift, so the browser's own menu stays refused.
	 */
	function openPress(): void {
		clearTimeout(pressTimer);
		pressTimer = undefined;
		const touch = press;
		if (touch === undefined) return;
		if (preview.current?.cause === 'touch' && preview.current.title === title) return;
		swallowClick = true;
		preview.openPressed(title, touch.card);
	}

	/**
	 * The browser's long-press moment: the preview opens here, and the browser's own menu of the
	 * link under the finger is refused. Android's WebView fires this and then cancels the pointer
	 * (its take-over of the gesture), and some devices do it the other way round; the press's
	 * state survives the cancel and the lift, so every order opens.
	 */
	function pressContextMenu(event: MouseEvent): void {
		if (press === undefined) return;
		event.preventDefault();
		openPress();
	}

	/** A drag of the card or of its poster would keep the WebView's gesture after the finger: none. */
	function refuseDrag(event: DragEvent): void {
		event.preventDefault();
	}

	/**
	 * The touch lifted, or moved as a scroll: no long press. The press outlives a lift for a
	 * moment, since the browser's `contextmenu` may arrive just after it; a cancelled pointer
	 * keeps its state, the cancel being the long press's own take-over (see `pressContextMenu`).
	 */
	function endPress(): void {
		clearTimeout(pressTimer);
		pressTimer = undefined;
		clearTimeout(liftTimer);
		liftTimer = setTimeout(endPressNow, PRESS_AFTER_LIFT_MS);
	}

	function endPressNow(): void {
		clearTimeout(liftTimer);
		liftTimer = undefined;
		press = undefined;
	}

	/** The touch moved: a scroll, well before the long press. */
	function movePress(event: PointerEvent): void {
		const origin = press;
		if (origin === undefined) return;
		if (
			Math.abs(event.clientX - origin.x) > TOUCH_MOVE_TOLERANCE_PX ||
			Math.abs(event.clientY - origin.y) > TOUCH_MOVE_TOLERANCE_PX
		) {
			endPressNow();
		}
	}

	/** The card's click: a long press's preview stays open; any other click closes a mouse's. */
	function click(event: MouseEvent): void {
		endPressNow();
		if (swallowClick) {
			event.preventDefault();
			swallowClick = false;
			return;
		}
		preview.close();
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
	onpointerup={endPress}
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
			class="size-full object-cover"
		/>
		{#if title.posterPath === undefined}
			<span class="absolute inset-0 grid place-items-center p-3 text-center text-md text-fg-2">
				{title.name}
			</span>
		{/if}
		{#if progress !== undefined}
			<!-- The bar is drawn for the eye; its text says the same to assistive technology. -->
			<Progress
				label={m.library_progress()}
				hideLabel
				value={progress * 100}
				aria-hidden="true"
				class="absolute inset-x-2 bottom-2 w-auto rounded-full bg-background/70 p-0.5"
			/>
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

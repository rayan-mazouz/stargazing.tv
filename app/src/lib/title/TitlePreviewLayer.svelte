<!--
@component
Draws the open title preview above the page: the backdrop, the name, the facts line, the genres
and the start of the synopsis, with its actions: Play (or Resume), Add to or Remove from the
watch later, and Details, the link to the title page; the last two close the preview as they act.
It is placed from the card's box (see
`preview-placement`): beside the card, which it never hides, at the size it first measured (the
details arriving grow the box, they don't move it). The mouse's preview repeats what the
title page shows: it is hidden from assistive technology and out of the Tab order and of spatial
navigation. One a held `select` opened is a modal dialog, its first action focused (Play), the
focus kept in it until Back (the arrows by spatial navigation, Tab here). One a long touch opened
is a modal dialog too, which takes the focus itself: a tap outside closes it as the finger lifts, and the page under
the finger stays where it is. Either closes when the page scrolls, and goes with the kit's
zoom-out (a quick fade with a slight shrink, held at the place it was drawn at). While a card has
the focus of a keyboard, remote or controller, a hint under it says a held `select` opens it.
-->
<script lang="ts">
	import { Button, buttonVariants, prefersReducedMotion } from 'horizon-design';
	import { cubicIn } from 'svelte/easing';
	import { isNavigationButton } from '#lib/input/actions.ts';
	import { focusables } from '#lib/input/spatial-navigation.ts';
	import type { Attachment } from 'svelte/attachments';
	import AddIcon from '~icons/mingcute/add-line';
	import CheckIcon from '~icons/mingcute/check-line';
	import PlayIcon from '~icons/mingcute/play-fill';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { episodeMayOpen } from '#lib/library/library-titles.ts';
	import { isStarted } from '#lib/library/watch-progress.ts';
	import { movieWatchHref, seriesWatchHref } from '#lib/player/watch-links.ts';
	import TitleFacts from './TitleFacts.svelte';
	import { EDGE_PX, previewPlacement, previewWidth } from './preview-placement.ts';
	import { titleHref } from './title-links.ts';
	import { getTitlePreview, type OpenPreview } from './title-preview.svelte.ts';

	const preview = getTitlePreview();
	const library = getLibrary();

	/**
	 * Whether playing `title` resumes it: a started movie, or a series' started episode, unless its
	 * details, once loaded, say the user can't open it (Play then leads to the one after it).
	 */
	function resumes(title: TitleSummary): boolean {
		if (title.kind === 'movie') {
			return library.savedPosition({ kind: 'movie', id: title.id }) !== undefined;
		}
		const pick = library.pickFor(title);
		if (pick?.kind !== 'episode' || !isStarted(pick.entry)) return false;
		const details = preview.details;
		if (details?.kind !== 'tv' || details.id !== title.id) return true;
		return episodeMayOpen(details, pick.episode);
	}

	let height = $state(0);
	let viewportWidth = $state(0);
	let viewportHeight = $state(0);
	/**
	 * Where the preview was drawn, captured at its mount and kept until the next one: the details
	 * arriving grow the box, and they don't move it (a re-centred preview would jump under the
	 * finger as it loads), and its going reads from here, the bindings having cleared.
	 */
	let placed = $state.raw<{ height: number; left: number; top: number; width: number } | undefined>(
		undefined
	);

	const viewport = $derived({ width: viewportWidth, height: viewportHeight });
	const width = $derived(
		preview.current === undefined ? 0 : previewWidth(preview.current.anchor, viewport)
	);
	const placement = $derived.by(() => {
		const current = preview.current;
		if (current === undefined) return undefined;
		const beside = previewPlacement(current.anchor, placed?.height ?? height, viewport);
		// A held or long-touched preview always shows, the focus being in it: in the middle when
		// no side has room.
		if (beside !== undefined || current.cause === 'pointer') return beside;
		return {
			width,
			left: (viewport.width - width) / 2,
			top: Math.max(EDGE_PX, (viewport.height - (placed?.height ?? height)) / 2)
		};
	});

	/** Captures where the preview was drawn, once, at its mount, measuring it at once. */
	function keepPlace(dialog: HTMLElement): void {
		// The first measure, now: the ResizeObserver the height binding runs on may be slow on a
		// loaded device, and an unmeasured preview would stay invisible meanwhile.
		height = dialog.clientHeight;
		placed = {
			height,
			left: Number.parseFloat(dialog.style.getPropertyValue('--preview-left')) || 0,
			top: Number.parseFloat(dialog.style.getPropertyValue('--preview-top')) || 0,
			width: Number.parseFloat(dialog.style.getPropertyValue('--preview-width')) || 0
		};
	}

	/**
	 * The preview's going: the kit's zoom-out, a quick fade with a slight shrink. Skipped where
	 * motion is reduced, where it would only be a delay.
	 */
	function zoomOut(node: Element): {
		duration: number;
		easing: (t: number) => number;
		css: (t: number) => string;
	} {
		if (prefersReducedMotion() || node.closest('[data-effects="reduced"]') !== null) {
			return { duration: 0, easing: (t) => t, css: () => '' };
		}
		return {
			duration: 150,
			easing: cubicIn,
			css: (t) => `opacity: ${String(t)}; transform: scale(${String(0.96 + 0.04 * t)})`
		};
	}
	const shown = $derived(placement !== undefined && height > 0);
	/** Whether the preview's element is on its way out: `{#if}` is past it, its going playing. */
	const going = $derived(preview.current === undefined);
	/** The width the preview is drawn at, its mount's kept for the going. */
	const drawnWidth = $derived(width === 0 ? (placed?.width ?? 0) : width);

	/** The room the hint keeps from the window's edges. */
	const HINT_EDGE_PX = 6;
	/** The room between the card and the hint under it. */
	const HINT_GAP_PX = 14;

	/**
	 * Keeps the hint centred under `card`, within the window, as the page or a row scrolls: its
	 * place is set on the element, from the card's box.
	 */
	function placeUnder(card: HTMLElement): Attachment<HTMLElement> {
		return (hint) => {
			const place = (): void => {
				const box = card.getBoundingClientRect();
				const half = hint.offsetWidth / 2;
				const centre = Math.min(
					Math.max(box.left + box.width / 2, half + HINT_EDGE_PX),
					innerWidth - half - HINT_EDGE_PX
				);
				hint.style.setProperty('--hint-left', `${String(centre - half)}px`);
				hint.style.setProperty('--hint-top', `${String(box.bottom + HINT_GAP_PX)}px`);
			};
			place();
			addEventListener('scroll', place, { capture: true, passive: true });
			addEventListener('resize', place);
			return () => {
				removeEventListener('scroll', place, { capture: true });
				removeEventListener('resize', place);
			};
		};
	}

	/** Keeps Tab and Shift+Tab among the held preview's actions, as a modal dialog does. */
	function keepTabInside(event: KeyboardEvent & { currentTarget: HTMLElement }): void {
		if (event.key !== 'Tab') return;
		const actions = focusables(event.currentTarget);
		const first = actions[0];
		const last = actions.at(-1);
		if (first === undefined || last === undefined) return;
		const leaving = event.shiftKey
			? document.activeElement === first
			: document.activeElement === last;
		if (!leaving) return;
		event.preventDefault();
		(event.shiftKey ? last : first).focus({ focusVisible: true });
	}

	/**
	 * Focuses the held preview's first action, without scrolling the page (which closes it). The
	 * preview is drawn `invisible` until it is measured, and a `focus()` into an invisible element
	 * does nothing, so the attempt is retried until the focus is in the preview (or a user of the
	 * keys moved it there, which the retry must not undo).
	 */
	function focusFirstAction(dialog: HTMLElement): (() => void) | undefined {
		const first = dialog.querySelector('[data-first-action]');
		if (!(first instanceof HTMLElement)) return undefined;
		let retries = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const attempt = (): void => {
			if (dialog.contains(document.activeElement)) return;
			first.focus({ preventScroll: true, focusVisible: true });
			retries += 1;
			if (!dialog.contains(document.activeElement) && retries < 20) {
				timer = setTimeout(attempt, 50);
			}
		};
		attempt();
		return () => {
			clearTimeout(timer);
		};
	}

	/**
	 * A long touch's preview takes the focus itself, not one of its actions: a screen reader
	 * announces it, and none of them shows as chosen. The page under it doesn't move.
	 */
	function focusDialog(dialog: HTMLElement): void {
		dialog.focus({ preventScroll: true });
	}

	/**
	 * A press anywhere cancels a hover the pointer has started, and a press outside a preview that
	 * is open closes it: a mouse's as it goes down, its click going on to what it points at, as
	 * anywhere else on a desktop; a finger's once it lifts, as a tap ends. A tap only closes it: the
	 * click of that press is swallowed, so closing never opens what was under the finger, which
	 * couldn't see past the preview. The swallow lasts a moment, for the click of the same press; a
	 * press that produced no click never eats a later one.
	 */
	function closeIfOutside(event: PointerEvent): void {
		// A mouse's Back and Forward buttons are no press: Back closes the preview as any Back does.
		if (isNavigationButton(event.button)) return;
		preview.cancelScheduled();
		const target = event.target;
		if (target instanceof Element && target.closest('[data-title-preview]') !== null) return;
		if (preview.current === undefined) return;
		if (event.pointerType === 'touch') {
			tapOutside = { pointerId: event.pointerId, preview: preview.current };
			return;
		}
		preview.close();
	}

	/**
	 * A finger that went down outside the preview lifts: the preview it went down beside closes.
	 * One the press itself opened meanwhile (held on another card) stays, as its own press ends.
	 */
	function closeOnLift(event: PointerEvent): void {
		if (tapOutside?.pointerId !== event.pointerId) return;
		const pressed = tapOutside.preview;
		tapOutside = undefined;
		if (preview.current !== pressed) return;
		preview.close();
		swallowClickUntil = performance.now() + CLICK_SWALLOW_MS;
	}

	/** A gesture the page took over (a scroll) is no tap: it closes nothing on its own. */
	function forgetTap(event: PointerEvent): void {
		if (tapOutside?.pointerId === event.pointerId) tapOutside = undefined;
	}

	/** The finger down outside the open preview, and that preview, until it lifts. */
	let tapOutside: { pointerId: number; preview: OpenPreview } | undefined;

	/** Refuses the click of the press that closed the preview. */
	function swallowClosedClick(event: MouseEvent): void {
		if (performance.now() >= swallowClickUntil) return;
		swallowClickUntil = 0;
		event.preventDefault();
		event.stopPropagation();
	}

	/** How long the click of the press that closed the preview is swallowed. */
	const CLICK_SWALLOW_MS = 600;
	let swallowClickUntil = 0;

	/**
	 * The page scrolled: an open preview closes with it. A touch press still waiting keeps
	 * waiting: a scroll the finger started took the gesture over from the WebView and cancelled
	 * its pointer, which drops the press (`TitleCard`), while a scroll that isn't the gesture's
	 * own (a page settling as its fonts arrive) would only be closing it mid-hold.
	 */
	function scrolled(): void {
		if (preview.touchPressPending) return;
		preview.close();
	}

	const genres = $derived(preview.details?.genres.map((genre) => genre.name).join(' · '));
	const overview = $derived(preview.details?.overview ?? preview.current?.title.overview);
</script>

<svelte:window
	bind:innerWidth={viewportWidth}
	bind:innerHeight={viewportHeight}
	onresize={preview.close}
	onpointerdowncapture={closeIfOutside}
	onpointerupcapture={closeOnLift}
	onpointercancelcapture={forgetTap}
/>
<svelte:document onscrollcapture={scrolled} onclickcapture={swallowClosedClick} />

<!-- The preview stays invisible until it is measured, and without room beside its card: it is
measured all the same, so its placement never flips back and forth. -->
{#if preview.current !== undefined}
	{@const title = preview.current.title}
	{@const inWatchlist = library.isInWatchlist(title)}
	{@const modal = preview.current.cause !== 'pointer'}
	{@const keys = preview.current.cause === 'held'}
	{@const touch = preview.current.cause === 'touch'}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (role="dialog" opened by a long touch takes the focus itself, at -1: never a Tab stop) -->
	<div
		aria-hidden={modal ? undefined : 'true'}
		role={modal ? 'dialog' : undefined}
		aria-modal={modal ? 'true' : undefined}
		aria-label={modal ? title.name : undefined}
		tabindex={modal ? -1 : undefined}
		data-title-preview
		{@attach keys && shown ? focusFirstAction : undefined}
		{@attach touch && shown ? focusDialog : undefined}
		{@attach keepPlace}
		onkeydown={keys ? keepTabInside : undefined}
		out:zoomOut
		onoutroend={() => {
			// The next preview measures itself at its mount: the last one's place is its own.
			height = 0;
			placed = undefined;
		}}
		bind:clientHeight={height}
		class={[
			'fixed top-(--preview-top) left-(--preview-left) z-40 w-(--preview-width) animate-zoom-in overflow-hidden rounded-xl border border-border-strong glass shadow-lg inset-shadow-highlight effects-reduced:animate-none',
			!shown && !going && 'pointer-events-none invisible',
			going && 'pointer-events-none'
		]}
		style:--preview-left="{placement?.left ?? placed?.left ?? 0}px"
		style:--preview-top="{placement?.top ?? placed?.top ?? 0}px"
		style:--preview-width="{drawnWidth}px"
		onpointerenter={() => {
			preview.stay();
		}}
		onpointerleave={() => {
			preview.leave();
		}}
	>
		<div class="relative aspect-video bg-sunken">
			<TmdbImage
				path={title.backdropPath}
				kind="backdrop"
				alt=""
				sizes="22rem"
				loading="eager"
				class="size-full object-cover"
			/>
			<div class="absolute inset-0 bg-linear-to-t from-surface to-transparent to-60%"></div>
		</div>
		<div class="flex flex-col gap-2 px-4 pt-1 pb-4">
			<p class="text-lg leading-tight font-semibold text-fg">{title.name}</p>
			<TitleFacts {title} details={preview.details} class="text-sm text-fg-2" />
			{#if genres !== undefined && genres !== ''}
				<p class="text-sm text-muted">{genres}</p>
			{/if}
			{#if overview !== undefined}
				<p class="line-clamp-3 text-sm text-fg-2">{overview}</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<a
					href={title.kind === 'movie' ? movieWatchHref(title.id) : seriesWatchHref(title.id)}
					tabindex={modal ? undefined : -1}
					data-first-action
					class={buttonVariants({ variant: 'primary', size: 'md' })}
					onclick={preview.close}
				>
					<PlayIcon aria-hidden="true" />
					{resumes(title) ? m.action_resume() : m.action_play()}
				</a>
				<Button
					variant="tint"
					size="md"
					tabindex={modal ? undefined : -1}
					onclick={() => {
						library.setInWatchlist(title, !inWatchlist);
						preview.close();
					}}
				>
					{#if inWatchlist}
						<CheckIcon aria-hidden="true" />
						{m.action_remove_from_watchlist()}
					{:else}
						<AddIcon aria-hidden="true" />
						{m.action_add_to_watchlist()}
					{/if}
				</Button>
				<a
					href={titleHref(title.kind, title.id)}
					tabindex={modal ? undefined : -1}
					class={buttonVariants({ variant: 'tint', size: 'md' })}
					onclick={preview.close}
				>
					{m.action_details()}
				</a>
			</div>
		</div>
	</div>
{/if}
{#if preview.focusedCard !== undefined && preview.current === undefined}
	<!-- A visual cue of what the keys can do: a screen reader moves through the page its own way. -->
	<p
		aria-hidden="true"
		class="pointer-events-none fixed top-(--hint-top) left-(--hint-left) z-40 rounded-full border border-border-strong glass px-3 py-1 text-sm whitespace-nowrap text-fg shadow-lg"
		{@attach placeUnder(preview.focusedCard)}
	>
		{m.preview_hold_hint()}
	</p>
{/if}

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
</script>

<a
	id={elementId}
	href={titleHref(title.kind, title.id)}
	class="group relative block rounded-lg transition-transform duration-(--duration-base) ease-standard hover:scale-[1.04] focus-visible:scale-[1.04] focus-visible:outline-offset-4 effects-reduced:transition-none"
	{...HOLD_SELECT}
	{@attach openWhenHeld}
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
	onclick={preview.close}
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

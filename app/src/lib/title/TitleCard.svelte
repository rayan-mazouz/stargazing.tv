<!--
@component
A title in a list: its poster, name, year and TMDB rating, linking to its page, with how far the
user got when they started it (a movie, or a series' latest episode). Resting the pointer
on it, or keeping keyboard focus on it, opens its preview after a moment, and focus leaving it
closes that preview at once (see `title-preview`).
The whole card grows a little under the pointer or focus, by `transform` only, its focus ring
with it (the poster alone would cover the ring's top). Its element id, unique
in the page, lets its row remember it as the card last focused (see `spatial-navigation`).
-->
<script lang="ts">
	import { Progress } from 'horizon-design';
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
</script>

<a
	id={elementId}
	href={titleHref(title.kind, title.id)}
	class="group relative block rounded-lg transition-transform duration-(--duration-base) ease-standard hover:scale-[1.04] focus-visible:scale-[1.04] focus-visible:outline-offset-4 effects-reduced:transition-none"
	onpointerenter={(event) => {
		if (event.pointerType === 'mouse') preview.schedule(title, event.currentTarget, 'pointer');
	}}
	onpointerleave={() => {
		preview.leave();
	}}
	onfocus={(event) => {
		if (event.currentTarget.matches(':focus-visible')) {
			preview.schedule(title, event.currentTarget, 'focus');
		}
	}}
	onblur={() => {
		preview.blur();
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

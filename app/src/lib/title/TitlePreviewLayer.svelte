<!--
@component
Draws the open title preview above the page: the backdrop, the name, the facts line, the genres
and the start of the synopsis, with its actions: Play (or Resume), Add to or Remove from the
watchlist, and Details, the link to the title page. It is placed from the card's box (see
`preview-placement`): over the card for the pointer, which can move onto it, and beside the card
for focus, which it never hides. The preview repeats what the title page shows: it is hidden from
assistive technology and out of the Tab order and of spatial navigation, and closes on Back (see
`title-preview`), or when the page scrolls.
-->
<script lang="ts">
	import { Button, buttonVariants } from 'horizon-design';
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
	import { previewPlacement, previewWidth } from './preview-placement.ts';
	import { titleHref } from './title-links.ts';
	import { getTitlePreview } from './title-preview.svelte.ts';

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

	const viewport = $derived({ width: viewportWidth, height: viewportHeight });
	const width = $derived(
		preview.current === undefined ? 0 : previewWidth(preview.current.anchor, viewport)
	);
	const placement = $derived(
		preview.current === undefined
			? undefined
			: previewPlacement(preview.current.anchor, preview.current.cause, height, viewport)
	);

	const genres = $derived(preview.details?.genres.map((genre) => genre.name).join(' · '));
	const overview = $derived(preview.details?.overview ?? preview.current?.title.overview);
</script>

<svelte:window
	bind:innerWidth={viewportWidth}
	bind:innerHeight={viewportHeight}
	onresize={preview.close}
/>
<svelte:document onscrollcapture={preview.close} />

<!-- The preview stays invisible until it is measured, and without room beside a focused card: it is
measured all the same, so its placement never flips back and forth. -->
{#if preview.current !== undefined}
	{@const title = preview.current.title}
	{@const inWatchlist = library.isInWatchlist(title)}
	<div
		aria-hidden="true"
		bind:clientHeight={height}
		class={[
			'fixed top-(--preview-top) left-(--preview-left) z-40 w-(--preview-width) animate-zoom-in overflow-hidden rounded-xl border border-border-strong glass shadow-lg inset-shadow-highlight effects-reduced:animate-none',
			(placement === undefined || height === 0) && 'invisible'
		]}
		style:--preview-left="{placement?.left ?? 0}px"
		style:--preview-top="{placement?.top ?? 0}px"
		style:--preview-width="{width}px"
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
					tabindex="-1"
					class={buttonVariants({ variant: 'primary', size: 'md' })}
					onclick={preview.close}
				>
					<PlayIcon aria-hidden="true" />
					{resumes(title) ? m.action_resume() : m.action_play()}
				</a>
				<Button
					variant="tint"
					size="md"
					tabindex={-1}
					onclick={() => {
						library.setInWatchlist(title, !inWatchlist);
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
					tabindex="-1"
					class={buttonVariants({ variant: 'tint', size: 'md' })}
					onclick={preview.close}
				>
					{m.action_details()}
				</a>
			</div>
		</div>
	</div>
{/if}

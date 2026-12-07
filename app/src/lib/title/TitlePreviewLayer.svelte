<!--
@component
Draws the open title preview above the page, over its card: the backdrop, the name, the facts
line, the genres and the start of the synopsis, with a link to the title page. It is placed in the
viewport from the card's box, kept inside the window. The preview repeats what the title page
shows, for the pointer: it is hidden from assistive technology and out of the Tab order, and
closes when the page scrolls.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import TitleFacts from './TitleFacts.svelte';
	import { titleHref } from './title-links.ts';
	import { getTitlePreview } from './title-preview.svelte.ts';

	const preview = getTitlePreview();

	/** The margin the preview keeps from the window's edges. */
	const EDGE_PX = 12;

	let height = $state(0);
	let viewportWidth = $state(0);
	let viewportHeight = $state(0);

	const placement = $derived.by(() => {
		const current = preview.current;
		if (current === undefined) return undefined;
		const { anchor } = current;
		const width = Math.min(Math.max(anchor.width * 2, 288), 352, viewportWidth - 2 * EDGE_PX);
		const centre = anchor.left + anchor.width / 2;
		const left = Math.min(Math.max(centre - width / 2, EDGE_PX), viewportWidth - width - EDGE_PX);
		const top = Math.min(
			Math.max(anchor.top - 24, EDGE_PX),
			Math.max(viewportHeight - height - EDGE_PX, EDGE_PX)
		);
		return { width, left, top };
	});

	const genres = $derived(preview.details?.genres.map((genre) => genre.name).join(' · '));
	const overview = $derived(preview.details?.overview ?? preview.current?.title.overview);
</script>

<svelte:window
	bind:innerWidth={viewportWidth}
	bind:innerHeight={viewportHeight}
	onresize={preview.close}
/>
<svelte:document onscrollcapture={preview.close} />

{#if preview.current !== undefined && placement !== undefined}
	{@const title = preview.current.title}
	<div
		aria-hidden="true"
		bind:clientHeight={height}
		class="fixed top-(--preview-top) left-(--preview-left) z-40 w-(--preview-width) animate-zoom-in overflow-hidden rounded-xl border border-border-strong glass shadow-lg inset-shadow-highlight effects-reduced:animate-none"
		style:--preview-left="{placement.left}px"
		style:--preview-top="{placement.top}px"
		style:--preview-width="{placement.width}px"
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
			<a
				href={titleHref(title.kind, title.id)}
				tabindex="-1"
				class={buttonVariants({ variant: 'primary', size: 'md', className: 'self-start' })}
				onclick={preview.close}
			>
				{m.action_details()}
			</a>
		</div>
	</div>
{/if}

<!--
@component
The top of a title: its backdrop across the page, fading into it, with the title's logo (or its
name), the facts line, genres, tagline and synopsis over a translucent surface, and its actions.
The home page's featured banner and every title page start with it. The heading names the title:
the logo's text alternative is the title's name. Left and right stay among the actions, rather
than jumping to the row below. While `loading`, only the backdrop shows, in the space the banner
takes.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { FOCUS_GROUP } from '#lib/input/spatial-navigation.ts';
	import type { TitleDetails } from '#lib/catalog/title-details.ts';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import TitleFacts from './TitleFacts.svelte';

	let {
		title,
		details,
		headingLevel,
		showTagline = false,
		clampOverview = false,
		loading = false,
		actions
	}: {
		title: TitleSummary | TitleDetails;
		details?: TitleDetails | undefined;
		headingLevel: 1 | 2;
		showTagline?: boolean;
		/** Shows the start of the synopsis only, as a banner does. */
		clampOverview?: boolean;
		/** Shows the backdrop alone, until the title's details arrive. */
		loading?: boolean;
		actions?: Snippet;
	} = $props();

	const logo = $derived(details?.logo);
	const backdropPath = $derived(details?.backdropPath ?? title.backdropPath);
	const overview = $derived(details?.overview ?? title.overview);
	const genres = $derived(details?.genres.map((genre) => genre.name).join(' · '));
</script>

<div
	class="relative isolate flex min-h-[min(56dvh,30rem)] flex-col justify-end overflow-hidden sm:min-h-[min(70dvh,40rem)] lg:min-h-[min(80dvh,48rem)]"
>
	<div class="absolute inset-0 -z-10 bg-sunken">
		<TmdbImage
			path={backdropPath}
			kind="backdrop"
			alt=""
			sizes="100vw"
			loading="eager"
			fetchpriority="high"
			class="size-full object-cover object-top"
		/>
		<div
			class="absolute inset-0 bg-linear-to-t from-background via-background/40 to-transparent"
		></div>
		<div
			class="absolute inset-0 bg-linear-to-r from-background/80 via-background/20 to-transparent"
		></div>
	</div>
	{#if !loading}
		<div class="flex max-w-3xl flex-col gap-4 px-4 pt-24 pb-6 sm:px-8 sm:pt-32 sm:pb-8 lg:pb-12">
			<svelte:element
				this={`h${String(headingLevel)}`}
				class="text-4xl leading-tight font-bold text-balance sm:text-display"
			>
				{#if logo !== undefined}
					<!-- A fixed width and the logo's own aspect ratio size the box before the image loads. -->
					<TmdbImage
						path={logo.path}
						kind="logo"
						alt={title.name}
						sizes="(min-width: 40rem) 24rem, 70vw"
						loading="eager"
						aspectRatio={logo.aspectRatio}
						class="drop-shadow-lg h-auto max-h-36 w-[min(24rem,70vw)] object-contain object-left"
					/>
				{:else}
					{title.name}
				{/if}
			</svelte:element>
			<div class="flex flex-col gap-3 self-start rounded-xl border border-border glass p-4">
				<TitleFacts {title} {details} class="text-md text-fg-2" />
				{#if genres !== undefined && genres !== ''}
					<p class="text-md text-fg-2">{genres}</p>
				{/if}
				{#if showTagline && details?.tagline !== undefined}
					<p class="text-lg font-medium text-fg italic">{details.tagline}</p>
				{/if}
				{#if overview !== undefined}
					<p class={['max-w-prose text-lg text-fg', clampOverview && 'line-clamp-3']}>{overview}</p>
				{/if}
			</div>
			{#if actions !== undefined}
				<div
					class={[FOCUS_GROUP, 'flex flex-wrap items-center gap-3']}
					data-block-exit="left right"
				>
					{@render actions()}
				</div>
			{/if}
		</div>
	{/if}
</div>

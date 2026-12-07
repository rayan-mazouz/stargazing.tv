<!--
@component
A title's page (AGENTS.md, What the interface shows): the hero with the trailer and the IMDb link,
who directed or created it, the cast, the seasons and episodes of a series (`children`), the
collection a movie belongs to, the key crew, and recommendations. Sections without data are left
out. Play starts a movie, or a series from its first episode. Download, the watchlist, watched
marks and Watch together arrive with the milestones that build them.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import ExternalIcon from '~icons/mingcute/external-link-line';
	import PlayIcon from '~icons/mingcute/play-fill';
	import type { TitleDetails } from '#lib/catalog/title-details.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import PersonRow from '#lib/person/PersonRow.svelte';
	import { movieWatchHref, seriesWatchHref } from '#lib/player/watch-links.ts';
	import TrailerButton from '#lib/trailers/TrailerButton.svelte';
	import { PagedList } from './paged-list.svelte.ts';
	import TitleHero from './TitleHero.svelte';
	import TitleRow from './TitleRow.svelte';
	import { personHref } from './title-links.ts';

	let { details, children }: { details: TitleDetails; children?: Snippet } = $props();

	const makers = $derived(details.kind === 'movie' ? details.directors : details.creators);
	const makersLabel = $derived(
		details.kind === 'movie' ? m.title_directed_by() : m.title_created_by()
	);
	const cast = $derived(
		details.cast.map((member) => ({
			id: member.id,
			name: member.name,
			profilePath: member.profilePath,
			role: member.characters.join(', ') || undefined
		}))
	);
	const recommendations = $derived(new PagedList({ items: details.recommendations }));
</script>

<svelte:head>
	<title>{m.page_title({ page: details.name })}</title>
	{#if details.overview !== undefined}
		<meta name="description" content={details.overview} />
	{/if}
</svelte:head>

<article class="flex flex-col gap-10 pb-12">
	<TitleHero title={details} {details} headingLevel={1} showTagline>
		{#snippet actions()}
			<a
				href={details.kind === 'movie' ? movieWatchHref(details.id) : seriesWatchHref(details.id)}
				class={buttonVariants({ variant: 'primary', size: 'lg', className: 'min-h-12' })}
			>
				<PlayIcon aria-hidden="true" />
				{m.action_play()}
			</a>
			{#if details.trailer !== undefined}
				<TrailerButton trailer={details.trailer} titleName={details.name} />
			{/if}
			{#if details.imdbLink !== undefined}
				<a
					href={details.imdbLink.url}
					target="_blank"
					rel="external noopener noreferrer"
					class={buttonVariants({ variant: 'art', size: 'lg', className: 'min-h-12' })}
				>
					{m.title_imdb()}
					<ExternalIcon aria-hidden="true" />
					<span class="sr-only">{m.opens_externally()}</span>
				</a>
			{/if}
		{/snippet}
	</TitleHero>

	{#if details.originalName !== undefined || makers.length > 0}
		<dl class="grid items-center gap-x-6 px-4 text-md sm:grid-cols-[auto_1fr] sm:px-8">
			{#if makers.length > 0}
				<dt class="text-muted">{makersLabel}</dt>
				<dd class="flex flex-wrap gap-x-3">
					{#each makers as person (person.id)}
						<a
							href={personHref(person.id)}
							class="inline-flex min-h-touch-target min-w-touch-target items-center justify-center font-medium text-fg hover:underline"
						>
							{person.name}
						</a>
					{/each}
				</dd>
			{/if}
			{#if details.originalName !== undefined}
				<dt class="text-muted">{m.title_original_name()}</dt>
				<dd class="select-text">{details.originalName}</dd>
			{/if}
		</dl>
	{/if}

	{#if cast.length > 0}
		<PersonRow heading={m.title_cast()} people={cast} />
	{/if}

	{@render children?.()}

	{#if details.kind === 'movie' && details.collection !== undefined}
		{@const collection = details.collection}
		<section class="px-4 sm:px-8" aria-labelledby="collection-heading">
			<div
				class="relative isolate flex min-h-40 items-end overflow-hidden rounded-xl border border-border bg-surface p-6"
			>
				<TmdbImage
					path={collection.backdropPath}
					kind="backdrop"
					alt=""
					sizes="(min-width: 64rem) 60rem, 100vw"
					class="absolute inset-0 -z-10 size-full object-cover opacity-40"
				/>
				<div>
					<p class="text-md text-fg-2">{m.title_part_of()}</p>
					<h2 id="collection-heading" class="text-2xl font-semibold">{collection.name}</h2>
				</div>
			</div>
		</section>
	{/if}

	{#if details.crew.length > 0}
		<section class="flex flex-col gap-3 px-4 sm:px-8" aria-labelledby="crew-heading">
			<h2 id="crew-heading" class="text-xl font-semibold">{m.title_crew()}</h2>
			<ul class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 gap-y-1">
				{#each details.crew as member (member.id)}
					<li>
						<a
							href={personHref(member.id)}
							class="group flex min-h-touch-target flex-col justify-center rounded-md"
						>
							<span class="font-medium text-fg group-hover:underline">{member.name}</span>
							<span class="text-sm text-muted">{member.jobs.join(', ')}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if details.recommendations.length > 0}
		<TitleRow heading={m.title_recommendations()} list={recommendations} />
	{/if}
</article>

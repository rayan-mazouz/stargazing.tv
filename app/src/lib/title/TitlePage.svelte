<!--
@component
A title's page (AGENTS.md, What the interface shows): the hero with the trailer, who directed or
created it, the seasons and episodes of a series (`children`) or the movies of the collection a
movie belongs to (loaded as the section nears the screen, oldest first, this one marked), what
to watch first, then the cast, the key crew, and recommendations. Sections without data are left out, and so is a collection
that holds no other movie the user can see. The library's actions come first (see
`TitleLibraryActions`), then a movie's Download (a series' episodes each have theirs), the trailer,
and Watch together (outside a room: it starts one and opens the player; in a room, playing the
title makes it the room's).
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
	import type { TmdbId } from '#lib/catalog/ids.ts';
	import type { TitleDetails } from '#lib/catalog/title-details.ts';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import DownloadButton from '#lib/downloads/DownloadButton.svelte';
	import type { DownloadItem } from '#lib/downloads/downloads-state.svelte.ts';
	import { success } from '#lib/result.ts';
	import { seconds } from '#lib/seconds.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { titleNames } from '#lib/streams/stream-media.ts';
	import PersonRow from '#lib/person/PersonRow.svelte';
	import type { LibraryCatalog } from '#lib/library/library-titles.ts';
	import { getWatchChoices } from '#lib/player/watch-choice.ts';
	import { movieWatchHref, seriesWatchHref } from '#lib/player/watch-links.ts';
	import StartRoomButton from '#lib/together/StartRoomButton.svelte';
	import { getTogether } from '#lib/together/together.svelte.ts';
	import TrailerButton from '#lib/trailers/TrailerButton.svelte';
	import { PagedList } from './paged-list.svelte.ts';
	import TitleHero from './TitleHero.svelte';
	import TitleLibraryActions from './TitleLibraryActions.svelte';
	import TitleRow from './TitleRow.svelte';
	import { personHref } from './title-links.ts';

	let {
		details,
		catalog,
		children
	}: {
		details: TitleDetails;
		catalog: LibraryCatalog & Pick<CatalogClient, 'collection'>;
		children?: Snippet;
	} = $props();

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
	const collection = $derived(
		details.kind === 'movie' && details.collection !== undefined
			? { name: details.collection.name, list: collectionList(details.collection.id) }
			: undefined
	);
	/** A collection whose movies are loaded holds another movie the user can see. */
	const collectionShown = $derived(
		collection !== undefined &&
			(collection.list.status.kind !== 'complete' || collection.list.items.length > 1)
	);
	const download = $derived.by((): DownloadItem | undefined => {
		if (details.kind !== 'movie') return undefined;
		return {
			media: { kind: 'movie', id: details.id },
			title: { kind: 'movie', id: details.id, name: details.name },
			year: details.releaseDate === undefined ? undefined : Number(details.releaseDate.slice(0, 4)),
			episodeName: undefined,
			posterPath: details.posterPath,
			runtime:
				details.runtimeMinutes === undefined ? undefined : seconds(details.runtimeMinutes * 60),
			episodePlace: undefined,
			titleNames: titleNames({
				name: details.name,
				originalName: details.originalName,
				date: details.releaseDate,
				countries: details.originCountries
			})
		};
	});

	/** The collection's movies, in one page loaded as its row nears the screen. */
	function collectionList(id: TmdbId): PagedList<TitleSummary> {
		return new PagedList(async (context) => {
			const result = await catalog.collection(id, context);
			return result.ok ? success({ items: result.value }) : result;
		});
	}

	/** Marks the page's own movie in its collection. */
	function markCurrent(title: TitleSummary): string | undefined {
		return title.id === details.id ? m.title_this_movie() : undefined;
	}

	const together = getTogether();
	const watchChoices = getWatchChoices();

	/** Opens the title's player: its movie or episode becomes the new room's. */
	function openPlayer(): void {
		void watchChoices.choose(
			details.kind === 'movie' ? movieWatchHref(details.id) : seriesWatchHref(details.id)
		);
	}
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
			<TitleLibraryActions {details} {catalog} />
			{#if download !== undefined}
				<DownloadButton item={download} label={m.action_download()} />
			{/if}
			{#if details.trailer !== undefined}
				<TrailerButton trailer={details.trailer} titleName={details.name} />
			{/if}
			{#if together.room === undefined}
				<StartRoomButton onStarted={openPlayer} />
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

	{@render children?.()}

	{#if collection !== undefined && collectionShown}
		<TitleRow heading={collection.name} list={collection.list} note={markCurrent} />
	{/if}

	{#if cast.length > 0}
		<PersonRow heading={m.title_cast()} people={cast} />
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

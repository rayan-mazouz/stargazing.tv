<!--
@component
A series' seasons and episodes: a link to each aired season (the specials last, when shown), and
the chosen season's episodes (none when the series' page found no season to open on), each with its still, number, name, air date, runtime, rating and
synopsis, and a Play button. Choosing another season keeps the scroll position and the focus, so
the list changes in place.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import PlayIcon from '~icons/mingcute/play-fill';
	import StarIcon from '~icons/mingcute/star-fill';
	import type { Season } from '#lib/catalog/season.ts';
	import type { SeriesDetails } from '#lib/catalog/series-details.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { formatDate, formatRating, formatRuntime } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { episodeWatchHref } from '#lib/player/watch-links.ts';
	import { seasonHref } from './title-links.ts';

	let { series, season }: { series: SeriesDetails; season: Season | undefined } = $props();

	const seasons = $derived(
		series.specials === undefined ? series.seasons : [...series.seasons, series.specials]
	);
</script>

<section class="flex flex-col gap-4" aria-labelledby="seasons-heading">
	<h2 id="seasons-heading" class="px-4 text-xl font-semibold sm:px-8">{m.title_seasons()}</h2>
	<nav aria-labelledby="seasons-heading">
		<ul class="flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 sm:px-8">
			{#each seasons as entry (entry.seasonNumber)}
				<li class="shrink-0">
					<a
						href={seasonHref(series.id, entry.seasonNumber)}
						data-sveltekit-reset="false"
						aria-current={entry.seasonNumber === season?.seasonNumber ? 'page' : undefined}
						class="flex min-h-touch-target items-center rounded-full border border-border bg-surface px-4 py-1 text-md font-medium text-fg-2 hover:bg-hover hover:text-fg aria-[current=page]:border-primary aria-[current=page]:bg-primary-subtle aria-[current=page]:text-primary"
					>
						{entry.name}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
	{#if season?.overview !== undefined}
		<p class="max-w-prose px-4 text-md text-fg-2 sm:px-8">{season.overview}</p>
	{/if}
	{#if season !== undefined}
		<ol class="grid gap-4 px-4 sm:px-8 lg:grid-cols-2">
			{#each season.episodes as episode (episode.episodeNumber)}
				<li class="flex gap-4 rounded-xl border border-border bg-surface p-3">
					<div
						class="relative aspect-video w-36 shrink-0 overflow-hidden rounded-lg bg-sunken sm:w-48"
					>
						<TmdbImage
							path={episode.stillPath}
							kind="still"
							alt=""
							sizes="(min-width: 40rem) 12rem, 9rem"
							class="size-full object-cover"
						/>
					</div>
					<div class="flex min-w-0 flex-col gap-1">
						<h3 class="text-lg leading-snug font-semibold">
							<span class="text-muted">
								{m.episode_number({ number: String(episode.episodeNumber) })}
							</span>
							{episode.name}
						</h3>
						<p class="flex flex-wrap gap-x-2 text-sm text-muted">
							{#if episode.airDate !== undefined}
								<span>{formatDate(episode.airDate)}</span>
							{/if}
							{#if episode.runtimeMinutes !== undefined}
								<span aria-hidden="true">·</span>
								<span>{formatRuntime(episode.runtimeMinutes)}</span>
							{/if}
							{#if episode.rating !== undefined}
								<span aria-hidden="true">·</span>
								<span class="flex items-center gap-0.5">
									<StarIcon class="size-3 text-warning" aria-hidden="true" />
									<span class="sr-only">{m.rating_label()}</span>
									{formatRating(episode.rating.average)}
								</span>
							{/if}
						</p>
						{#if episode.overview !== undefined}
							<p class="line-clamp-3 text-md text-fg-2">{episode.overview}</p>
						{/if}
						<a
							href={episodeWatchHref(series.id, episode.seasonNumber, episode.episodeNumber)}
							aria-label={m.action_play_episode({
								number: String(episode.episodeNumber),
								name: episode.name
							})}
							class={buttonVariants({
								variant: 'tint',
								size: 'lg',
								className: 'mt-1 min-h-12 self-start'
							})}
						>
							<PlayIcon aria-hidden="true" />
							{m.action_play()}
						</a>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</section>

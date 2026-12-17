<!--
@component
A series' seasons and episodes: a link to each aired season (the specials last, when shown), and
the chosen season's episodes (none when the series' page found no season to open on), with a
button marking the whole season watched or unwatched. Each episode shows its still, number,
name, air date, runtime, rating and synopsis, whether it is watched or how far the user got, a
Play (or Resume) button, its Download, and a toggle marking it watched. The seasons wrap onto as many lines as
they need. Choosing another season keeps the scroll position and the focus, so the list changes in
place, and replaces the history entry: Back leaves the series rather than stepping through its
seasons.
-->
<script lang="ts">
	import { Button, buttonVariants, IconToggle, Progress } from 'horizon-design';
	import { NAVIGATION_ROW } from '#lib/input/spatial-navigation.ts';
	import CheckIcon from '~icons/mingcute/check-line';
	import PlayIcon from '~icons/mingcute/play-fill';
	import StarIcon from '~icons/mingcute/star-fill';
	import { episodePlace } from '#lib/catalog/episode-place.ts';
	import type { Season } from '#lib/catalog/season.ts';
	import type { SeriesDetails } from '#lib/catalog/series-details.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import DownloadButton from '#lib/downloads/DownloadButton.svelte';
	import { formatDate, formatPercent, formatRating, formatRuntime } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { progressFraction } from '#lib/library/watch-progress.ts';
	import { titleNames, type StreamMedia } from '#lib/streams/stream-media.ts';
	import { episodeWatchHref } from '#lib/player/watch-links.ts';
	import { seconds } from '#lib/seconds.ts';
	import { seasonHref } from './title-links.ts';

	let { series, season }: { series: SeriesDetails; season: Season | undefined } = $props();

	const seriesNames = $derived(
		titleNames({
			name: series.name,
			originalName: series.originalName,
			date: series.firstAirDate,
			countries: series.originCountries
		})
	);

	const library = getLibrary();

	const seasons = $derived(
		series.specials === undefined ? series.seasons : [...series.seasons, series.specials]
	);
	const medias = $derived(
		(season?.episodes ?? []).map((episode): StreamMedia => ({
			kind: 'episode',
			seriesId: series.id,
			season: episode.seasonNumber,
			episode: episode.episodeNumber
		}))
	);
	const seasonWatched = $derived(
		medias.length > 0 && medias.every((media) => library.progressOf(media)?.watched === true)
	);
</script>

<section class="flex flex-col gap-4" aria-labelledby="seasons-heading">
	<h2 id="seasons-heading" class="px-4 text-xl font-semibold sm:px-8">{m.title_seasons()}</h2>
	<nav aria-labelledby="seasons-heading">
		<!-- The seasons wrap onto as many lines as they need, all in sight at once; left and right
		still go through them in order. -->
		<ul class="flex flex-wrap gap-2 px-4 sm:px-8" {...NAVIGATION_ROW}>
			{#each seasons as entry (entry.seasonNumber)}
				<li>
					<a
						href={seasonHref(series.id, entry.seasonNumber)}
						data-sveltekit-reset="false"
						data-sveltekit-replacestate
						aria-current={entry.seasonNumber === season?.seasonNumber ? 'page' : undefined}
						class="flex min-h-touch-target items-center rounded-full border border-border bg-surface px-4 py-1 text-md font-medium text-fg-2 transition-colors duration-(--duration-base) hover:bg-hover hover:text-fg aria-[current=page]:border-primary aria-[current=page]:bg-primary-subtle aria-[current=page]:text-primary"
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
	{#if season !== undefined && medias.length > 0}
		<Button
			variant="tint"
			size="lg"
			class="mx-4 self-start sm:mx-8"
			onclick={() => {
				library.mark(medias, !seasonWatched);
			}}
		>
			<CheckIcon aria-hidden="true" />
			{seasonWatched ? m.action_mark_season_unwatched() : m.action_mark_season_watched()}
		</Button>
	{/if}
	{#if season !== undefined}
		<!-- Keyed by its season, so another season's episodes fade in rather than swap at once. -->
		{#key season.seasonNumber}
			<ol
				class="grid animate-fade-in gap-4 px-4 motion-reduce:animate-none sm:px-8 lg:grid-cols-2 effects-reduced:animate-none"
			>
				{#each season.episodes as episode, index (episode.episodeNumber)}
					{@const media = medias[index]}
					{@const entry = media === undefined ? undefined : library.progressOf(media)}
					{@const progress = progressFraction(entry)}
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
							{#if entry?.watched === true}
								<span
									class="absolute end-2 top-2 flex items-center gap-1 rounded-full bg-background/80 px-2 py-0.5 text-sm font-medium text-fg"
								>
									<CheckIcon aria-hidden="true" class="size-4 text-success" />
									{m.library_watched()}
								</span>
							{:else if progress !== undefined}
								<!-- The bar is drawn for the eye; its text says the same to assistive technology. -->
								<Progress
									label={m.library_progress()}
									hideLabel
									value={progress * 100}
									aria-hidden="true"
									class="absolute inset-x-2 bottom-2 w-auto rounded-full bg-background/70 p-0.5"
								/>
								<span class="sr-only">
									{m.library_progress_percent({
										percent: formatPercent(Math.round(progress * 100))
									})}
								</span>
							{/if}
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
							<div class="mt-1 flex flex-wrap items-center gap-2">
								<a
									href={episodeWatchHref(series.id, episode.seasonNumber, episode.episodeNumber)}
									aria-label={progress === undefined
										? m.action_play_episode({
												number: String(episode.episodeNumber),
												name: episode.name
											})
										: m.action_resume_episode_number({
												number: String(episode.episodeNumber),
												name: episode.name
											})}
									class={buttonVariants({ variant: 'tint', size: 'lg' })}
								>
									<PlayIcon aria-hidden="true" />
									{progress === undefined ? m.action_play() : m.action_resume()}
								</a>
								{#if media !== undefined}
									{@const runtime = episode.runtimeMinutes ?? series.episodeRuntimeMinutes}
									<DownloadButton
										item={{
											media,
											title: { kind: 'tv', id: series.id, name: series.name },
											year: undefined,
											episodeName: episode.name,
											posterPath: series.posterPath,
											runtime: runtime === undefined ? undefined : seconds(runtime * 60),
											episodePlace: episodePlace(series, season, episode.episodeNumber),
											titleNames: seriesNames
										}}
										label={m.action_download_episode({
											number: String(episode.episodeNumber),
											name: episode.name
										})}
										variant="tint"
										compact
									/>
									<IconToggle
										label={m.episode_watched_toggle({ number: String(episode.episodeNumber) })}
										size="lg"
										pressed={entry?.watched === true}
										onPressedChange={(pressed: boolean) => {
											library.mark([media], pressed);
										}}
									>
										<CheckIcon />
									</IconToggle>
								{/if}
							</div>
						</div>
					</li>
				{/each}
			</ol>
		{/key}
	{/if}
</section>

<!--
@component
The player's page under the player (the root layout's): the page's title, the heading with the
movie's or episode's name, its synopsis, "Start over" when it resumed saved progress, and the
way back to the title's page. None of it while the player switches to a watch-together room's
movie or episode, whose page then replaces this one: the page's title and its heading (for
assistive technologies; the player shows it over the picture) say it loads, or can't.
-->
<script lang="ts">
	import { Button, buttonVariants } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { titleHref } from '#lib/title/title-links.ts';
	import { getNowPlaying } from './now-playing.svelte.ts';
	import { getPlayer } from './player-state.svelte.ts';
	import type { WatchItem } from './watch-item.ts';

	let { watch }: { watch: WatchItem } = $props();

	const player = getPlayer();
	const nowPlaying = getNowPlaying();

	const episodeLabel = $derived(
		watch.episode === undefined
			? undefined
			: m.player_episode_label({
					season: String(watch.episode.seasonNumber),
					episode: String(watch.episode.episodeNumber),
					name: watch.episode.name
				})
	);
	const pageName = $derived(
		episodeLabel === undefined ? watch.title.name : `${watch.title.name} · ${episodeLabel}`
	);
	const pageTitle = $derived.by(() => {
		const switching = nowPlaying.switching;
		if (switching === undefined) return m.player_page_title({ name: pageName });
		return switching.error === undefined
			? m.together_room_media_loading_page_title()
			: m.together_room_media_failed_page_title();
	});
</script>

<svelte:head>
	<title>{m.page_title({ page: pageTitle })}</title>
</svelte:head>

{#if nowPlaying.switching === undefined}
	<section class="flex max-w-3xl flex-col gap-3 px-4 py-6 sm:px-8">
		<h1 class="flex flex-col gap-1">
			<span class="text-2xl font-bold">{watch.title.name}</span>
			{#if episodeLabel !== undefined}
				<span class="text-lg font-medium text-fg-2">{episodeLabel}</span>
			{/if}
		</h1>
		{#if watch.overview !== undefined}
			<p class="max-w-prose text-md text-fg-2">{watch.overview}</p>
		{/if}
		<div class="flex flex-wrap gap-3">
			{#if nowPlaying.startPosition !== undefined}
				<Button
					variant="tint"
					size="lg"
					onclick={() => {
						player.seek(0);
						player.play();
					}}
				>
					{m.player_start_over()}
				</Button>
			{/if}
			<a
				href={titleHref(watch.title.kind, watch.title.id)}
				class={buttonVariants({ variant: 'tint', size: 'lg' })}
			>
				{m.player_back_to_title({ title: watch.title.name })}
			</a>
		</div>
	</section>
{:else}
	<h1 class="sr-only">{pageTitle}</h1>
{/if}

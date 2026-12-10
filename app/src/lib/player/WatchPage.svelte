<!--
@component
The player's page, which the root layout's player fills: only the page's title and a heading for
assistive technologies, with the movie's or episode's name (the player shows it over the picture),
or, while the player switches to a watch-together room's movie or episode, saying it loads, or
can't.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from './now-playing.svelte.ts';
	import type { WatchItem } from './watch-item.ts';

	let { watch }: { watch: WatchItem } = $props();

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

<!-- The player shows the name over the picture; the heading names the page for assistive technologies. -->
<h1 class="sr-only">{nowPlaying.switching === undefined ? pageName : pageTitle}</h1>

<!--
@component
The player's place in the root layout (AGENTS.md, Player): its `<video>` element, attached to the
player state class once for the app's life, so picture-in-picture outlives the player's page.
On the player's page it shows at the top of the page (filling the window in cinema mode and
fullscreen, and on a phone held sideways), with the player's view over it: subtitles and controls, loaded on demand.
Elsewhere, while picture-in-picture plays, it stays in the page, out of sight; leaving
picture-in-picture from another page leads back to the player's page (of the movie or episode a
watch-together room switches it to, while it loads). While the app's whole window is in
picture-in-picture (Android's activity), it fills that window, over everything else.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { getNowPlaying } from './now-playing.svelte.ts';
	import { getPlayer } from './player-state.svelte.ts';
	import { getWatchChoices } from './watch-choice.ts';
	import { watchHref } from './watch-links.ts';

	const player = getPlayer();
	const nowPlaying = getNowPlaying();
	const settings = getSettings();
	const watchChoices = getWatchChoices();

	let host: HTMLElement | undefined = $state();

	/**
	 * Attaches the element once: nothing read here may make it run again, since detaching closes
	 * the player.
	 */
	function attachVideo(video: HTMLVideoElement): () => void {
		return untrack(() => attachOnce(video));
	}

	function attachOnce(video: HTMLVideoElement): () => void {
		const detach = player.attach(video);
		player.setVolume(settings.volume);
		player.setMuted(settings.muted);
		const stopListening = player.onEvent((event) => {
			const media = nowPlaying.media;
			if (event.type !== 'leftPictureInPicture' || media === undefined) return;
			// "Back to tab" is the user's own action: it goes at once, whatever navigation is under way.
			if (!nowPlaying.onPlayerPage) void watchChoices.follow(watchHref(media));
		});
		return () => {
			stopListening();
			detach();
		};
	}
</script>

<svelte:document
	onfullscreenchange={() => {
		nowPlaying.fullscreenChanged();
	}}
/>

<div
	bind:this={host}
	data-theme="dark"
	inert={!nowPlaying.onPlayerPage}
	class={[
		'isolate overflow-hidden bg-sunken text-fg',
		player.appInPictureInPicture
			? 'fixed inset-0 z-50 size-full'
			: nowPlaying.onPlayerPage
				? [
						'relative w-full',
						nowPlaying.immersive
							? 'h-[calc(100dvh-2*var(--screen-border-y))]'
							: 'h-[min(56.25vw,calc(100dvh-8rem))] min-h-56 [@media(orientation:landscape)_and_(max-height:30rem)]:fixed [@media(orientation:landscape)_and_(max-height:30rem)]:inset-0 [@media(orientation:landscape)_and_(max-height:30rem)]:z-50 [@media(orientation:landscape)_and_(max-height:30rem)]:h-dvh'
					]
				: 'pointer-events-none fixed top-0 left-0 size-px opacity-0'
	]}
>
	<!-- Our own overlay draws the subtitles: the element has no text tracks. -->
	<video {@attach attachVideo} class="size-full object-contain" playsinline></video>
	<!-- Mounted while the player is open (a room's movie or episode loading included), out of
	sight too: its state (the subtitles and their offset, the parts skipped, the next-episode
	card) is the video's, and outlives the page. -->
	{#if nowPlaying.media !== undefined && host !== undefined}
		{#await import('./PlayerView.svelte') then { default: PlayerView }}
			<PlayerView {host} />
		{/await}
	{/if}
</div>

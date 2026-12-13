<!--
@component
The player's view over its `<video>` (AGENTS.md, Player), loaded on demand: the subtitles, the
picture as a play and pause button (taps on a touch screen: show or hide the controls, a double
tap on a side seeks), the state of the lookup and why nothing plays, the provider notice, the
skip button, the next-episode card and the controls, which hide a few seconds after the last
input while the video plays. Every input's actions reach the player first (play and pause and
seeking wherever it plays; the arrows and `select` from the picture on its page), and keys the
actions leave alone reach its shortcuts while its page shows. A live
region announces what changes without a press: an error, a skipped intro, the next episode's
countdown, another provider taking over. In a watch-together room, the room's state shows over
the picture (paused out of sync, with "Catch up"). While the app's whole window is in
picture-in-picture (Android), only the picture, its subtitles and the state of the lookup show:
the window has its own buttons, and the rest keeps its state for the way back. The view is one
navigation group, so the arrows prefer its own controls: up from the bar below reaches the
skip button and the bar above before the app's header.
-->
<script lang="ts" module>
	/** How far a touch may move and still be a tap, in pixels. */
	const TAP_SLOP_PX = 12;

	/** Whether a click came from a touch screen. */
	function isTouchClick(event: MouseEvent): boolean {
		return event instanceof PointerEvent && event.pointerType === 'touch';
	}
</script>

<script lang="ts">
	import type { InputAction } from '#lib/input/actions.ts';
	import { getInput } from '#lib/input/input-controller.ts';
	import { FOCUS_GROUP } from '#lib/input/spatial-navigation.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from './now-playing.svelte.ts';
	import NextEpisodeCard from './NextEpisodeCard.svelte';
	import PlayerControls from './PlayerControls.svelte';
	import PlayerStatus from './PlayerStatus.svelte';
	import { PlayerScreen } from './player-screen.svelte.ts';
	import { getPlayer } from './player-state.svelte.ts';
	import SkipButton from './SkipButton.svelte';
	import SubtitleOverlay from './subtitles/SubtitleOverlay.svelte';
	import RoomPlayerStatus from '#lib/together/RoomPlayerStatus.svelte';
	import { getTogether } from '#lib/together/together.svelte.ts';
	import TapFeedback from './TapFeedback.svelte';

	let { host }: { host: HTMLElement } = $props();

	const player = getPlayer();
	const nowPlaying = getNowPlaying();
	const together = getTogether();
	const screen = new PlayerScreen(
		player,
		nowPlaying,
		getSettings(),
		() => together.room !== undefined
	);
	const input = getInput();

	const ACTIONS: readonly InputAction[] = [
		'playPause',
		'seekForward',
		'seekBackward',
		'left',
		'right',
		'up',
		'down',
		'select',
		'back'
	];

	/** Lets the player take every input's actions first, while it shows. */
	function handleActions(): () => void {
		const stops = ACTIONS.map((action) => input.handle(action, () => screen.action(action)));
		return () => {
			for (const stop of stops) stop();
		};
	}

	/** Where the last touch went down, to tell a tap from a swipe or a scroll. */
	let touchStart: { x: number; y: number } | undefined;
</script>

<svelte:window
	onkeydown={(event: KeyboardEvent) => {
		if (nowPlaying.onPlayerPage) screen.keyDown(event);
	}}
	onpointermove={(event: PointerEvent) => {
		if (event.pointerType === 'mouse' && nowPlaying.onPlayerPage) screen.input();
	}}
/>

<div
	class={[
		FOCUS_GROUP,
		'absolute inset-0',
		!screen.controls.visible && player.status === 'playing' && 'cursor-none'
	]}
	{@attach () => screen.attach(host)}
	{@attach handleActions}
	{@attach () =>
		together.onRoomGone(() => {
			screen.roomGone();
		})}
>
	<SubtitleOverlay {screen} />

	<button
		type="button"
		data-player-surface
		tabindex="-1"
		aria-label={player.paused ? m.player_play() : m.player_pause()}
		class="absolute inset-0 size-full cursor-[inherit] touch-manipulation focus-visible:outline-none"
		onpointerdown={(event) => {
			if (event.pointerType === 'touch') touchStart = { x: event.clientX, y: event.clientY };
		}}
		onpointerup={(event) => {
			if (event.pointerType !== 'touch' || touchStart === undefined) return;
			const moved = Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y);
			touchStart = undefined;
			if (moved > TAP_SLOP_PX) return;
			const box = event.currentTarget.getBoundingClientRect();
			screen.tap(event.clientX - box.left, box.width, event.timeStamp);
		}}
		onclick={(event) => {
			// Taps are handled on `pointerup`; a click from a mouse, or Enter, plays or pauses.
			if (!isTouchClick(event)) screen.togglePlay();
		}}
		ondblclick={(event) => {
			// Taps are handled on `pointerup`; a mouse's double click goes fullscreen where the
			// platform has one, the common player's gesture.
			if (!isTouchClick(event) && screen.nowPlaying.fullscreenAvailable) {
				screen.nowPlaying.toggleFullscreen();
			}
		}}
	></button>

	<PlayerStatus {screen} />
	<div class={player.appInPictureInPicture ? 'hidden' : 'contents'}>
		<TapFeedback {screen} />
		<SkipButton {screen} />
		<NextEpisodeCard {screen} />
		<RoomPlayerStatus />
		<PlayerControls {screen} />
	</div>

	<div role="status" class="sr-only">
		{#key screen.announcement.id}
			<span>{screen.announcement.text}</span>
		{/key}
	</div>
</div>

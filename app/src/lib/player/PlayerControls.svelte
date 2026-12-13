<!--
@component
The player's controls (AGENTS.md, Player), over the picture while they show: at the top, the way
back to the title with the movie's or episode's name, and "Start over" when it resumed saved
progress; at the bottom, the seek bar, then play and
pause, seeking back and forward by the seek step (on wider screens: a phone seeks with double
taps), the volume (see `player.md`), the time (pressing it changes what it shows), and on the
right the next episode, the episode list, subtitles, the playback settings (quality, audio,
provider, speed, shortcuts), watch together (start a room, or the room's panel),
picture-in-picture, cinema mode (on large screens) and fullscreen, and wherever the player
covers the window (a phone held sideways included) the choice between the whole picture and one
zoomed to fill the screen. In the Android app, whose WebView has no fullscreen, a phone's
fullscreen control turns the screen sideways (or upright again) instead. Elsewhere, a window that
refuses fullscreen is marked at the first refusal, and its control stops offering it.
Hidden, they can't take the focus: focus on one of them moves to the picture as they hide, so
keyboard and remote never lose it.
-->
<script lang="ts">
	import { Button, IconButton, Slider, Tooltip, iconButtonVariants } from 'horizon-design';
	import type { Attachment } from 'svelte/attachments';
	import BackIcon from '~icons/mingcute/arrow-left-line';
	import CinemaIcon from '~icons/mingcute/rectangle-line';
	import FullscreenExitIcon from '~icons/mingcute/fullscreen-exit-line';
	import FullscreenIcon from '~icons/mingcute/fullscreen-line';
	import NextIcon from '~icons/mingcute/skip-forward-fill';
	import PauseIcon from '~icons/mingcute/pause-fill';
	import ZoomInIcon from '~icons/mingcute/zoom-in-line';
	import ZoomOutIcon from '~icons/mingcute/zoom-out-line';
	import PictureInPictureIcon from '~icons/mingcute/expand-player-line';
	import PlayIcon from '~icons/mingcute/play-fill';
	import StartOverIcon from '~icons/mingcute/refresh-anticlockwise-1-line';
	import Backward5Icon from '~icons/mingcute/rewind-backward-5-line';
	import Backward10Icon from '~icons/mingcute/rewind-backward-10-line';
	import Backward15Icon from '~icons/mingcute/rewind-backward-15-line';
	import Backward30Icon from '~icons/mingcute/rewind-backward-30-line';
	import Forward5Icon from '~icons/mingcute/rewind-forward-5-line';
	import Forward10Icon from '~icons/mingcute/rewind-forward-10-line';
	import Forward15Icon from '~icons/mingcute/rewind-forward-15-line';
	import Forward30Icon from '~icons/mingcute/rewind-forward-30-line';
	import VolumeIcon from '~icons/mingcute/volume-line';
	import VolumeMutedIcon from '~icons/mingcute/volume-mute-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { ADJUST_ON_SELECT } from '#lib/input/focused-control.ts';
	import { FOCUS_GROUP, NAVIGATION_ROW, WHOLE_AREA } from '#lib/input/spatial-navigation.ts';
	import { titleHref } from '#lib/title/title-links.ts';
	import EpisodesPanel from './EpisodesPanel.svelte';
	import type { PlayerScreen } from './player-screen.svelte.ts';
	import PlaybackPanel from './PlaybackPanel.svelte';
	import SeekBar from './SeekBar.svelte';
	import type { SeekStep } from './seeking.ts';
	import SubtitlesPanel from './subtitles/SubtitlesPanel.svelte';
	import TimeButton from './TimeButton.svelte';
	import RoomPanel from '#lib/together/RoomPanel.svelte';

	let { screen }: { screen: PlayerScreen } = $props();

	const BACKWARD_ICONS = {
		5: Backward5Icon,
		10: Backward10Icon,
		15: Backward15Icon,
		30: Backward30Icon
	} as const satisfies Record<SeekStep, unknown>;
	const FORWARD_ICONS = {
		5: Forward5Icon,
		10: Forward10Icon,
		15: Forward15Icon,
		30: Forward30Icon
	} as const satisfies Record<SeekStep, unknown>;

	const player = $derived(screen.player);
	const item = $derived(screen.item);
	const step = $derived(screen.settings.player.seekStep);
	const BackwardIcon = $derived(BACKWARD_ICONS[step]);
	const ForwardIcon = $derived(FORWARD_ICONS[step]);
	const visible = $derived(screen.controls.visible);
	const fullscreenAvailable = document.fullscreenEnabled;
	const button = 'text-on-art hover:text-on-art [&_svg]:size-6';
	/**
	 * How far an arrow moves the volume, in percent, once `select` started adjusting it: the arrows
	 * are how a remote changes it.
	 */
	const VOLUME_STEP_PERCENT = 5;

	/**
	 * Runs as `visible` changes. Hiding makes the controls inert, which would drop focus on one of
	 * them to the page's body: it moves to the picture first.
	 */
	function keepFocus(shown: boolean): Attachment<HTMLElement> {
		return (element) => {
			if (!shown && element.contains(document.activeElement)) screen.focusPicture();
		};
	}
</script>

<div
	{@attach keepFocus(visible)}
	inert={!visible}
	class={[
		'pointer-events-none absolute inset-0 flex flex-col justify-between transition-opacity duration-200 motion-reduce:transition-none',
		visible ? 'opacity-100' : 'opacity-0'
	]}
>
	<div
		class="pointer-events-auto flex items-center gap-2 bg-linear-to-b from-sunken/85 to-transparent px-2 pt-2 pb-2 sm:px-4 sm:pb-8"
		{...NAVIGATION_ROW}
	>
		{#if item !== undefined}
			<Tooltip content={m.player_back_to_title({ title: item.title.name })}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={titleHref(item.title.kind, item.title.id)}
						aria-label={m.player_back_to_title({ title: item.title.name })}
						data-player-back
						class={iconButtonVariants({ variant: 'ghost', size: 'md', className: button })}
					>
						<BackIcon aria-hidden="true" />
					</a>
				{/snippet}
			</Tooltip>
			<div class="min-w-0">
				<p class="truncate text-lg font-semibold text-on-art">{item.title.name}</p>
				{#if screen.episodeLabel !== undefined}
					<p class="truncate text-sm text-fg-2">{screen.episodeLabel}</p>
				{/if}
			</div>
		{/if}
		{#if screen.nowPlaying.startPosition !== undefined}
			<Button
				variant="ghost"
				size="md"
				class={['ms-auto shrink-0', button]}
				data-player-start-over
				onclick={() => {
					player.seek(0);
					player.play();
				}}
			>
				<StartOverIcon aria-hidden="true" />
				{m.player_start_over()}
			</Button>
		{/if}
	</div>

	<div
		class="pointer-events-auto flex flex-col bg-linear-to-t from-sunken/90 to-transparent px-2 pt-2 pb-1 sm:px-4 sm:pt-10 sm:pb-2"
		data-player-bottom-bar
	>
		<SeekBar {screen} />
		<div class="flex flex-wrap items-center gap-0.5 sm:gap-1" {...NAVIGATION_ROW}>
			<IconButton
				label={player.paused ? m.player_play() : m.player_pause()}
				variant="ghost"
				size="md"
				class={button}
				data-player-play
				onclick={() => {
					screen.togglePlay();
				}}
			>
				{#if player.paused}<PlayIcon />{:else}<PauseIcon />{/if}
			</IconButton>
			<IconButton
				label={m.player_seek_backward({ seconds: String(step) })}
				variant="ghost"
				size="md"
				class={[button, 'hidden sm:inline-flex']}
				onclick={() => {
					screen.action('seekBackward');
				}}
			>
				<BackwardIcon />
			</IconButton>
			<IconButton
				label={m.player_seek_forward({ seconds: String(step) })}
				variant="ghost"
				size="md"
				class={[button, 'hidden sm:inline-flex']}
				onclick={() => {
					screen.action('seekForward');
				}}
			>
				<ForwardIcon />
			</IconButton>
			<IconButton
				label={player.muted ? m.player_unmute() : m.player_mute()}
				variant="ghost"
				size="md"
				class={[button, 'max-sm:pointer-coarse:hidden']}
				onclick={() => {
					screen.toggleMute();
				}}
			>
				{#if player.muted || player.volume === 0}<VolumeMutedIcon />{:else}<VolumeIcon />{/if}
			</IconButton>
			<Slider
				label={m.player_volume()}
				hideLabel
				class={`${FOCUS_GROUP} w-20 rounded-lg outline-offset-2 outline-primary data-adjusting:outline-2 sm:w-24 max-md:pointer-coarse:hidden`}
				{...WHOLE_AREA}
				{...ADJUST_ON_SELECT}
				min={0}
				max={100}
				step={VOLUME_STEP_PERCENT}
				value={[Math.round(player.volume * 100)]}
				onValueChange={(details: { value: number[] }) => {
					const volume = (details.value[0] ?? 0) / 100;
					// The slider also reports the value it is given: only a move changes the volume.
					if (Math.abs(volume - player.volume) >= 0.01) screen.setVolume(volume);
				}}
			/>
			<TimeButton {screen} />

			<div class="ms-auto flex items-center gap-0.5 sm:gap-1">
				{#if item?.next !== undefined}
					<IconButton
						label={m.player_next_episode()}
						variant="ghost"
						size="md"
						class={button}
						onclick={() => {
							screen.playNextEpisode();
						}}
					>
						<NextIcon />
					</IconButton>
				{/if}
				{#if item !== undefined && item.seasonEpisodes.length > 1}
					<EpisodesPanel {screen} triggerClass={button} />
				{/if}
				<SubtitlesPanel {screen} triggerClass={button} />
				<PlaybackPanel {screen} triggerClass={button} />
				<RoomPanel
					open={screen.panel === 'room'}
					onOpenChange={(open) => {
						screen.panel = open ? 'room' : undefined;
					}}
					triggerClass={button}
				/>
				{#if player.pictureInPictureAvailable}
					<IconButton
						label={m.player_picture_in_picture()}
						variant="ghost"
						size="md"
						class={button}
						aria-pressed={player.pictureInPicture}
						onclick={() => {
							player.togglePictureInPicture();
						}}
					>
						<PictureInPictureIcon />
					</IconButton>
				{/if}
				<IconButton
					label={m.player_cinema()}
					variant="ghost"
					size="md"
					class={[button, 'hidden lg:inline-flex']}
					aria-pressed={screen.nowPlaying.cinema}
					onclick={() => {
						screen.run('cinema');
					}}
				>
					<CinemaIcon />
				</IconButton>
				{#if screen.nowPlaying.coversWindow}
					<IconButton
						label={screen.nowPlaying.fill ? m.player_fit_screen() : m.player_fill_screen()}
						variant="ghost"
						size="md"
						class={button}
						aria-pressed={screen.nowPlaying.fill}
						onclick={() => {
							screen.nowPlaying.fill = !screen.nowPlaying.fill;
						}}
					>
						{#if screen.nowPlaying.fill}<ZoomOutIcon />{:else}<ZoomInIcon />{/if}
					</IconButton>
				{/if}
				{#if screen.nowPlaying.turnsScreen}
					<IconButton
						label={screen.nowPlaying.sideways ? m.player_exit_fullscreen() : m.player_fullscreen()}
						variant="ghost"
						size="md"
						class={button}
						onclick={() => {
							screen.nowPlaying.turnScreen();
						}}
					>
						{#if screen.nowPlaying.sideways}<FullscreenExitIcon />{:else}<FullscreenIcon />{/if}
					</IconButton>
				{:else if fullscreenAvailable && screen.nowPlaying.fullscreenUsable}
					<IconButton
						label={screen.nowPlaying.fullscreen
							? m.player_exit_fullscreen()
							: m.player_fullscreen()}
						variant="ghost"
						size="md"
						class={button}
						onclick={() => {
							screen.nowPlaying.toggleFullscreen();
						}}
					>
						{#if screen.nowPlaying.fullscreen}<FullscreenExitIcon />{:else}<FullscreenIcon />{/if}
					</IconButton>
				{/if}
			</div>
		</div>
	</div>
</div>

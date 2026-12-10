<!--
@component
The seek bar (AGENTS.md, Player): what played, what is buffered, the intro, recap and credits
marked on it, and a preview of a moment, with its thumbnail when the provider has sprites (the
time alone otherwise). Hovering shows the moment under the pointer; dragging (a mouse or a finger)
moves the preview and seeks where it is released. With a keyboard, a remote or a controller, the
arrows only move focus past the bar until `select` starts adjusting it (the input module's
`ADJUST_ON_SELECT`, so it never traps focus among the controls); the arrows then move the preview
by the seek step, `select` seeks there and `back` cancels. horizon-design's slider has no room for the buffered range, the marks or the
preview, so the bar is our own `slider`.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import { ADJUST_END_EVENT, ADJUST_ON_SELECT } from '#lib/input/focused-control.ts';
	import { formatPlaybackTime } from '#lib/i18n/format.ts';
	import type { Seconds } from '#lib/seconds.ts';
	import type { SkipRange } from '#lib/streams/skip-times.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';
	import {
		movePreview,
		previewLeft,
		seekBarPosition,
		spriteView
	} from './thumbnails/seek-preview.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	/** The preview's width, in pixels. */
	const PREVIEW_WIDTH = 176;

	const player = $derived(screen.player);
	const duration = $derived(player.duration);

	let bar: HTMLElement | undefined = $state();
	let barWidth = $state(0);
	/** The moment previewed, while hovering, dragging or moving with the arrows. */
	let preview = $state<Seconds | undefined>();
	/** Whether the preview follows a press (a drag or the arrows), which ends in a seek. */
	let pressed = $state(false);
	/** Whether the preview is the arrows' (adjusting the bar), which only `select` or `back` ends. */
	let byArrows = false;

	const thumbnail = $derived(preview === undefined ? undefined : screen.thumbnails?.at(preview));
	const view = $derived(
		thumbnail?.rectangle === undefined ? undefined : spriteView(thumbnail.rectangle, PREVIEW_WIDTH)
	);

	/** `value` as a fraction of the video, for the bar's parts. */
	function fraction(value: number): number {
		if (duration === undefined || duration <= 0) return 0;
		return Math.min(1, Math.max(0, value / duration));
	}

	function percent(value: number): string {
		return `${String(fraction(value) * 100)}%`;
	}

	/** The marked parts, from their start to their end (or the video's). */
	const marks = $derived.by(() => {
		const { intro, recap, outro } = player.skipSegments;
		const all: { kind: string; range: SkipRange }[] = [
			...recap.map((range) => ({ kind: 'recap', range })),
			...intro.map((range) => ({ kind: 'intro', range })),
			...outro.map((range) => ({ kind: 'outro', range }))
		];
		return all.map(({ kind, range }) => ({
			key: `${kind}:${String(range.start)}`,
			left: percent(range.start),
			width: `${String((fraction(range.end ?? duration ?? 0) - fraction(range.start)) * 100)}%`
		}));
	});

	function moment(clientX: number): Seconds | undefined {
		if (bar === undefined || duration === undefined) return undefined;
		const box = bar.getBoundingClientRect();
		return seekBarPosition(clientX - box.left, box.width, duration);
	}

	function startPreview(at: Seconds | undefined): void {
		preview = at;
		screen.previewing = at !== undefined;
	}

	function endPreview(seek: boolean): void {
		if (seek && preview !== undefined) player.seek(preview);
		preview = undefined;
		pressed = false;
		byArrows = false;
		screen.previewing = false;
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (duration === undefined) return;
		const steps = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (steps === 0) return;
		event.preventDefault();
		// The arrows start from the playing position, not from where a mouse resting on the bar is.
		const from = byArrows ? (preview ?? player.position) : player.position;
		pressed = true;
		byArrows = true;
		startPreview(movePreview(from, steps, screen.seekStep, duration));
	}

	/**
	 * When the input module ends the bar's adjusting, `select` seeks to the arrows' preview and
	 * `back` cancels it (`ADJUST_END_EVENT`).
	 */
	function endPreviewWithAdjusting(bar: HTMLElement): () => void {
		const end = (event: Event): void => {
			// The arrows' preview only: a mouse hovering the bar previews too, never to seek there.
			if (event instanceof CustomEvent && byArrows && preview !== undefined) {
				endPreview(event.detail === true);
			}
		};
		bar.addEventListener(ADJUST_END_EVENT, end);
		return () => {
			bar.removeEventListener(ADJUST_END_EVENT, end);
		};
	}

	const valueText = $derived(
		m.player_seek_value({
			position: formatPlaybackTime(pressed ? (preview ?? player.position) : player.position),
			duration: formatPlaybackTime(duration ?? 0)
		})
	);
</script>

<div
	bind:this={bar}
	bind:clientWidth={barWidth}
	role="slider"
	tabindex="0"
	{...ADJUST_ON_SELECT}
	data-player-seek-bar
	aria-label={m.player_seek()}
	aria-valuemin={0}
	aria-valuemax={Math.round(duration ?? 0)}
	aria-valuenow={Math.round(pressed ? (preview ?? player.position) : player.position)}
	aria-valuetext={valueText}
	aria-disabled={duration === undefined}
	class="group relative flex h-touch-target w-full cursor-pointer touch-none items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-adjusting:outline-4"
	onpointerdown={(event) => {
		if (duration === undefined || event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		pressed = true;
		byArrows = false;
		startPreview(moment(event.clientX));
	}}
	onpointermove={(event) => {
		// A preview the arrows own stays theirs: a mouse passing over the bar doesn't move it.
		if (byArrows) return;
		if (pressed || event.pointerType === 'mouse') startPreview(moment(event.clientX));
	}}
	onpointerup={() => {
		// A drag's release seeks; the arrows' preview ends only with the adjusting (or blur).
		if (pressed && !byArrows) endPreview(true);
	}}
	onpointercancel={() => {
		endPreview(false);
	}}
	onpointerleave={() => {
		if (!pressed) endPreview(false);
	}}
	onkeydown={onKeyDown}
	{@attach endPreviewWithAdjusting}
	onblur={() => {
		endPreview(false);
	}}
>
	<div
		class="relative h-1.5 w-full overflow-hidden rounded-full bg-fg/25 transition-[height] group-hover:h-2.5 group-focus-visible:h-2.5 motion-reduce:transition-none"
	>
		<div class="absolute inset-y-0 left-0 bg-fg/40" style:width={percent(player.bufferedEnd)}></div>
		{#each marks as mark (mark.key)}
			<div
				class="absolute inset-y-0 bg-warning/60"
				style:left={mark.left}
				style:width={mark.width}
			></div>
		{/each}
		<div class="absolute inset-y-0 left-0 bg-primary" style:width={percent(player.position)}></div>
	</div>
	<div
		class="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-md"
		style:left={percent(pressed ? (preview ?? player.position) : player.position)}
	></div>

	{#if preview !== undefined && duration !== undefined}
		<div
			aria-hidden="true"
			class="pointer-events-none absolute bottom-full mb-2 flex flex-col items-center gap-1"
			style:left={`${String(previewLeft(fraction(preview) * barWidth, barWidth, PREVIEW_WIDTH))}px`}
			style:width={`${String(PREVIEW_WIDTH)}px`}
		>
			{#if thumbnail !== undefined}
				<div
					class="relative overflow-hidden rounded-md border border-border bg-sunken"
					style:width={`${String(PREVIEW_WIDTH)}px`}
					style:height={`${String(view?.height ?? (PREVIEW_WIDTH * 9) / 16)}px`}
				>
					<img
						src={thumbnail.imageUrl}
						alt=""
						decoding="async"
						class={[
							'absolute top-0 left-0 origin-top-left',
							view === undefined ? 'size-full object-cover' : 'max-w-none'
						]}
						style:transform={view === undefined
							? undefined
							: `scale(${String(view.scale)}) translate(${String(view.translateX)}px, ${String(view.translateY)}px)`}
					/>
				</div>
			{/if}
			<span
				class="rounded-md bg-art-scrim px-2 py-0.5 text-sm font-medium text-on-art tabular-nums"
			>
				{formatPlaybackTime(preview)}
			</span>
		</div>
	{/if}
</div>

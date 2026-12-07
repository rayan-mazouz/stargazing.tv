<!--
@component
The player's time (AGENTS.md, Player): the elapsed and total time, the time remaining, or the clock
time the video ends, with or without its credits. Pressing it shows the next of these, and the
choice is remembered.
-->
<script lang="ts">
	import { Button, Tooltip } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { formatClockTime, formatPlaybackTime } from '#lib/i18n/format.ts';
	import type { TimeDisplay } from './time-display.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	function text(display: TimeDisplay): string {
		switch (display.kind) {
			case 'elapsed':
				return m.player_time_elapsed({
					position: formatPlaybackTime(display.position),
					duration: formatPlaybackTime(display.duration)
				});
			case 'remaining':
				return m.player_time_remaining({ remaining: formatPlaybackTime(display.remaining) });
			case 'endsAt':
				return display.withoutCredits
					? m.player_time_ends_before_credits({ time: formatClockTime(display.time) })
					: m.player_time_ends_at({ time: formatClockTime(display.time) });
			default: {
				const unhandled: never = display;
				return String(unhandled);
			}
		}
	}

	const display = $derived(screen.timeDisplay);
</script>

{#if display !== undefined}
	<Tooltip content={m.player_time_change()}>
		{#snippet trigger(props)}
			<Button
				{...props}
				variant="ghost"
				size="lg"
				class="min-h-12 px-2 text-sm text-on-art tabular-nums hover:text-on-art sm:text-md"
				onclick={() => {
					screen.cycleTimeDisplay();
				}}
			>
				{text(display)}
			</Button>
		{/snippet}
	</Tooltip>
{/if}

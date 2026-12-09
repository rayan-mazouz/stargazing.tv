<!--
@component
What a run of seeking taps did, over the side that was tapped: "−20 s" on the left, "+20 s" on
the right, until a moment after the last tap. Decorative: the position the seek reached is on
the seek bar.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import type { PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();
</script>

{#if screen.tapFeedback !== undefined}
	{@const total = screen.tapFeedback.total}
	<div
		aria-hidden="true"
		class={[
			'pointer-events-none absolute inset-y-0 flex w-1/3 items-center justify-center',
			total < 0 ? 'left-0' : 'right-0'
		]}
	>
		<span class="rounded-full bg-art-scrim px-5 py-3 text-xl font-semibold text-on-art">
			{total < 0
				? m.player_tap_backward({ seconds: String(Math.abs(total)) })
				: m.player_tap_forward({ seconds: String(total) })}
		</span>
	</div>
{/if}

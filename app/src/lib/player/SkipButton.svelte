<!--
@component
"Skip intro", "Skip recap" or "Skip credits" while that part plays (AGENTS.md, Player), above the
controls' corner, shown even while the controls hide. Skipping the credits plays the next episode
when there is one.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import SkipIcon from '~icons/mingcute/skip-forward-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { SkipKind } from './skip-segments.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	const LABELS: Readonly<Record<SkipKind, () => string>> = {
		intro: m.player_skip_intro,
		recap: m.player_skip_recap,
		outro: m.player_skip_credits
	};

	const skip = $derived(screen.activeSkip);
	const hidden = $derived(skip?.kind === 'outro' && screen.nextCard.state.kind === 'shown');
</script>

{#if skip !== undefined && !hidden && screen.player.status === 'playing'}
	<div class="absolute right-4 bottom-32 sm:right-8">
		<Button
			variant="art"
			size="lg"
			class="min-h-12"
			onclick={() => {
				screen.skip(skip);
			}}
		>
			{LABELS[skip.kind]()}
			<SkipIcon aria-hidden="true" />
		</Button>
	</div>
{/if}

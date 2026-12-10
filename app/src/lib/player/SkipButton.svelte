<!--
@component
"Skip intro", "Skip recap" or "Skip credits" while that part plays (AGENTS.md, Player), above the
controls' corner, shown even while the controls hide. Skipping the credits plays the next episode
when there is one. For a remote, keyboard or controller user (the last input) whose focus is on
the picture, the button takes the focus as it shows, so `select` skips; when it goes, a focus it
held returns to the picture.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { getInput } from '#lib/input/input-controller.ts';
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

	const input = getInput();

	const skip = $derived(screen.activeSkip);

	/** Brings the focus to the button as it shows, for a user of the arrows on the picture. */
	function focusForRemote(wrapper: HTMLElement): () => void {
		const button = wrapper.querySelector('button');
		if (button !== null && input.lastInput !== 'pointer' && screen.focusOnPicture()) {
			button.focus({ focusVisible: true });
		}
		return () => {
			if (wrapper.contains(document.activeElement)) screen.focusPicture();
		};
	}
	const hidden = $derived(skip?.kind === 'outro' && screen.nextCard.state.kind === 'shown');
</script>

{#if skip !== undefined && !hidden && screen.player.status === 'playing'}
	<div class="absolute right-4 bottom-32 sm:right-8" {@attach focusForRemote}>
		<Button
			variant="art"
			size="lg"
			onclick={() => {
				screen.skip(skip);
			}}
		>
			{LABELS[skip.kind]()}
			<SkipIcon aria-hidden="true" />
		</Button>
	</div>
{/if}
